import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  cellOwnerIndex,
  isFrameFileV2,
  isWorkspaceContentPath,
  isWorkspaceFile,
  openWorkspaceSession,
  storeAttachment,
  validateNativeWorkspace,
  workspaceFileId,
  type WorkspaceEditCredential,
} from '@w-sue/verd-board-workspace';
import {
  deriveBoardTextPlainText,
  parseWorkspaceLink,
  type CommentAnchor,
  type CommentStatus,
} from '@w-sue/board-common';
import { canonicalRoot } from '@w-sue/verd-board-file-workspace';
import { applyPreparedBatch } from '../apply';
import { prepareAuthoringBatch } from '../authoring';
import { inspectComments } from '../comment-context';
import type { AuthoringOperation, PreparedBatch } from '../types';
import { checkedAuthoringLease } from './authoring-lease';
import { createFsWorkspaceHost } from './workspace-host-fs';
import { readNativeSnapshot, type NativeSnapshot } from './workspace-lock';

const MARKDOWN_SUFFIX_RE = /\.(?:md|markdown)$/i;
const MARKDOWN_INSPECT_MAX_BYTES = 2 * 1024 * 1024;

export async function checkedOutputPath(root: string, output: string) {
  const [workspaceRoot, destination] = await Promise.all([
    canonicalRoot(root),
    canonicalRoot(path.resolve(output)),
  ]);
  const relative = path.relative(workspaceRoot, destination);
  if (
    !relative ||
    (!relative.startsWith('..' + path.sep) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  )
    throw new Error(
      'INVALID_OUTPUT: write plans, credentials and previews outside the workspace',
    );
  return destination;
}

export function applyPlanOverlay(
  snapshot: NativeSnapshot,
  plan?: PreparedBatch,
) {
  if (!plan) return snapshot.entries;
  if (
    plan.workspaceVersion !== snapshot.version ||
    (plan.resourceId ?? null) !== (snapshot.resourceId ?? null)
  )
    throw new Error(
      'VERSION_CONFLICT: workspace or shared tool/specification version changed; prepare again',
    );
  const removed = new Set([
    ...plan.removeIds,
    ...plan.files.map((e) => workspaceFileId(e.file)),
  ]);
  return [
    ...snapshot.entries.filter(
      (e) => !isWorkspaceFile(e.file) || !removed.has(workspaceFileId(e.file)),
    ),
    ...plan.files.map((e) => ({ ...e, source: '', version: '' })),
  ];
}

export interface InspectWorkspaceOptions {
  includeContent?: boolean;
  includeComments?: boolean;
  includeBlocks?: boolean;
  snapshot?: NativeSnapshot;
}

async function tryInspectMarkdownFile(root: string, query: string) {
  const normalized = query.replace(/\\/g, '/').replace(/^\.\//, '');
  if (
    !MARKDOWN_SUFFIX_RE.test(normalized) ||
    !isWorkspaceContentPath(normalized)
  )
    return null;
  const resolvedRoot = await canonicalRoot(root);
  const target = path.resolve(resolvedRoot, normalized);
  const relative = path.relative(resolvedRoot, target);
  if (
    !relative ||
    relative.startsWith('..' + path.sep) ||
    relative === '..' ||
    path.isAbsolute(relative)
  )
    return null;
  const stat = await fs.stat(target).catch(() => null);
  if (!stat?.isFile()) return null;
  if (stat.size > MARKDOWN_INSPECT_MAX_BYTES)
    throw new Error('Markdown file exceeds 2 MiB inspect limit');
  const realTarget = await fs.realpath(target);
  const realRel = path.relative(resolvedRoot, realTarget);
  if (
    realRel.startsWith('..' + path.sep) ||
    realRel === '..' ||
    path.isAbsolute(realRel)
  )
    return null;
  const markdown = await fs.readFile(realTarget, 'utf8');
  return {
    path: normalized,
    format: 'markdown' as const,
    title: path.basename(normalized).replace(MARKDOWN_SUFFIX_RE, ''),
    size: stat.size,
    markdown,
  };
}

export async function inspectWorkspace(
  root: string,
  query?: string,
  options: InspectWorkspaceOptions = {},
): Promise<{ result: unknown; exitCode?: number }> {
  const snapshot = options.snapshot ?? (await readNativeSnapshot(root));
  const link = query ? parseWorkspaceLink(query) : null;
  if (link?.kind === 'cell') {
    const frames = snapshot.entries.flatMap((entry) =>
      isFrameFileV2(entry.file) ? [{ ...entry, file: entry.file }] : [],
    );
    const owner = cellOwnerIndex(frames.map((entry) => entry.file)).get(
      link.cellId,
    );
    const matching = frames.filter((entry) => entry.file.frame.id === owner);
    if (!owner || matching.length !== 1) {
      const ambiguous = owner === null || matching.length > 1;
      return {
        exitCode: 2,
        result: {
          code: ambiguous ? 'ambiguous-cell' : 'missing-cell',
          cellId: link.cellId,
          error: ambiguous
            ? 'The node identity is ambiguous'
            : 'The node does not exist',
        },
      };
    }
    const entry = matching[0];
    const isRoot = entry.file.frame.id === link.cellId;
    return {
      result: {
        fileId: owner,
        path: entry.path,
        fileVersion: entry.version,
        pointer: isRoot
          ? '/frame'
          : '/cells/' + link.cellId.replace(/~/g, '~0').replace(/\//g, '~1'),
        node: isRoot ? entry.file.frame : entry.file.cells[link.cellId],
        ...(entry.file.comments?.length
          ? { comments: inspectComments(entry.file, link.cellId) }
          : {}),
      },
    };
  }
  const normalizedQuery = link?.kind === 'file' ? link.fileId : query;
  const entries = normalizedQuery
    ? snapshot.entries.filter(
        (e) =>
          (isWorkspaceFile(e.file) &&
            workspaceFileId(e.file) === normalizedQuery) ||
          e.path === normalizedQuery,
      )
    : snapshot.entries;
  if (normalizedQuery && !entries.length) {
    const markdown = await tryInspectMarkdownFile(root, normalizedQuery);
    if (markdown) {
      return {
        result: {
          root: snapshot.root,
          version: snapshot.version,
          entries: [
            options.includeContent === false
              ? {
                  path: markdown.path,
                  format: markdown.format,
                  title: markdown.title,
                  size: markdown.size,
                }
              : markdown,
          ],
          diagnostics: [],
        },
      };
    }
    throw new Error('Unknown file');
  }
  const includeContent = options.includeContent ?? Boolean(normalizedQuery);
  const includeComments = options.includeComments ?? Boolean(normalizedQuery);
  const includeBlocks = options.includeBlocks ?? Boolean(normalizedQuery);
  return {
    result: {
      root: snapshot.root,
      version: snapshot.version,
      entries: entries.map((e) => {
        if (!isWorkspaceFile(e.file))
          return { path: e.path, version: e.version, invalid: true };
        const file = e.file;
        const metadata = {
          path: e.path,
          version: e.version,
          fileId: workspaceFileId(file),
          format: file.format,
          title: file.format === 'verd-frame' ? file.frame.name : file.title,
          ...(file.format !== 'verd-markdown' && file.comments?.length
            ? {
                commentCount: file.comments.length,
                openCommentCount: file.comments.filter(
                  (thread) => thread.status === 'open',
                ).length,
              }
            : {}),
        };
        if (!normalizedQuery) return metadata;
        return {
          ...metadata,
          ...(includeContent ? { file } : {}),
          ...(includeComments &&
          file.format !== 'verd-markdown' &&
          file.comments?.length
            ? { comments: inspectComments(file) }
            : {}),
          ...(includeBlocks && file.format !== 'verd-frame'
            ? {
                blocks: file.text.content.content?.map((b, index) => ({
                  index,
                  type: b.type,
                  ...(typeof b.attrs?.['blockId'] === 'string'
                    ? { blockId: b.attrs['blockId'] }
                    : {}),
                  text: deriveBoardTextPlainText(b).slice(0, 200),
                })),
              }
            : {}),
        };
      }),
      diagnostics: [
        ...snapshot.diagnostics,
        ...validateNativeWorkspace(snapshot.entries, {
          folderIds: snapshot.folderIds,
        }),
      ],
    },
  };
}

export async function validateWorkspace(
  root: string,
  options: {
    plan?: PreparedBatch;
    profile?: 'authoring' | 'runtime';
    snapshot?: NativeSnapshot;
  } = {},
) {
  const profile = options.profile ?? 'authoring';
  if (profile !== 'runtime' && profile !== 'authoring')
    throw new Error('Unknown validation profile');
  const snapshot = options.snapshot ?? (await readNativeSnapshot(root));
  const entries = applyPlanOverlay(snapshot, options.plan);
  const diagnostics = [
    ...snapshot.diagnostics,
    ...validateNativeWorkspace(entries, {
      profile,
      folderIds: snapshot.folderIds,
    }),
  ];
  const valid = !diagnostics.some((d) => d.severity === 'error');
  return {
    result: { valid, diagnostics },
    exitCode: valid ? 0 : 1,
  };
}

export async function importWorkspaceResource(
  root: string,
  options: {
    inputPath: string;
    mime?: string;
    credential: WorkspaceEditCredential;
  },
) {
  const source = path.resolve(options.inputPath);
  const name = path.basename(source);
  const extension = path.extname(name).toLowerCase();
  const mime =
    options.mime ||
    (
      {
        '.pdf': 'application/pdf',
        '.mp3': 'audio/mpeg',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.wav': 'audio/wav',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
      } as Record<string, string>
    )[extension] ||
    'application/octet-stream';
  const limit =
    (/^image\//.test(mime) ? 10 : /^(audio|video)\//.test(mime) ? 100 : 50) *
    1024 *
    1024;
  if ((await fs.stat(source)).size > limit)
    throw new Error('Attachment exceeds size limit');
  await checkedAuthoringLease(root, options.credential);
  const host = createFsWorkspaceHost({
    defaultRoot: () => root,
    editActor: 'agent',
    editLease: () => options.credential,
  });
  const handle = await host.openWorkspace({ path: root });
  if (!handle) throw new Error('Workspace could not be opened');
  const session = await openWorkspaceSession(host, handle);
  try {
    return await storeAttachment(
      session,
      new File([await fs.readFile(source)], name, { type: mime }),
    );
  } finally {
    await host.closeWorkspace(handle);
  }
}

export type CommentOperationInput =
  | {
      action: 'list';
      fileId: string;
      cellId?: string;
    }
  | {
      action: 'create';
      fileId: string;
      id?: string;
      anchor: CommentAnchor;
      body: string;
      credential?: WorkspaceEditCredential;
      apply?: boolean;
    }
  | {
      action: 'reply';
      fileId: string;
      commentId: string;
      body: string;
      credential?: WorkspaceEditCredential;
      apply?: boolean;
    }
  | {
      action: 'set_status';
      fileId: string;
      commentId: string;
      status: CommentStatus;
      credential?: WorkspaceEditCredential;
      apply?: boolean;
    };

export async function commentOperation(
  root: string,
  input: CommentOperationInput,
) {
  const snapshot = await readNativeSnapshot(root);
  const target = snapshot.entries.find(
    (entry) =>
      isWorkspaceFile(entry.file) &&
      workspaceFileId(entry.file) === input.fileId,
  );
  if (!target || !isWorkspaceFile(target.file))
    throw new Error('Unknown file: ' + input.fileId);

  if (target.file.format === 'verd-markdown')
    throw new Error('Comments require a native document or canvas');
  if (input.action === 'list') {
    const comments = inspectComments(target.file, input.cellId);
    return {
      fileId: input.fileId,
      path: target.path,
      version: target.version,
      comments,
    };
  }

  let op: AuthoringOperation;
  if (input.action === 'create') {
    op = {
      type: 'comment.create',
      fileId: input.fileId,
      ...(input.id ? { id: input.id } : {}),
      anchor: input.anchor,
      body: input.body,
    };
  } else if (input.action === 'reply') {
    op = {
      type: 'comment.reply',
      fileId: input.fileId,
      commentId: input.commentId,
      body: input.body,
    };
  } else {
    op = {
      type: 'comment.setStatus',
      fileId: input.fileId,
      commentId: input.commentId,
      status: input.status,
    };
  }

  const shouldApply = input.apply ?? true;
  if (shouldApply && !input.credential)
    throw new Error(
      'EDIT_LEASE_REQUIRED: acquire an edit lock before applying comment changes',
    );
  if (input.credential) await checkedAuthoringLease(root, input.credential);
  const batch = await prepareAuthoringBatch(snapshot, [op]);
  if (batch.diagnostics.some((d) => d.severity === 'error')) {
    return {
      applied: false,
      batch,
      diagnostics: batch.diagnostics,
    };
  }
  if (!shouldApply) {
    return {
      applied: false,
      batch,
      diagnostics: batch.diagnostics,
    };
  }
  const receipt = await applyPreparedBatch(root, batch, input.credential);
  return {
    applied: true,
    transactionId: batch.transactionId,
    idMap: batch.idMap,
    receipt,
    diagnostics: batch.diagnostics,
  };
}
