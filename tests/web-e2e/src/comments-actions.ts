import { expect, type Locator, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DocumentFileV1 } from '../../../packages/workspace/core/src/documents/document-files';
import type { FrameFileV2 } from '../../../packages/workspace/core/src/frames/frame-files';
import { activeTabTitle } from './tab-actions';

export const commentDocumentId = 'comments-document';
export const commentCanvasId = 'comments-canvas';
export const commentShapeId = 'comments-shape';
export const commentDocumentTitle = 'Comment document';
export const commentCanvasTitle = 'Comment canvas';
export const commentDocumentShellId = 'comments-document-shell';
export const commentCanvasShellId = 'comments-canvas-shell';
export const commentSourceCanvasId = 'comments-source-canvas';
export const commentSourceCanvasTitle = 'Comment source canvas';
export const commentDocumentBody =
  'Review this paragraph carefully.\nA second paragraph stays separate.';
export const commentInput = '请补充这里的依据 <b>保持纯文本</b>';

export function commentWorkspaceFixture() {
  const document: DocumentFileV1 = {
    format: 'verd-document',
    version: 1,
    id: commentDocumentId,
    title: commentDocumentTitle,
    text: {
      schemaVersion: 1,
      id: commentDocumentId,
      kind: 'block',
      plainText: commentDocumentBody,
      content: {
        type: 'doc',
        content: commentDocumentBody.split('\n').map((text, index) => ({
          type: 'paragraph',
          attrs: { blockId: `comments-paragraph-${index}` },
          content: [{ type: 'text', text }],
        })),
      },
    },
  };
  const canvas: FrameFileV2 = {
    format: 'verd-frame',
    version: 2,
    frame: {
      id: commentCanvasId,
      name: commentCanvasTitle,
      kind: 'frame',
      cellType: 'frame',
      geometry: { x: 0, y: 0, width: 960, height: 640 },
      children: [commentShapeId],
      groups: [],
    },
    cells: {
      [commentShapeId]: {
        id: commentShapeId,
        kind: 'geometry',
        cellType: 'node',
        geometry: {
          x: 160,
          y: 160,
          width: 220,
          height: 100,
          outline: 'rectangle',
        },
        content: { label: 'Review node' },
      },
    },
  };
  return { document, canvas };
}

/** Independent sources make shell comments and source comments distinguishable on disk. */
export function commentReferenceWorkspaceFixture() {
  const { document, canvas: sourceCanvas } = commentWorkspaceFixture();
  sourceCanvas.frame = {
    ...sourceCanvas.frame,
    id: commentSourceCanvasId,
    name: commentSourceCanvasTitle,
  };
  const canvas: FrameFileV2 = {
    format: 'verd-frame',
    version: 2,
    frame: {
      id: commentCanvasId,
      name: commentCanvasTitle,
      kind: 'frame',
      cellType: 'frame',
      geometry: { x: 0, y: 0, width: 1200, height: 640 },
      children: [commentDocumentShellId, commentCanvasShellId],
      groups: [],
    },
    cells: {
      [commentDocumentShellId]: {
        id: commentDocumentShellId,
        kind: 'document-frame',
        cellType: 'node',
        geometry: { x: 40, y: 80, width: 500, height: 440 },
        data: { targetDocumentId: commentDocumentId },
      },
      [commentCanvasShellId]: {
        id: commentCanvasShellId,
        kind: 'frame-reference',
        cellType: 'node',
        geometry: { x: 620, y: 80, width: 500, height: 440 },
        data: { targetFrameId: commentSourceCanvasId },
      },
    },
  };
  return { document, canvas, sourceCanvas };
}

export const activeCommentsPane = (page: Page) =>
  page.locator('.workspace-pane.is-active');
export const activeCommentsPanel = (page: Page) =>
  activeCommentsPane(page).getByTestId('comments-panel');

export async function openCommentsFile(page: Page, title: string) {
  await page
    .locator('.file-tree-name')
    .filter({ hasText: new RegExp(`^${title}$`) })
    .click();
  await expect(activeTabTitle(page)).toHaveText(title);
  await page.locator('.workspace-content[aria-busy="false"]').waitFor();
}

/** Meta+Home/End scroll on macOS without reliably collapsing the native selection. */
export async function moveCommentTextCursor(
  editor: Locator,
  edge: 'start' | 'end',
) {
  await editor.press('ControlOrMeta+a');
  await expect
    .poll(() =>
      editor.evaluate((el) => {
        const selection = el.ownerDocument.getSelection();
        return (
          selection &&
          !selection.isCollapsed &&
          el.contains(selection.anchorNode) &&
          el.contains(selection.focusNode)
        );
      }),
    )
    .toBe(true);
  await editor.press(edge === 'start' ? 'ArrowLeft' : 'ArrowRight');
  await expect
    .poll(() =>
      editor.evaluate((el, edge) => {
        const selection = el.ownerDocument.getSelection();
        if (
          !selection?.isCollapsed ||
          !selection.anchorNode ||
          !el.contains(selection.anchorNode)
        )
          return false;
        const remaining = el.ownerDocument.createRange();
        remaining.selectNodeContents(el);
        if (edge === 'start')
          remaining.setEnd(selection.anchorNode, selection.anchorOffset);
        else remaining.setStart(selection.anchorNode, selection.anchorOffset);
        return remaining.toString() === '';
      }, edge),
    )
    .toBe(true);
}

