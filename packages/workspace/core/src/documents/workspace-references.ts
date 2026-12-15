import {
  mapBoardTextLinks,
  deriveBoardTextPlainText,
  remapWorkspaceLink,
  type BoardTextDocument,
  type BoardTextNode,
  remapCommentThreads,
} from '@w-sue/board-common';
import {
  isDocumentCell,
  isFrameReferenceCell,
  type CellId,
  type CellRegistry,
} from '@w-sue/board-core';
import {
  remapFrameFileIds,
  type FrameFileDiagnostic,
} from '../frames/frame-files';
import {
  isDocumentFileV1,
  isWorkspaceFile,
  workspaceFileId,
  type WorkspaceFile,
} from './document-files';
import { createWorkspaceCellRegistry } from '../frames/plugins';
import {
  captureTextCommentAnchor,
  resolveTextCommentAnchor,
} from '@w-sue/board-react-text/schema';

export interface WorkspaceReference {
  sourceId: string;
  targetId: string;
  targetKind: 'canvas' | 'document';
}
export interface WorkspaceReferenceGraph {
  targetsOf: ReadonlyMap<string, readonly WorkspaceReference[]>;
  referencedBy: ReadonlyMap<string, readonly WorkspaceReference[]>;
}
export function buildWorkspaceReferenceGraph(
  files: readonly WorkspaceFile[],
): WorkspaceReferenceGraph {
  const targetsOf = new Map<string, WorkspaceReference[]>();
  const referencedBy = new Map<string, WorkspaceReference[]>();
  files.forEach((file) => {
    const references = workspaceReferences(file);
    targetsOf.set(workspaceFileId(file), references);
    references.forEach((ref) =>
      referencedBy.set(ref.targetId, [
        ...(referencedBy.get(ref.targetId) ?? []),
        ref,
      ]),
    );
  });
  return { targetsOf, referencedBy };
}

/** Roots whose export closure contains a document, without cloning export data. */
export function workspaceDocumentDependents(
  files: readonly WorkspaceFile[],
  references: WorkspaceReferenceGraph,
): ReadonlySet<string> {
  const present = new Set(files.map(workspaceFileId));
  const dependents = new Map<string, string[]>();
  references.referencedBy.forEach((sources, targetId) =>
    dependents.set(
      targetId,
      sources.map((source) => source.sourceId),
    ),
  );
  const result = new Set(files.filter(isDocumentFileV1).map((file) => file.id));
  // Follow actual reverse references once, including cycles.
  for (const id of result)
    for (const sourceId of dependents.get(id) ?? [])
      if (present.has(sourceId)) result.add(sourceId);
  return result;
}
export function workspaceExportBundle(
  files: WorkspaceFile[],
  rootFileId: string,
) {
  return {
    format: 'verd-canvas-bundle' as const,
    version: 1 as const,
    files,
    rootFileId,
  };
}
export function parseWorkspaceExport(value: unknown): WorkspaceFile[] | null {
  if (isWorkspaceFile(value)) return [value];
  if (!value || typeof value !== 'object') return null;
  const bundle = value as {
    format?: unknown;
    version?: unknown;
    files?: unknown;
  };
  return bundle.format === 'verd-canvas-bundle' &&
    bundle.version === 1 &&
    Array.isArray(bundle.files) &&
    bundle.files.every(isWorkspaceFile)
    ? bundle.files
    : null;
}
export function workspaceReferences(file: WorkspaceFile): WorkspaceReference[] {
  const sourceId = workspaceFileId(file);
  const result: WorkspaceReference[] = [];
  if (file.format === 'verd-frame') {
    Object.values(file.cells).forEach((cell) => {
      if (isFrameReferenceCell(cell))
        result.push({
          sourceId,
          targetId: cell.data.targetFrameId,
          targetKind: 'canvas',
        });
      if (isDocumentCell(cell))
        result.push({
          sourceId,
          targetId: cell.data.targetDocumentId,
          targetKind: 'document',
        });
    });
  } else {
    const visit = (node: BoardTextNode) => {
      if (node.type === 'codeBlock') return;
      if (node.type === 'documentExcerpt')
        result.push({
          sourceId,
          targetId: String(node.attrs?.['targetDocumentId'] ?? ''),
          targetKind: 'document',
        });
      if (node.type === 'frameReference')
        result.push({
          sourceId,
          targetId:
            typeof node.attrs?.['targetFrameId'] === 'string'
              ? node.attrs['targetFrameId']
              : '',
          targetKind: 'canvas',
        });
      node.content?.forEach(visit);
    };
    visit(file.text.content);
  }
  return result;
}

/** Actual reference closure, finite even for cycles. */
export function workspaceFileClosure(
  files: readonly WorkspaceFile[],
  rootId: string,
): WorkspaceFile[] {
  const byId = new Map(files.map((file) => [workspaceFileId(file), file]));
  const references = buildWorkspaceReferenceGraph(files);
  const seen = new Set<string>();
  const result: WorkspaceFile[] = [];
  const visit = (id: string) => {
    const file = byId.get(id);
    if (!file || seen.has(id)) return;
    seen.add(id);
    result.push(file);
    references.targetsOf.get(id)?.forEach((ref) => visit(ref.targetId));
  };
  visit(rootId);
  return result;
}

