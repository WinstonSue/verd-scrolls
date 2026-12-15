import { commentKind, type BoardTextNode } from '@w-sue/board-common';
import { createDocumentSchema } from '@w-sue/board-react-text/schema';
import { aiOptimizeLabel } from '@w-sue/verd-board-ui';
import {
  isTextDocumentFile,
  isWorkspaceContentPath,
  type LocalOptimizationScope,
  type LocalOptimizationTarget,
  type WorkspaceFile,
  type WorkspaceSession,
  type WorkspaceSessionSnapshot,
} from '@w-sue/verd-board-workspace';
import type {
  AgentTarget,
  OptimizationRun,
  PreparedAgentTask,
} from './workspace-agent-dialog';

export type FileAgentTarget = Extract<AgentTarget, { kind: 'file' }>;

function positionalContent(
  node: BoardTextNode,
  peer?: BoardTextNode,
): BoardTextNode {
  // Imported Markdown can acquire a block ID in the editor before it is
  // materialized by the host. Keep IDs when both snapshots have one.
  return {
    ...node,
    attrs:
      node.attrs?.['blockId'] && !peer?.attrs?.['blockId']
        ? { ...node.attrs, blockId: undefined }
        : node.attrs,
    content: node.content?.map((child, index) =>
      positionalContent(child, peer?.content?.[index]),
    ),
  };
}

export function prepareFileAgentTask(
  state: WorkspaceSessionSnapshot,
  task: string,
  target: FileAgentTarget,
): PreparedAgentTask {
  const entry =
    state.documents.get(target.fileId) ?? state.files.get(target.fileId);
  if (!entry || !isWorkspaceContentPath(entry.path, state.entries))
    throw new Error('TARGET_UNAVAILABLE');
  if (target.documentContent) {
    if (!isTextDocumentFile(entry.file)) throw new Error('TARGET_CHANGED');
    const schema = createDocumentSchema();
    let matches = false;
    try {
      const editorContent = target.documentContent;
      const savedContent = entry.file.text.content;
      matches = schema
        .nodeFromJSON(positionalContent(editorContent, savedContent))
        .eq(
          schema.nodeFromJSON(positionalContent(savedContent, editorContent)),
        );
    } catch {
      // An invalid saved document also invalidates the selection.
    }
    if (!matches) throw new Error('TARGET_CHANGED');
  }
  if (
    target.cellIds?.some(
      (id) =>
        entry.file.format !== 'verd-frame' ||
        (entry.file.frame.id !== id && !Object.hasOwn(entry.file.cells, id)),
    )
  )
    throw new Error('TARGET_CHANGED');
  if (
    target.commentIds?.some(
      (id) =>
        entry.file.format === 'verd-markdown' ||
        !entry.file.comments?.some((thread) => thread.id === id),
    )
  )
    throw new Error('TARGET_CHANGED');
  return {
    request: {
      task,
      target: {
        fileId: target.fileId,
        text: target.text,
        cellIds: target.cellIds,
        commentIds: target.commentIds,
        comments:
          target.commentIds && entry.file.format !== 'verd-markdown'
            ? entry.file.comments
                ?.filter((thread) => target.commentIds!.includes(thread.id))
                .map((thread) => ({ ...thread, kind: commentKind(thread) }))
            : undefined,
        version: entry.version,
      },
    },
    focusPath: entry.path,
  };
}

type PrepareTask = (
  task: string,
  target: FileAgentTarget,
) => Promise<PreparedAgentTask>;

export function startFileOptimization(
  run: Omit<OptimizationRun, 'id' | 'started'>,
  scope: LocalOptimizationScope,
  locale: 'zh' | 'en',
  prepare: PrepareTask,
  documentContent?: FileAgentTarget['documentContent'],
): OptimizationRun {
  const { fileId, handle, client } = run;
  const id = crypto.randomUUID();
  const started = (async () => {
    const { request } = await prepare(aiOptimizeLabel(locale), {
      kind: 'file',
      fileId,
      cellIds: scope.kind === 'nodes' ? scope.ids : undefined,
      documentContent,
    });
    const target = request.target;
    if (!target || !('fileId' in target) || !target.version)
      throw new Error('TARGET_CHANGED');
    const input = { ...scope, fileId, version: target.version };
    try {
      const result = await client.request(handle, {
        type: 'optimize',
        requestId: id,
        target: input,
        locale,
      });
      return {
        target: input,
        state: 'state' in result ? result : { state: 'missing' as const },
      };
    } catch (cause) {
      if (!(cause instanceof TypeError)) throw cause;
      return { target: input, state: { state: 'running' as const } };
    }
  })();
  void started.catch(() => {});
  return { ...run, id, started };
}

export async function applyFileOptimization(
  session: WorkspaceSession,
  target: LocalOptimizationTarget,
  file: WorkspaceFile,
  retry: boolean,
  locale: 'zh' | 'en',
  prepare: PrepareTask,
) {
  if (retry) {
    if (await session.flush()) return;
    if (session.getState().mutationsPaused) throw new Error('SAVE_UNCONFIRMED');
    await session.syncFromHost();
    const state = session.getState();
    const entry =
      state.documents.get(target.fileId) ?? state.files.get(target.fileId);
    if (JSON.stringify(entry?.file) === JSON.stringify(file)) return;
    throw new Error(
      entry?.version === target.version ? 'SAVE_FAILED' : 'TARGET_CHANGED',
    );
  }
  const label = aiOptimizeLabel(locale);
  const { request } = await prepare(label, {
    kind: 'file',
    fileId: target.fileId,
  });
  if (
    !request.target ||
    !('fileId' in request.target) ||
    request.target.version !== target.version
  )
    throw new Error('TARGET_CHANGED');
  const result = await session.apply({
    type: 'file',
    file,
    expectedVersion: target.version,
    label,
  });
  if (!result.ok)
    throw new Error(
      result.diagnostics.map(({ message }) => message).join(', '),
    );
}
