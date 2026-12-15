import {
  createRelativeWorkspaceLink,
  createWorkspaceLink,
  mapBoardTextLinks,
  mapStandardCellLinks,
  parseWorkspaceLink,
  remapWorkspaceLink,
  resolveRelativeWorkspaceLink,
  type BoardTextDocument,
} from '@w-sue/board-common';
import type { CellId, CellRegistry } from '@w-sue/board-core';
import { rewriteMarkdownDocumentLinks } from '@w-sue/board-markdown-to-text';
import { baseName, isMarkdownPath } from '../host/workspace-host';
import {
  createDocumentFile,
  isMarkdownDocumentFile,
  markdownFileId,
  workspaceFileDisplayName,
  workspaceFileId,
  type DocumentFileV1,
  type MarkdownDocumentFile,
  type WorkspaceFile,
} from './document-files';

export interface WorkspacePathMove {
  from: string;
  to: string;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Maps a workspace path through a set of file or directory moves. */
export function mapMovedWorkspacePath(
  path: string,
  moves: readonly WorkspacePathMove[],
): string {
  for (const move of moves) {
    if (path === move.from) return move.to;
    if (path.startsWith(move.from + '/'))
      return move.to + path.slice(move.from.length);
  }
  return path;
}

function remapNativeLinksInFile(
  file: WorkspaceFile,
  idMap: ReadonlyMap<string, string>,
  registry: CellRegistry,
): { file: WorkspaceFile; changed: boolean } {
  if (!idMap.size) return { file, changed: false };
  const sourceId = workspaceFileId(file);
  let changed = false;
  const rewriteHref = (href: string) => {
    const next = remapWorkspaceLink(href, { idMap, sourceFileId: sourceId });
    if (next !== href) changed = true;
    return next;
  };
  if (file.format === 'verd-document') {
    const text = mapBoardTextLinks(file.text, rewriteHref) as BoardTextDocument;
    return changed
      ? { file: { ...file, text }, changed: true }
      : { file, changed: false };
  }
  if (file.format === 'verd-frame') {
    const next = clone(file);
    for (const cell of [next.frame, ...Object.values(next.cells)]) {
      mapStandardCellLinks(cell, rewriteHref);
      registry.plugins.forEach((plugin) =>
        plugin.mapLinks?.(cell, rewriteHref),
      );
    }
    return changed ? { file: next, changed: true } : { file, changed: false };
  }
  return { file, changed: false };
}

/**
 * Rewrites relative Markdown links/images (across `.md` files) and `verd://file/md:...`
 * links (across native `.verd-doc.json` / `.verd` files) for a batch of workspace moves.
 * Returns only files whose content actually changed (keyed by their POST-move fileId).
 */
export function rewriteWorkspaceLinksForMoves(
  entries: ReadonlyMap<CellId, { file: WorkspaceFile; path: string }>,
  moves: readonly WorkspacePathMove[],
  registry: CellRegistry,
): {
  updated: Map<CellId, { file: WorkspaceFile; path: string }>;
  markdownIdMap: Map<CellId, CellId>;
} {
  const markdownIdMap = new Map<CellId, CellId>();
  const updated = new Map<CellId, { file: WorkspaceFile; path: string }>();
  if (!moves.length) return { updated, markdownIdMap };

  for (const [id, entry] of entries) {
    const nextPath = mapMovedWorkspacePath(entry.path, moves);
    if (isMarkdownDocumentFile(entry.file) && nextPath !== entry.path) {
      markdownIdMap.set(id, markdownFileId(nextPath));
    }
  }

  for (const [id, entry] of entries) {
    const oldPath = entry.path;
    const nextPath = mapMovedWorkspacePath(oldPath, moves);
    if (isMarkdownDocumentFile(entry.file)) {
      const nextId = markdownIdMap.get(id) ?? id;
      const rewritten = rewriteMarkdownDocumentLinks(
        entry.file.text,
        (href, kind) => {
          const rel = resolveRelativeWorkspaceLink(href, oldPath);
          if (rel) {
            const targetNextPath = mapMovedWorkspacePath(rel.path, moves);
            if (nextPath !== oldPath || targetNextPath !== rel.path) {
              return createRelativeWorkspaceLink(
                nextPath,
                targetNextPath,
                kind === 'link' ? rel.slug : undefined,
              );
            }
            return null;
          }
          if (kind === 'link' && markdownIdMap.size) {
            const next = remapWorkspaceLink(href, {
              idMap: markdownIdMap,
              sourceFileId: id,
            });
            return next !== href ? next : null;
          }
          return null;
        },
      );
      if (rewritten.changed) {
        updated.set(nextId, {
          path: nextPath,
          file: {
            ...entry.file,
            id: nextId,
            title:
              nextPath !== oldPath
                ? workspaceFileDisplayName(baseName(nextPath)) ||
                  entry.file.title
                : entry.file.title,
            text: { ...rewritten.document, id: nextId },
          },
        });
      }
      continue;
    }

    if (markdownIdMap.size) {
      const remapped = remapNativeLinksInFile(
        entry.file,
        markdownIdMap,
        registry,
      );
      if (remapped.changed) {
        updated.set(id, { path: nextPath, file: remapped.file });
      }
    }
  }

  return { updated, markdownIdMap };
}

/**
 * Prepares an atomic upgrade from a workspace `.md` file into a native
 * `.verd-doc.json` file, upgrading outgoing relative workspace links to
 * `verd://file/...` and updating inbound links across `.md` and native files.
 */
export function prepareMarkdownUpgrade(
  entries: ReadonlyMap<CellId, { file: WorkspaceFile; path: string }>,
  sourceId: CellId,
  newId: CellId,
  newPath: string,
  registry: CellRegistry,
): {
  upgraded: DocumentFileV1;
  updatedOthers: Map<CellId, { file: WorkspaceFile; path: string }>;
} {
  const source = entries.get(sourceId);
  if (!source || !isMarkdownDocumentFile(source.file))
    throw new Error(`Not a Markdown file: ${sourceId}`);

  const fileIdByPath = new Map<string, CellId>();
  for (const [id, entry] of entries) {
    fileIdByPath.set(entry.path, id);
  }

  const upgradedText = rewriteMarkdownDocumentLinks(
    source.file.text,
    (href, kind) => {
      if (kind !== 'link') return null;
      const rel = resolveRelativeWorkspaceLink(href, source.path);
      if (!rel) return null;
      const targetId =
        rel.path === source.path
          ? newId
          : (fileIdByPath.get(rel.path) ??
            (isMarkdownPath(rel.path) ? markdownFileId(rel.path) : undefined));
      if (!targetId) return null;
      return createWorkspaceLink(
        rel.slug
          ? { kind: 'heading', fileId: targetId, slug: rel.slug }
          : { kind: 'file', fileId: targetId },
      );
    },
  ).document;

  const baseDoc = createDocumentFile(newId, source.file.title);
  const upgraded: DocumentFileV1 = {
    ...baseDoc,
    text: { ...upgradedText, id: newId },
  };

  const idMap = new Map<string, string>([[sourceId, newId]]);
  const updatedOthers = new Map<
    CellId,
    { file: WorkspaceFile; path: string }
  >();

  for (const [id, entry] of entries) {
    if (id === sourceId) continue;
    if (isMarkdownDocumentFile(entry.file)) {
      const rewritten = rewriteMarkdownDocumentLinks(
        entry.file.text,
        (href, kind) => {
          if (kind !== 'link') return null;
          const rel = resolveRelativeWorkspaceLink(href, entry.path);
          if (rel && rel.path === source.path) {
            return createRelativeWorkspaceLink(entry.path, newPath, rel.slug);
          }
          const parsed = parseWorkspaceLink(href, id);
          if (
            parsed &&
            parsed.kind !== 'folder' &&
            parsed.fileId === sourceId
          ) {
            return createRelativeWorkspaceLink(
              entry.path,
              newPath,
              parsed.kind === 'heading' ? parsed.slug : undefined,
            );
          }
          return null;
        },
      );
      if (rewritten.changed) {
        updatedOthers.set(id, {
          path: entry.path,
          file: { ...entry.file, text: rewritten.document },
        });
      }
      continue;
    }

    const remapped = remapNativeLinksInFile(entry.file, idMap, registry);
    if (remapped.changed) {
      updatedOthers.set(id, { path: entry.path, file: remapped.file });
    }
  }

  return { upgraded, updatedOthers };
}

/**
 * Prepares a workspace `.md` sibling copy from a native `.verd-doc.json` file,
 * converting `verd://file/...` links to standard relative paths and optionally
 * applying `verd-asset:` -> relative path image rewrites.
 */
export function prepareDocumentToMarkdown(
  entries: ReadonlyMap<CellId, { file: WorkspaceFile; path: string }>,
  sourceDoc: DocumentFileV1,
  targetPath: string,
  assetRewrites?: Readonly<Record<string, string>>,
): MarkdownDocumentFile {
  const pathById = new Map<CellId, string>();
  for (const [id, entry] of entries) {
    pathById.set(id, entry.path);
  }
  const targetId = markdownFileId(targetPath);
  const rewritten = rewriteMarkdownDocumentLinks(
    sourceDoc.text,
    (href, kind) => {
      if (kind === 'image') {
        if (assetRewrites && href in assetRewrites) return assetRewrites[href];
        return null;
      }
      const parsed = parseWorkspaceLink(href, sourceDoc.id);
      if (!parsed || parsed.kind === 'folder') return null;
      const destPath = pathById.get(parsed.fileId);
      if (!destPath) return null;
      const slug =
        parsed.kind === 'heading' && !parsed.slug.startsWith('block:')
          ? parsed.slug
          : undefined;
      return createRelativeWorkspaceLink(targetPath, destPath, slug);
    },
  ).document;

  return {
    format: 'verd-markdown',
    version: 1,
    id: targetId,
    title: workspaceFileDisplayName(baseName(targetPath)) || sourceDoc.title,
    text: { ...rewritten, id: targetId },
    markdown: {
      bom: '',
      newline: '\n',
      trailingNewline: true,
      warnings: [],
    },
  };
}
