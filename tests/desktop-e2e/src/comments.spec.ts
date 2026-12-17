import { test, expect, type ElectronApplication } from '@playwright/test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { electron, writeDesktopLauncher } from './desktop-launcher';
import {
  selectWorkspaceAction,
  setAppLanguage,
} from '../../web-e2e/src/app-actions';
import { prepareFakeCodex } from '../../fixtures/codex-test-cli';
import type { DocumentFileV1 } from '../../../packages/workspace/core/src/documents/document-files';
import { cellBodyPoint } from '../../helpers/port-controls';
import {
  activeCommentsPane,
  activeCommentsPanel,
  commentCanvasTitle,
  commentDocumentTitle,
  commentInput,
  commentShapeId,
  commentWorkspaceFixture,
  openCommentsFile,
  postComment,
  selectCommentText,
} from '../../web-e2e/src/comments-actions';

test('Desktop persists comments across restart and deletes them from the workspace overview', async () => {
  test.setTimeout(120_000);
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-comments-'));
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'user-data');
    const workspace = path.join(directory, 'workspace');
    await Promise.all([mkdir(userData), mkdir(workspace)]);
    const fixture = commentWorkspaceFixture();
    const documentPath = path.join(
      workspace,
      `${commentDocumentTitle}.verd-doc.json`,
    );
    const canvasPath = path.join(workspace, `${commentCanvasTitle}.verd`);
    await Promise.all([
      writeFile(documentPath, JSON.stringify(fixture.document)),
      writeFile(canvasPath, JSON.stringify(fixture.canvas)),
    ]);
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData);
    const env = { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace };
    desktop = await electron.launch({ args: [launcher], env });
    let page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible({
      timeout: 45_000,
    });
    await setAppLanguage(page, 'zh');
    await openCommentsFile(page, commentDocumentTitle);
    const panel = await selectCommentText(page);
    const thread = await postComment(panel, commentInput);
    await thread.getByRole('button', { name: '回复', exact: true }).click();
    await thread
      .getByRole('textbox', { name: '回复评论', exact: true })
      .fill('Desktop 已确认需要补充');
    await thread.getByRole('button', { name: '回复', exact: true }).click();
    await expect(thread).toContainText('Desktop 已确认需要补充');
    await expect
      .poll(
        async () =>
          JSON.parse(await readFile(documentPath, 'utf8')).comments?.[0]
            .messages.length,
      )
      .toBe(2);
    const documentSaved = JSON.parse(await readFile(documentPath, 'utf8'));
    expect(documentSaved.comments[0].anchor).toMatchObject({
      kind: 'text',
      quote: 'Review',
      state: 'attached',
    });
    expect(documentSaved.text.plainText).toBe(fixture.document.text.plainText);
    await openCommentsFile(page, commentCanvasTitle);
    const pane = activeCommentsPane(page);
    await pane.getByTestId('canvas-status-fit').press('Enter');
    const node = pane.locator(`[data-cell-id="${commentShapeId}"]`).first();
    const point = await cellBodyPoint(node);
    await page.mouse.click(point.x, point.y);
    await pane.getByTestId('canvas-comments-toggle').click();
    await postComment(activeCommentsPanel(page), 'Desktop 元素评论');
    await expect(
      pane.getByTestId('canvas-comment-markers').getByRole('button'),
    ).toHaveText('1');
    await expect
      .poll(
        async () =>
          JSON.parse(await readFile(canvasPath, 'utf8')).comments?.[0].anchor,
      )
      .toEqual({ kind: 'cells', cellIds: [commentShapeId] });
    const canvasSaved = JSON.parse(await readFile(canvasPath, 'utf8'));
    expect(canvasSaved.cells).toEqual(fixture.canvas.cells);
    await desktop.close();
    desktop = undefined;
    desktop = await electron.launch({ args: [launcher], env });
    page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole('button', { name: '工作区', exact: true }).click();
    await page
      .getByRole('navigation', { name: '工作区视图' })
      .getByRole('button', { name: '评论', exact: true })
      .click();
    const overview = page.getByTestId('workspace-comments-page');
    await expect(overview.getByRole('article')).toHaveCount(2);
    await overview
      .getByRole('article')
      .filter({ hasText: 'Desktop 已确认需要补充' })
      .getByRole('button', { name: '打开评论', exact: true })
      .click();
    const reopened = activeCommentsPanel(page);
    await expect(reopened).toContainText(commentInput);
    await expect(reopened).toContainText('Desktop 已确认需要补充');
    await expect(
      activeCommentsPane(page).locator('.document-comment-range'),
    ).toHaveText('Review');
    await openCommentsFile(page, commentCanvasTitle);
    await activeCommentsPane(page)
      .getByTestId('canvas-comments-toggle')
      .click();
    await expect(activeCommentsPanel(page)).toContainText('Desktop 元素评论');
    await expect(
      activeCommentsPane(page)
        .getByTestId('canvas-comment-markers')
        .getByRole('button'),
    ).toHaveText('1');

    await page.getByRole('button', { name: '工作区', exact: true }).click();
    await page
      .getByRole('navigation', { name: '工作区视图' })
      .getByRole('button', { name: '评论', exact: true })
      .click();
    const canvasThread = overview
      .getByRole('article')
      .filter({ hasText: 'Desktop 元素评论' });
    await canvasThread
      .getByRole('button', { name: '更多操作', exact: true })
      .click();
    await canvasThread
      .getByRole('button', { name: '删除评论', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: '删除这条评论？' })
      .getByRole('button', { name: '确认删除', exact: true })
      .click();
    await expect(canvasThread).toHaveCount(0);
    await expect(overview.getByRole('article')).toHaveText(
      /Desktop 已确认需要补充/,
    );
    await expect
      .poll(
        async () =>
          JSON.parse(await readFile(canvasPath, 'utf8')).comments ?? [],
      )
      .toHaveLength(0);
    expect(JSON.parse(await readFile(canvasPath, 'utf8')).cells).toEqual(
      fixture.canvas.cells,
    );
    await openCommentsFile(page, commentCanvasTitle);
    await expect(
      activeCommentsPane(page)
        .getByTestId('canvas-comment-markers')
        .getByRole('button'),
    ).toHaveCount(0);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('Desktop holds comment proposals under IPC leases, revokes an old review on takeover and persists a newly approved reply', async () => {
  test.setTimeout(180_000);
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-desktop-comment-agent-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'user-data');
    const workspace = path.join(directory, 'workspace');
    await Promise.all([mkdir(userData), mkdir(workspace)]);
    const fixture = commentWorkspaceFixture();
    const documentPath = path.join(
      workspace,
      `${commentDocumentTitle}.verd-doc.json`,
    );
    await Promise.all([
      writeFile(documentPath, JSON.stringify(fixture.document)),
      writeFile(
        path.join(workspace, `${commentCanvasTitle}.verd`),
        JSON.stringify(fixture.canvas),
      ),
    ]);
    const persisted = async (): Promise<DocumentFileV1> =>
      JSON.parse(await readFile(documentPath, 'utf8'));
    const runtime = await import(
      pathToFileURL(
        path.resolve(__dirname, '../../../packages/agent/runtime/dist/node.js'),
      ).href
    );
    const leaseState = async () =>
      (await runtime.editWorkspaceLease(workspace, { type: 'status' }))
        .state as import('../../../packages/workspace/core/src/host/edit-lease').WorkspaceEditLeaseSnapshot;
    const codex = await prepareFakeCodex(directory);
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData, codex.preload);
    const env = {
      ...process.env,
      VERDBOARD_WORKSPACE_PATH: workspace,
      VERDBOARD_QUICK_EDIT_PATH: undefined,
      VERDBOARD_CODEX_PATH: codex.executable,
      VERD_AGENT_RESOURCES:
        process.env['VERD_AGENT_RESOURCE_TEST_PATH'] ??
        process.env['VERD_AGENT_RESOURCES'],
    };
    desktop = await electron.launch({ args: [launcher], env });
    let page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible({
      timeout: 45_000,
    });
    await setAppLanguage(page, 'zh');
    await openCommentsFile(page, commentDocumentTitle);
    await selectWorkspaceAction(page, '工作区设置');
    await page.getByTestId('settings-nav-workspace.data').click();
    await page
      .getByRole('button', { name: '启用或修复编写工具', exact: true })
      .click();
    await expect(page.getByTestId('workspace-agent-status')).toContainText(
      '已就绪',
    );
    await page.getByRole('button', { name: '返回工作区', exact: true }).click();
    await openCommentsFile(page, commentDocumentTitle);
    const panel = await selectCommentText(page);
    const body = 'Desktop 按注释补充清晰的说明';
    const thread = await postComment(panel, body);
    const draft = panel.getByRole('textbox', { name: '新评论', exact: true });
    const replyDraft = thread.getByRole('textbox', {
      name: '回复评论',
      exact: true,
    });
    const unsentComment = 'Desktop 尚未发送的后续评论';
    const unsentReply = 'Desktop 尚未发送的回复草稿';
    await draft.fill(unsentComment);
    await thread.getByRole('button', { name: '回复', exact: true }).click();
    await replyDraft.fill(unsentReply);
    const editor = activeCommentsPane(page).locator('.tiptap').first();
    const pendingInput = ' Desktop draft saved before Agent review.';
    const draftParagraphs = [
      'Review this paragraph carefully.',
      'A second paragraph stays separate.' + pendingInput,
    ];
    const canonicalDraftText = draftParagraphs.join('\n\n');
    const expectPersistedDraft = async () => {
      const file = await persisted();
      expect(
        file.text.content.content?.map((block) => ({
          type: block.type,
          text: block.content?.map((node) => node.text ?? '').join(''),
        })),
      ).toEqual(draftParagraphs.map((text) => ({ type: 'paragraph', text })));
      expect(file.text.plainText).toBe(canonicalDraftText);
    };
    await editor.focus();
    await editor.press('ControlOrMeta+a');
    await editor.press('ArrowRight');
    await page.keyboard.insertText(pendingInput);
    await thread
      .getByRole('button', { name: '交给 Agent 修改', exact: true })
      .click();
    const firstReview = page.getByTestId('workspace-comment-task');
    await expect(
      firstReview.getByRole('button', { name: '应用改动', exact: true }),
    ).toBeEnabled({ timeout: 45_000 });
    await expect(firstReview).toContainText(
      'Updated the content according to this comment.',
    );
    await expect(page.getByTestId('workspace-edit-lock')).toBeVisible();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(draft).toBeDisabled();
    await expect(replyDraft).toBeDisabled();
    await expect(
      thread.getByRole('button', { name: '更多操作', exact: true }),
    ).toBeDisabled();
    await expect(
      thread.getByRole('button', { name: '删除评论', exact: true }),
    ).toBeHidden();
    await expect(draft).toHaveValue(unsentComment);
    await expect(replyDraft).toHaveValue(unsentReply);
    const firstLease = await leaseState();
    expect(firstLease.phase).toBe('active');
    expect(firstLease.leaseId).toEqual(expect.any(String));
    await expectPersistedDraft();
    expect((await persisted()).comments?.[0].messages).toHaveLength(1);
    const confirmedTakeover = page
      .waitForEvent('dialog')
      .then(async (dialog) => {
        expect(dialog.message()).toContain('收回编辑权');
        await dialog.accept();
      });
    await firstReview
      .getByRole('button', { name: '收回编辑权', exact: true })
      .click();
    await confirmedTakeover;
    await expect(firstReview).toHaveCount(0);
    await expect(page.getByTestId('workspace-edit-lock')).toHaveCount(0);
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(draft).toBeEnabled();
    await expect(replyDraft).toBeEnabled();
    await expect(draft).toHaveValue(unsentComment);
    await expect(replyDraft).toHaveValue(unsentReply);
    await expectPersistedDraft();
    expect((await persisted()).comments?.[0]).toMatchObject({
      status: 'open',
      messages: [{ role: 'user', body }],
    });
    expect((await persisted()).comments?.[0].messages).toHaveLength(1);
    await expect.poll(async () => (await leaseState()).phase).toBe('idle');

    await thread
      .getByRole('button', { name: '交给 Agent 修改', exact: true })
      .click();
    const nextReview = page.getByTestId('workspace-comment-task');
    await expect(
      nextReview.getByRole('button', { name: '应用改动', exact: true }),
    ).toBeEnabled({ timeout: 45_000 });
    await expect(page.getByTestId('workspace-edit-lock')).toBeVisible();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect(draft).toBeDisabled();
    await expect(draft).toHaveValue(unsentComment);
    const nextLease = await leaseState();
    expect(nextLease.phase).toBe('active');
    expect(nextLease.leaseId).not.toBe(firstLease.leaseId);
    await expect(nextReview).toContainText(
      'Updated the content according to this comment.',
    );
    await nextReview
      .getByRole('button', { name: '应用改动', exact: true })
      .click();
    await expect(nextReview).toHaveCount(0);
    await expect(page.getByTestId('workspace-edit-lock')).toHaveCount(0);
    await expect(editor).toHaveText('Reviewed comment change');
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveValue(unsentComment);
    await expect(replyDraft).toHaveValue(unsentReply);
    await expect(thread).toContainText(
      'Updated the content according to this comment.',
    );
    await expect(
      thread.getByRole('button', { name: '归档', exact: true }),
    ).toBeEnabled();
    await expect
      .poll(async () => {
        const file = await persisted();
        return {
          text: file.text.plainText,
          status: file.comments?.[0].status,
          roles: file.comments?.[0].messages.map(({ role }) => role),
        };
      })
      .toEqual({
        text: 'Reviewed comment change',
        status: 'open',
        roles: ['user', 'agent'],
      });
    await desktop.close();
    desktop = undefined;
    desktop = await electron.launch({ args: [launcher], env });
    page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible({
      timeout: 45_000,
    });
    await openCommentsFile(page, commentDocumentTitle);
    await activeCommentsPane(page)
      .getByTestId('document-comments-toggle')
      .click();
    const reopened = activeCommentsPanel(page)
      .locator('article')
      .filter({ hasText: body });
    await expect(reopened).toContainText(
      'Updated the content according to this comment.',
    );
    await expect(reopened).toContainText('Agent');
    await expect(
      reopened.getByRole('button', { name: '归档', exact: true }),
    ).toBeEnabled();
    await expect(
      activeCommentsPane(page).locator('.tiptap').first(),
    ).toHaveText('Reviewed comment change');
    await expect(page.getByTestId('workspace-edit-lock')).toHaveCount(0);
    expect((await persisted()).comments?.[0].messages).toHaveLength(2);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