export function validateWorkspaceReferences(
  files: readonly WorkspaceFile[],
  requireTargets = false,
): FrameFileDiagnostic[] {
  const byId = new Map(files.map((file) => [workspaceFileId(file), file]));
  return files.flatMap((file) =>
    workspaceReferences(file).flatMap((ref) => {
      const target = byId.get(ref.targetId);
      const valid = target
        ? ref.targetKind === 'canvas'
          ? target.format === 'verd-frame'
          : target.format === 'verd-document'
        : !requireTargets;
      return valid && ref.targetId
        ? []
        : [
            {
              frameId: ref.sourceId,
              message: `Invalid ${ref.targetKind} reference target: ${ref.targetId}`,
            },
          ];
    }),
  );
}

function remapText(
  node: BoardTextNode,
  ids: ReadonlyMap<string, string>,
): BoardTextNode {
  if (node.type === 'codeBlock') return node;
  const attrs =
    node.type === 'frameReference'
      ? {
          ...node.attrs,
          targetFrameId:
            ids.get(String(node.attrs?.['targetFrameId'])) ??
            node.attrs?.['targetFrameId'],
        }
      : node.type === 'documentExcerpt'
        ? {
            ...node.attrs,
            targetDocumentId:
              ids.get(String(node.attrs?.['targetDocumentId'])) ??
              node.attrs?.['targetDocumentId'],
          }
        : node.attrs;
  return {
    ...node,
    ...(attrs ? { attrs } : {}),
    ...(node.content
      ? { content: node.content.map((child) => remapText(child, ids)) }
      : {}),
  };
}

/** Allocate once across both file kinds, then rewrite typed identities and links. */
export function remapWorkspaceFiles(
  files: readonly WorkspaceFile[],
  collide: (id: string) => boolean,
  createId: () => string,
  copy?: { rootId: string },
  registry: CellRegistry = createWorkspaceCellRegistry(),
): { files: WorkspaceFile[]; idMap: Map<CellId, CellId> } {
  const all = files.flatMap((file) =>
    file.format === 'verd-frame'
      ? [file.frame.id, ...Object.keys(file.cells)]
      : [file.id],
  );
  if (new Set(all).size !== all.length)
    throw new Error('Duplicate identity in imported files');
  const claimed = new Set(all);
  const idMap = new Map<string, string>();
  for (const id of all) {
    if (!copy && !collide(id)) continue;
    let next = createId();
    while (claimed.has(next) || collide(next)) next = createId();
    claimed.add(next);
    idMap.set(id, next);
  }
  const copiedOwners = new Map(
    files.flatMap((file) => {
      if (file.format !== 'verd-frame') return [];
      const owner = idMap.get(file.frame.id) ?? file.frame.id;
      return [file.frame.id, ...Object.keys(file.cells)].map(
        (id) => [idMap.get(id) ?? id, owner] as const,
      );
    }),
  );
  const targetOwnerOf = (id: string) => copiedOwners.get(id);
  const remapped = files.map((original): WorkspaceFile => {
    const file = structuredClone(original);
    if (file.format === 'verd-document') {
      const id = idMap.get(file.id) ?? file.id;
      const content = remapText(file.text.content, idMap);
      const text = mapBoardTextLinks({ ...file.text, id, content }, (href) =>
        remapWorkspaceLink(href, {
          idMap,
          sourceFileId: file.id,
          targetFileId: id,
          targetOwnerOf,
        }),
      ) as BoardTextDocument;
      text.plainText = deriveBoardTextPlainText(text.content);
      const comments =
        file.comments &&
        remapCommentThreads(
          file.comments,
          idMap,
          copy ? createId : undefined,
        ).map((thread) => {
          if (
            thread.anchor.kind !== 'text' ||
            thread.anchor.state !== 'attached'
          )
            return thread;
          // Identity/link remapping preserves content positions. Rebase only a
          // range proven valid in the source, never a stale or guessed quote.
          const range = resolveTextCommentAnchor(
            file.text.content,
            thread.anchor,
          );
          const anchor = range && captureTextCommentAnchor(text.content, range);
          return anchor && anchor.quote === thread.anchor.quote
            ? {
                ...thread,
                anchor: {
                  ...anchor,
                  originalQuote:
                    thread.anchor.originalQuote ?? thread.anchor.quote,
                },
              }
            : thread;
        });
      return {
        ...file,
        id,
        text,
        ...(comments ? { comments } : {}),
      };
    }
    if (file.format === 'verd-markdown') {
      const id = idMap.get(file.id) ?? file.id;
      const content = remapText(file.text.content, idMap);
      const text = mapBoardTextLinks({ ...file.text, id, content }, (href) =>
        remapWorkspaceLink(href, {
          idMap,
          sourceFileId: file.id,
          targetFileId: id,
          targetOwnerOf,
        }),
      ) as BoardTextDocument;
      text.plainText = deriveBoardTextPlainText(text.content);
      return {
        ...file,
        id,
        text,
      };
    }
    const next = remapFrameFileIds(file, idMap, { registry, targetOwnerOf });
    if (next.comments && copy)
      next.comments = remapCommentThreads(next.comments, new Map(), createId);
    return next;
  });
  return { files: remapped, idMap };
}