/** Exercise the browser selection and the standard floating-toolbar entry. */
export async function selectCommentText(
  page: Page,
  selected = 'Review',
  editor = activeCommentsPane(page).locator('.tiptap'),
) {
  // Enter the embedded editor through its actual pointer scope. Repeated
  // programmatic focus/selection shortcuts can race the canvas focus restore.
  const paragraph = editor.locator('p').first();
  await paragraph.click();
  await expect(editor).toBeFocused();
  await paragraph.dblclick({ position: { x: 12, y: 10 }, delay: 50 });
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString()))
    .toBe(selected);
  await page.getByRole('button', { name: '添加评论', exact: true }).click();
  await expect(activeCommentsPanel(page)).toBeVisible();
  return activeCommentsPanel(page);
}

export async function postComment(
  panel: Locator,
  body: string,
  expectedTarget?: string,
) {
  await panel.getByRole('textbox', { name: '新评论', exact: true }).fill(body);
  if (expectedTarget)
    await expect(panel.getByTestId('comment-draft-target')).toHaveText(
      expectedTarget,
    );
  await panel.getByRole('button', { name: '提交评论', exact: true }).click();
  const thread = panel.locator('article').filter({ hasText: body });
  await expect(thread).toBeVisible();
  await expect(
    panel.getByRole('textbox', { name: '新评论', exact: true }),
  ).toBeEmpty();
  return thread;
}

interface ExternalAgentResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

// A real external writer keeps its bearer credential and prepared batch in its
// own process. Tests use only public lease state and successful/rejected replies.
const externalAgentScript = String.raw`
import { createInterface } from 'node:readline';
const [nodeEntry, agentEntry, workspace, fileId] = process.argv.slice(1);
const send = (value) => process.stdout.write(JSON.stringify(value) + '\n');
let node, agent, credential, plan;
try {
  node = await import(nodeEntry);
  agent = await import(agentEntry);
  send({ ready: true });
} catch (cause) {
  send({ readyError: String(cause) });
  process.exit(1);
}
try {
  for await (const line of createInterface({ input: process.stdin })) {
    const request = JSON.parse(line);
    try {
      let result;
      if (request.action === 'acquire') {
        const acquired = await node.editWorkspaceLease(workspace, {
          type: 'acquire', ownerId: 'external-comments-e2e', label: 'External Agent review',
        });
        credential = acquired.credential;
        result = acquired.state;
      } else if (request.action === 'prepare') {
        await node.checkedAuthoringLease(workspace, credential);
        plan = await agent.prepareAuthoringBatch(await node.readNativeSnapshot(workspace), [
          { type: 'document.set', fileId, markdown: 'Stale external writer must not publish' },
        ]);
        if (plan.diagnostics.some((item) => item.severity === 'error'))
          throw new Error('External plan validation failed: ' + JSON.stringify(plan.diagnostics));
        result = { valid: true, transactionId: plan.transactionId };
      } else if (request.action === 'renew') {
        result = (await node.editWorkspaceLease(workspace, { type: 'renew', credential })).state;
      } else if (request.action === 'apply') {
        result = await agent.applyPreparedBatch(workspace, plan, credential);
      } else throw new Error('Unknown external-agent action');
      send({ id: request.id, ok: true, result });
    } catch (cause) {
      send({ id: request.id, ok: false, error: String(cause) });
    }
  }
} finally {
  if (credential)
    await node.editWorkspaceLease(workspace, { type: 'release', credential }).catch(() => {});
}
`;

/** Preload the current built Agent before typing, so acquisition races real pending UI saves. */
export async function startExternalCommentAgent(workspace: string) {
  const directory = path.resolve(
    __dirname,
    '../../../packages/agent/runtime/dist',
  );
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      externalAgentScript,
      pathToFileURL(path.join(directory, 'node.js')).href,
      pathToFileURL(path.join(directory, 'index.js')).href,
      workspace,
      commentDocumentId,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let sequence = 0;
  let stderr = '';
  let readyResolve!: () => void;
  let readyReject!: (cause: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  const pending = new Map<
    number,
    {
      resolve(value: ExternalAgentResult): void;
      reject(cause: Error): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    let response: ExternalAgentResult & {
      id?: number;
      ready?: boolean;
      readyError?: string;
    };
    try {
      response = JSON.parse(line);
    } catch {
      return;
    }
    if (response.ready) {
      readyResolve();
      return;
    }
    if (response.readyError) {
      readyReject(new Error(response.readyError));
      return;
    }
    if (response.id === undefined) return;
    const call = pending.get(response.id);
    if (!call) return;
    pending.delete(response.id);
    clearTimeout(call.timer);
    call.resolve(response);
  });
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-16_000);
  });
  child.stdin.on('error', (error) => {
    readyReject(error);
    for (const call of pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    pending.clear();
  });
  child.on('error', (error) => readyReject(error));
  const closed = new Promise<void>((resolve) =>
    child.once('close', (code, signal) => {
      const error = new Error(
        `External Agent exited (${code ?? signal}): ${stderr}`,
      );
      readyReject(error);
      for (const call of pending.values()) {
        clearTimeout(call.timer);
        call.reject(error);
      }
      pending.clear();
      lines.close();
      resolve();
    }),
  );
  const startup = setTimeout(() => {
    readyReject(new Error('External Agent import timed out'));
    child.kill('SIGKILL');
  }, 30_000);
  try {
    await ready;
  } catch (cause) {
    child.kill('SIGKILL');
    await closed;
    throw cause;
  } finally {
    clearTimeout(startup);
  }
  return {
    request(action: 'acquire' | 'prepare' | 'renew' | 'apply') {
      const id = ++sequence;
      return new Promise<ExternalAgentResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`External Agent ${action} timed out`));
        }, 45_000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(JSON.stringify({ id, action }) + '\n', (error) => {
          if (!error) return;
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        });
      });
    },
    async close() {
      child.stdin.end();
      const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
