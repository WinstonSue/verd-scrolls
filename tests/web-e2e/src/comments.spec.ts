import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect, type ServiceFixture } from './service-fixture';
import { selectWorkspaceAction, setAppLanguage } from './app-actions';
import { cellBodyPoint } from '../../helpers/port-controls';
import {
  activeCommentsPane,
  activeCommentsPanel,
  commentCanvasTitle,
  commentCanvasShellId,
  commentDocumentTitle,
  commentDocumentShellId,
  commentDocumentBody,
  commentInput,
  commentShapeId,
  commentWorkspaceFixture,
  commentReferenceWorkspaceFixture,
  commentSourceCanvasTitle,
  openCommentsFile,
  postComment,
  moveCommentTextCursor,
  selectCommentText,
  startExternalCommentAgent,
} from './comments-actions';
import type { DocumentFileV1 } from '../../../packages/workspace/core/src/documents/document-files';
import { activeTabTitle } from './tab-actions';

async function seedComments(service: ServiceFixture) {
  const fixture = commentWorkspaceFixture();
  const documentPath = path.join(
    service.workspace,
    `${commentDocumentTitle}.verd-doc.json`,
  );
  const canvasPath = path.join(service.workspace, `${commentCanvasTitle}.verd`);
  await Promise.all([
    writeFile(documentPath, JSON.stringify(fixture.document)),
    writeFile(canvasPath, JSON.stringify(fixture.canvas)),
  ]);
  return { documentPath, canvasPath };
}

async function seedCommentReferences(service: ServiceFixture) {
  const fixture = commentReferenceWorkspaceFixture();
  const documentPath = path.join(
    service.workspace,
    `${commentDocumentTitle}.verd-doc.json`,
  );
  const canvasPath = path.join(service.workspace, `${commentCanvasTitle}.verd`);
  const sourceCanvasPath = path.join(
    service.workspace,
    `${commentSourceCanvasTitle}.verd`,
  );
  await Promise.all([
    writeFile(documentPath, JSON.stringify(fixture.document)),
    writeFile(canvasPath, JSON.stringify(fixture.canvas)),
    writeFile(sourceCanvasPath, JSON.stringify(fixture.sourceCanvas)),
  ]);
  return { documentPath, canvasPath, sourceCanvasPath };
}

test('a text comment selected inside an embedded document is sent from its source page and saved only to that source', async ({
  page,
  localService,
}) => {
  const { documentPath, canvasPath } =
    await seedCommentReferences(localService);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentCanvasTitle);
  const pane = activeCommentsPane(page);
  await pane.getByTestId('canvas-status-fit').press('Enter');
  const shell = pane
    .locator(`[data-cell-id="${commentDocumentShellId}"]`)
    .first();
  await shell
    .getByText('Review this paragraph carefully.', { exact: true })
    .dblclick();
  const embedded = shell.locator(
    '[data-document-editing] .ProseMirror[contenteditable="true"]',
  );
  await expect(embedded).toBeVisible();
  const panel = await selectCommentText(page, 'Review', embedded);
  await expect(activeTabTitle(page)).toHaveText(commentDocumentTitle);
  const thread = await postComment(panel, '修改源文档中的这一处');
  await expect(thread.locator('blockquote')).toHaveText('Review');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(documentPath, 'utf8')).comments?.[0].anchor,
    )
    .toMatchObject({
      kind: 'text',
      quote: 'Review',
      state: 'attached',
      from: { blockId: 'comments-paragraph-0' },
    });
  expect(
    JSON.parse(await readFile(canvasPath, 'utf8')).comments ?? [],
  ).toHaveLength(0);
});

test('reference menus distinguish occurrence-shell comments from source-file comments and preserve their file ownership', async ({
  page,
  localService,
}) => {
  const { documentPath, canvasPath, sourceCanvasPath } =
    await seedCommentReferences(localService);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentCanvasTitle);
  const pane = activeCommentsPane(page);
  await pane.getByTestId('canvas-status-fit').press('Enter');
  const documentShell = pane
    .locator(`[data-cell-id="${commentDocumentShellId}"]`)
    .first();
  const documentPoint = await cellBodyPoint(documentShell);
  await page.mouse.click(documentPoint.x, documentPoint.y, { button: 'right' });
  await expect(
    page.getByRole('menuitem', { name: '评论源文件', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('menuitem', { name: '评论引用外壳', exact: true })
    .click();
  await expect(activeTabTitle(page)).toHaveText(commentCanvasTitle);
  const panel = activeCommentsPanel(page);
  await postComment(panel, '调整这个引用外壳的位置');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(canvasPath, 'utf8')).comments?.[0].anchor,
    )
    .toEqual({ kind: 'cells', cellIds: [commentDocumentShellId] });
  expect(
    JSON.parse(await readFile(documentPath, 'utf8')).comments ?? [],
  ).toHaveLength(0);
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  const canvasShell = pane
    .locator(`[data-cell-id="${commentCanvasShellId}"]`)
    .first();
  const canvasPoint = await cellBodyPoint(canvasShell);
  await page.mouse.click(canvasPoint.x, canvasPoint.y, { button: 'right' });
  await page.getByRole('menuitem', { name: '评论源文件', exact: true }).click();
  await expect(activeTabTitle(page)).toHaveText(commentSourceCanvasTitle);
  await expect(activeCommentsPanel(page)).toBeVisible();
  await postComment(activeCommentsPanel(page), '检查源画布的整体说明');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(sourceCanvasPath, 'utf8')).comments?.[0]
          .anchor,
    )
    .toEqual({ kind: 'file' });
  expect(JSON.parse(await readFile(canvasPath, 'utf8')).comments).toHaveLength(
    1,
  );
});

test('an outdated text-comment draft stays intact until the user explicitly associates the current selection', async ({
  page,
  localService,
}) => {
  const { documentPath } = await seedComments(localService);
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentDocumentTitle);
  const panel = await selectCommentText(page);
  const draft = panel.getByRole('textbox', { name: '新评论', exact: true });
  const body = '保留这段草稿并关联新的选区';
  await draft.fill(body);
  const editor = activeCommentsPane(page).locator('.tiptap');
  await editor.locator('p').first().click();
  await expect(editor).toBeFocused();
  await moveCommentTextCursor(editor, 'start');
  for (let index = 0; index < 'Review'.length; index++)
    await editor.press('Shift+ArrowRight');
  await page.keyboard.insertText('Revised');
  await panel.getByRole('button', { name: '提交评论', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveText(
    '关联内容已变化或无法定位。请选择目标后重新关联。',
  );
  await expect(draft).toHaveValue(body);
  expect(
    JSON.parse(await readFile(documentPath, 'utf8')).comments ?? [],
  ).toHaveLength(0);
  await selectCommentText(page, 'Revised');
  await expect(draft).toHaveValue(body);
  await panel
    .getByRole('button', { name: '关联当前选区', exact: true })
    .click();
  await expect(draft).toHaveValue(body);
  await panel.getByRole('button', { name: '提交评论', exact: true }).click();
  const thread = panel.locator('article').filter({ hasText: body });
  await expect(thread.locator('blockquote')).toHaveText('Revised');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(documentPath, 'utf8')).comments?.[0].anchor,
    )
    .toMatchObject({
      kind: 'text',
      quote: 'Revised',
      originalQuote: 'Revised',
      state: 'attached',
    });
  await expect(draft).toBeEmpty();
});

test('document comments preserve anchors, replies and status through restart and can be deleted', async ({
  page,
  localService,
}) => {
  const { documentPath } = await seedComments(localService);
  const persisted = async (): Promise<DocumentFileV1> =>
    JSON.parse(await readFile(documentPath, 'utf8'));
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentDocumentTitle);
  const pane = activeCommentsPane(page);
  const panel = await selectCommentText(page);
  const filters = panel
    .getByRole('navigation', { name: '评论状态' })
    .getByRole('button');
  await expect(filters).toHaveCount(3);
  expect(
    await filters.evaluateAll(
      (buttons) =>
        new Set(buttons.map((button) => button.getBoundingClientRect().top))
          .size,
    ),
  ).toBe(1);
  const composer = panel.getByRole('textbox', { name: '新评论', exact: true });
  await composer.fill(commentInput);
  await expect(composer).toHaveCSS('outline-style', 'none');
  const submit = panel.getByRole('button', { name: '提交评论', exact: true });
  await expect(submit).toHaveText('提交');
  await expect(submit.locator('svg')).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: '新建评论', exact: true }),
  ).toHaveCount(0);
  await openCommentsFile(page, commentCanvasTitle);
  await openCommentsFile(page, commentDocumentTitle);
  await expect(
    panel.getByRole('textbox', { name: '新评论', exact: true }),
  ).toHaveValue(commentInput);
  await panel.getByRole('button', { name: '提交评论', exact: true }).click();
  const thread = panel.locator('article').filter({ hasText: commentInput });
  await expect(thread.locator('blockquote')).toHaveText('Review');
  await expect(thread.locator('.comments-panel__message p')).toHaveText(
    commentInput,
  );
  await expect(thread.locator('b')).toHaveCount(0);
  const reply = thread.getByRole('textbox', { name: '回复评论', exact: true });
  await expect(reply).toBeHidden();
  await thread.getByRole('button', { name: '回复', exact: true }).click();
  await expect(reply).toBeFocused();
  await reply.fill('补充一条可核对的来源');
  await thread.getByRole('button', { name: '回复', exact: true }).click();
  await expect(thread).toContainText('补充一条可核对的来源');
  await thread.getByRole('button', { name: '归档', exact: true }).click();
  await expect(thread).toContainText('已归档');
  await panel.getByRole('button', { name: '进行中', exact: true }).click();
  await expect(thread).toBeHidden();
  await panel.getByRole('button', { name: '已结束', exact: true }).click();
  await expect(thread).toBeVisible();
  await thread.getByRole('button', { name: '取消归档', exact: true }).click();
  await panel.getByRole('button', { name: '进行中', exact: true }).click();
  await expect(thread).toBeVisible();
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  const editor = pane.locator('.tiptap');
  await editor.focus();
  await moveCommentTextCursor(editor, 'start');
  await page.keyboard.insertText('Updated ');
  await expect(editor.locator('.document-comment-range')).toHaveText('Review');
  await editor.press('ControlOrMeta+z');
  await expect(editor.locator('p').first()).toHaveText(
    'Review this paragraph carefully.',
  );
  await expect(editor.locator('.document-comment-range')).toHaveText('Review');
  await editor.press('ControlOrMeta+Shift+z');
  await expect(editor.locator('p').first()).toHaveText(
    'Updated Review this paragraph carefully.',
  );
  await editor.press('ArrowRight');
  await pane.getByTestId('document-comments-toggle').click();
  await postComment(panel, '检查整份文档的结构');
  await expect
    .poll(async () =>
      (await persisted()).comments?.map(({ anchor, status, messages }) => ({
        kind: anchor.kind,
        status,
        count: messages.length,
      })),
    )
    .toEqual([
      { kind: 'text', status: 'open', count: 2 },
      { kind: 'file', status: 'open', count: 1 },
    ]);
  expect(
    (await persisted()).text.content.content?.map((block) =>
      block.content?.map((node) => node.text ?? '').join(''),
    ),
  ).toEqual([
    'Updated Review this paragraph carefully.',
    'A second paragraph stays separate.',
  ]);
  await localService.restart();
  await page.reload();
  await openCommentsFile(page, commentDocumentTitle);
  await pane.getByTestId('document-comments-toggle').click();
  await expect(panel).toContainText(commentInput);
  await expect(panel).toContainText('补充一条可核对的来源');
  await expect(panel).toContainText('检查整份文档的结构');
  await expect(editor.locator('.document-comment-range')).toHaveText('Review');

  const confirmation = page.getByRole('dialog', { name: '删除这条评论？' });
  await thread.getByRole('button', { name: '更多操作', exact: true }).click();
  await thread.getByRole('button', { name: '删除评论', exact: true }).click();
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(thread).toContainText('补充一条可核对的来源');
  await thread.getByRole('button', { name: '更多操作', exact: true }).click();
  await thread.getByRole('button', { name: '删除评论', exact: true }).click();
  await confirmation
    .getByRole('button', { name: '确认删除', exact: true })
    .click();
  await expect(thread).toHaveCount(0);
  await expect(editor.locator('.document-comment-range')).toHaveCount(0);
  await expect
    .poll(async () =>
      (await persisted()).comments?.map(({ messages }) => messages[0].body),
    )
    .toEqual(['检查整份文档的结构']);
  await page.reload();
  await openCommentsFile(page, commentDocumentTitle);
  await pane.getByTestId('document-comments-toggle').click();
  await expect(panel).toContainText('检查整份文档的结构');
  await expect(panel).not.toContainText('补充一条可核对的来源');
  await expect(thread).toHaveCount(0);
});

test('canvas element comments show markers and retain their discussion after the element is deleted', async ({
  page,
  localService,
}) => {
  const { canvasPath } = await seedComments(localService);
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentCanvasTitle);
  const pane = activeCommentsPane(page);
  await pane.getByTestId('canvas-status-fit').press('Enter');
  const node = pane.locator(`[data-cell-id="${commentShapeId}"]`).first();
  const point = await cellBodyPoint(node);
  await page.mouse.click(point.x, point.y);
  await pane.getByTestId('canvas-comments-toggle').click();
  const panel = activeCommentsPanel(page);
  await postComment(panel, '让这个节点的职责更明确');
  await expect(
    pane.getByTestId('canvas-comment-markers').getByRole('button'),
  ).toHaveText('1');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(canvasPath, 'utf8')).comments?.[0].anchor,
    )
    .toEqual({ kind: 'cells', cellIds: [commentShapeId] });
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  const again = await cellBodyPoint(node);
  await page.mouse.click(again.x, again.y);
  await page.keyboard.press('Delete');
  await expect(node).toHaveCount(0);
  await expect(
    pane.getByTestId('canvas-comment-markers').getByRole('button'),
  ).toHaveCount(0);
  await pane.getByTestId('canvas-comments-toggle').click();
  await expect(panel).toContainText('让这个节点的职责更明确');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(canvasPath, 'utf8')).comments?.[0].messages[0]
          .body,
    )
    .toBe('让这个节点的职责更明确');
  await postComment(panel, '检查整张图的说明');
  await expect
    .poll(
      async () =>
        JSON.parse(await readFile(canvasPath, 'utf8')).comments?.[1].anchor
          .kind,
    )
    .toBe('file');
  await page.reload();
  await openCommentsFile(page, commentCanvasTitle);
  await pane.getByTestId('canvas-comments-toggle').click();
  await expect(panel).toContainText('让这个节点的职责更明确');
  await expect(panel).toContainText('检查整张图的说明');
});

test('an external Agent flushes and locks two real windows, preserves comment drafts and loses write authority after UI takeover', async ({
  page,
  context,
  localService,
}, info) => {
  test.setTimeout(120_000);
  const { documentPath } = await seedComments(localService);
  const persisted = async (): Promise<DocumentFileV1> =>
    JSON.parse(await readFile(documentPath, 'utf8'));
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentDocumentTitle);
  const firstPanel = await selectCommentText(page);
  await postComment(firstPanel, '给外部 Agent 的评论');
  const second = await context.newPage();
  let external:
    Awaited<ReturnType<typeof startExternalCommentAgent>> | undefined;
  try {
    await second.goto(page.url());
    await openCommentsFile(second, commentDocumentTitle);
    await activeCommentsPane(second)
      .getByTestId('document-comments-toggle')
      .click();
    const secondPanel = activeCommentsPanel(second);
    await expect(secondPanel).toContainText('给外部 Agent 的评论');
    const firstDraft = firstPanel.getByRole('textbox', {
      name: '新评论',
      exact: true,
    });
    const secondDraft = secondPanel.getByRole('textbox', {
      name: '新评论',
      exact: true,
    });
    await firstDraft.fill('窗口一尚未发送的评论');
    await secondDraft.fill('窗口二尚未发送的评论');
    external = await startExternalCommentAgent(localService.workspace);
    const editor = activeCommentsPane(page).locator('.tiptap').first();
    await editor.focus();
    await moveCommentTextCursor(editor, 'end');
    const pendingInput = ' Input flushed before external acquisition.';
    await page.keyboard.insertText(pendingInput);
    const acquired = await external.request('acquire');
    expect(acquired.ok).toBe(true);
    expect(acquired.result).toMatchObject({
      phase: 'active',
      ownerId: 'external-comments-e2e',
    });
    expect(
      (await persisted()).text.content.content
        ?.at(-1)
        ?.content?.map((node) => node.text ?? '')
        .join(''),
    ).toBe('A second paragraph stays separate.' + pendingInput);
    expect((await persisted()).comments).toHaveLength(1);
    for (const [window, draft, value] of [
      [page, firstDraft, '窗口一尚未发送的评论'],
      [second, secondDraft, '窗口二尚未发送的评论'],
    ] as const) {
      const pane = activeCommentsPane(window);
      await expect(window.getByTestId('workspace-edit-lock')).toBeVisible();
      await expect(pane.locator('.tiptap').first()).toHaveAttribute(
        'contenteditable',
        'false',
      );
      await expect(pane.locator('.tiptap').first()).toContainText(
        pendingInput.trim(),
      );
      await expect(draft).toBeDisabled();
      await expect(draft).toHaveValue(value);
      await pane.getByRole('button', { name: '查找', exact: true }).click();
      await pane.getByPlaceholder('查找…', { exact: true }).click();
      await pane.getByPlaceholder('查找…', { exact: true }).fill('Review');
      await expect(pane.locator('.doc-findbar__count')).toHaveText('1/1');
      await expect(pane.locator('.document-search-match')).toHaveText('Review');
    }
    const prepared = await external.request('prepare');
    expect(prepared.ok).toBe(true);
    expect(prepared.result).toMatchObject({ valid: true });
    await info.attach('external-agent-two-window-lock.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    await info.attach('external-agent-second-window-lock.png', {
      body: await second.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    page.once('dialog', (dialog) => void dialog.accept());
    await page
      .getByTestId('workspace-edit-lock')
      .getByRole('button', { name: '收回编辑权', exact: true })
      .click();
    for (const [window, draft, value] of [
      [page, firstDraft, '窗口一尚未发送的评论'],
      [second, secondDraft, '窗口二尚未发送的评论'],
    ] as const) {
      await expect(window.getByTestId('workspace-edit-lock')).toHaveCount(0);
      await expect(
        activeCommentsPane(window).locator('.tiptap').first(),
      ).toHaveAttribute('contenteditable', 'true');
      await expect(draft).toBeEnabled();
      await expect(draft).toHaveValue(value);
    }
    const renew = await external.request('renew');
    expect(renew.ok).toBe(false);
    expect(renew.error).toContain('EDIT_LEASE_STALE');
    const apply = await external.request('apply');
    expect(apply.ok).toBe(false);
    expect(apply.error).toContain('EDIT_LEASE_STALE');
    expect(
      (await persisted()).text.content.content
        ?.at(-1)
        ?.content?.map((node) => node.text ?? '')
        .join(''),
    ).toBe('A second paragraph stays separate.' + pendingInput);
    expect((await persisted()).comments).toHaveLength(1);
    await info.attach('external-agent-ui-takeover.png', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  } finally {
    await external?.close();
    await second.close();
  }
});

test.describe('comment Agent tasks', () => {
  test.use({ useFakeCodex: true });

  test('holds the edit lock through review, preserves a draft and atomically applies content with an Agent reply', async ({
    page,
    localService,
  }) => {
    const { documentPath } = await seedComments(localService);
    const persisted = async (): Promise<DocumentFileV1> =>
      JSON.parse(await readFile(documentPath, 'utf8'));
    await page.goto('/');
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
    const thread = await postComment(panel, '按注释补充清晰的说明');
    await thread.getByRole('button', { name: '更多操作', exact: true }).click();
    await thread.getByRole('button', { name: '转为待办', exact: true }).click();
    await thread.getByRole('button', { name: '标为完成', exact: true }).click();
    await expect(thread).toContainText('已完成');

    const draft = panel.getByRole('textbox', { name: '新评论', exact: true });
    await draft.fill('尚未提交的后续评论');
    await thread
      .getByRole('button', { name: '交给 Agent 修改', exact: true })
      .click();
    const dialog = page.getByTestId('workspace-comment-task');
    const apply = dialog.getByRole('button', { name: '应用改动', exact: true });
    await expect(apply).toBeEnabled();
    await expect(page.getByTestId('workspace-edit-lock')).toBeVisible();
    await expect(
      activeCommentsPane(page).locator('.tiptap').first(),
    ).toHaveAttribute('contenteditable', 'false');
    await expect(draft).toBeDisabled();
    await expect(draft).toHaveValue('尚未提交的后续评论');
    await expect(dialog).toContainText(
      'Updated the content according to this comment.',
    );
    expect((await persisted()).text.plainText).toBe(commentDocumentBody);
    expect((await persisted()).comments?.[0].messages).toHaveLength(1);
    await apply.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('workspace-edit-lock')).toHaveCount(0);
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveValue('尚未提交的后续评论');
    await expect(thread).toContainText(
      'Updated the content according to this comment.',
    );
    await expect(thread).toContainText('Agent');
    expect((await persisted()).comments?.[0]).toMatchObject({
      kind: 'todo',
      status: 'resolved',
    });
    await expect(
      thread.getByRole('button', { name: '标为待完成', exact: true }),
    ).toBeEnabled();
    await expect(
      activeCommentsPane(page).locator('.tiptap').first(),
    ).toHaveText('Reviewed comment change');
    await expect
      .poll(async () => {
        const file = await persisted();
        return {
          text: file.text.plainText,
          kind: file.comments?.[0].kind,
          status: file.comments?.[0].status,
          roles: file.comments?.[0].messages.map(({ role }) => role),
        };
      })
      .toEqual({
        text: 'Reviewed comment change',
        kind: 'todo',
        status: 'resolved',
        roles: ['user', 'agent'],
      });
    const editor = activeCommentsPane(page).locator('.tiptap').first();
    await editor.focus();
    await editor.press('ControlOrMeta+z');
    await expect(editor.locator('p')).toHaveText(
      commentDocumentBody.split('\n'),
    );
    await expect(thread.locator('.comments-panel__message')).toHaveCount(1);
    await expect(thread).not.toContainText(
      'Updated the content according to this comment.',
    );
    await expect(draft).toHaveValue('尚未提交的后续评论');
    await expect
      .poll(async () => {
        const file = await persisted();
        return {
          text: file.text.plainText,
          kind: file.comments?.[0].kind,
          status: file.comments?.[0].status,
          roles: file.comments?.[0].messages.map(({ role }) => role),
        };
      })
      .toEqual({
        text: commentDocumentBody,
        kind: 'todo',
        status: 'resolved',
        roles: ['user'],
      });
    await editor.press('ControlOrMeta+Shift+z');
    await expect(editor).toHaveText('Reviewed comment change');
    await expect(thread.locator('.comments-panel__message')).toHaveCount(2);
    await expect(thread).toContainText(
      'Updated the content according to this comment.',
    );
    await expect(draft).toHaveValue('尚未提交的后续评论');
    await expect
      .poll(async () => {
        const file = await persisted();
        return {
          text: file.text.plainText,
          kind: file.comments?.[0].kind,
          status: file.comments?.[0].status,
          roles: file.comments?.[0].messages.map(({ role }) => role),
        };
      })
      .toEqual({
        text: 'Reviewed comment change',
        kind: 'todo',
        status: 'resolved',
        roles: ['user', 'agent'],
      });
  });
});

test('each new comment uses the current selection and can be opened from the workspace overview', async ({
  page,
  localService,
}) => {
  const { documentPath } = await seedComments(localService);
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentDocumentTitle);
  const pane = activeCommentsPane(page);
  const editor = pane.locator('.tiptap');
  const panel = await selectCommentText(page);
  const first = await postComment(panel, '讨论第一段的措辞');
  // Select B while the sidebar stays open, then start from its fixed composer.
  await editor
    .locator('p')
    .nth(1)
    .dblclick({ position: { x: 5, y: 10 } });
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString()))
    .toBe('A');
  const second = await postComment(panel, '讨论第二段的开头');
  await expect(second.locator('blockquote')).toHaveText('A');
  await expect(second).toHaveAttribute('aria-current', 'true');
  await editor
    .locator('.document-comment-range')
    .filter({ hasText: 'Review' })
    .click();
  await expect(first).toHaveAttribute('aria-current', 'true');
  await second.getByRole('button', { name: '定位内容', exact: true }).click();
  await expect(editor.locator('.document-comment-range.is-active')).toHaveText(
    'A',
  );

  await second.getByRole('button', { name: '更多操作', exact: true }).click();
  await second.getByRole('button', { name: '转为待办', exact: true }).click();
  await second.getByRole('button', { name: '标为完成', exact: true }).click();
  await expect(second).toContainText('已完成');
  await panel.getByRole('button', { name: '已结束', exact: true }).click();
  await editor.locator('p').nth(1).click();
  await postComment(panel, '整页结构讨论', '整份文件');
  await expect
    .poll(async () => {
      const file: DocumentFileV1 = JSON.parse(
        await readFile(documentPath, 'utf8'),
      );
      return file.comments?.map(({ anchor, kind, status }) => ({
        anchor: anchor.kind === 'text' ? anchor.from.blockId : anchor.kind,
        kind: kind ?? 'comment',
        status,
      }));
    })
    .toEqual([
      { anchor: 'comments-paragraph-0', kind: 'comment', status: 'open' },
      { anchor: 'comments-paragraph-1', kind: 'todo', status: 'resolved' },
      { anchor: 'file', kind: 'comment', status: 'open' },
    ]);

  await openCommentsFile(page, commentCanvasTitle);
  await activeCommentsPane(page).getByTestId('canvas-comments-toggle').click();
  await postComment(activeCommentsPanel(page), '画布的整页讨论');
  await page.getByRole('button', { name: '工作区', exact: true }).click();
  await page
    .getByRole('navigation', { name: '工作区视图' })
    .getByRole('button', { name: '评论', exact: true })
    .click();
  const overview = page.getByTestId('workspace-comments-page');
  await expect(overview.getByRole('article')).toHaveCount(4);
  await overview
    .getByRole('combobox', { name: '类型', exact: true })
    .selectOption('todo');
  await expect(overview.getByRole('article')).toHaveCount(1);
  await expect(overview.getByRole('article')).toContainText('讨论第二段的开头');
  await overview.getByRole('searchbox', { name: '搜索评论' }).fill('第二段');
  await overview.getByRole('button', { name: '打开评论', exact: true }).click();
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(editor.locator('.document-comment-range.is-active')).toHaveText(
    'A',
  );
  await moveCommentTextCursor(editor, 'end');
  await first.getByRole('button', { name: '更多操作', exact: true }).click();
  await first
    .getByRole('button', { name: '重新关联目标', exact: true })
    .click();
  await expect(first).toContainText('整份文件');
  await expect(first).toContainText('Review');
  await expect
    .poll(async () => {
      const file: DocumentFileV1 = JSON.parse(
        await readFile(documentPath, 'utf8'),
      );
      return file.comments?.[0];
    })
    .toMatchObject({ anchor: { kind: 'file' }, originalQuote: 'Review' });
  await editor
    .locator('p')
    .nth(1)
    .dblclick({ position: { x: 5, y: 10 } });
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString()))
    .toBe('A');
  await postComment(panel, '同一文字的另一条评论', 'A');
  await editor
    .locator('.document-comment-range')
    .filter({ hasText: /^A$/ })
    .last()
    .click();
  await expect(panel.getByRole('article')).toHaveCount(2);
  await expect(second).toBeVisible();
  await expect(first).toBeHidden();
});

test('a canvas marker groups only the discussions on its element and lets a surviving target be located', async ({
  page,
  localService,
}) => {
  const { canvasPath } = await seedComments(localService);
  const { canvas } = commentWorkspaceFixture();
  const makeThread = (
    id: string,
    anchor: NonNullable<typeof canvas.comments>[number]['anchor'],
    body: string,
  ) => ({
    id,
    anchor,
    status: 'open' as const,
    messages: [
      {
        id: `message-${id}`,
        role: 'user' as const,
        body,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
  canvas.comments = [
    makeThread(
      'first',
      { kind: 'cells', cellIds: [commentShapeId, 'removed-shape'] },
      '组合中有一个元素还在',
    ),
    makeThread(
      'second',
      { kind: 'cells', cellIds: [commentShapeId] },
      '只讨论这个元素',
    ),
    ...Array.from({ length: 24 }, (_, i) =>
      makeThread(`file-${i}`, { kind: 'file' }, `文件讨论 ${i + 1}`),
    ),
  ];
  await writeFile(canvasPath, JSON.stringify(canvas));
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  await openCommentsFile(page, commentCanvasTitle);
  const pane = activeCommentsPane(page);
  const panel = activeCommentsPanel(page);
  const marker = pane.getByTestId('canvas-comment-markers').getByRole('button');
  await expect(marker).toHaveText('2');
  await marker.click();
  await expect(panel.getByRole('article')).toHaveCount(2);
  const partial = panel
    .getByRole('article')
    .filter({ hasText: '组合中有一个元素还在' });
  await expect(partial).toContainText('部分元素无法定位');
  await partial.getByRole('button', { name: '定位内容', exact: true }).click();
  await expect(partial).toHaveAttribute('aria-current', 'true');
  await expect(
    pane.locator(`[data-reveal-highlight="${commentShapeId}"]`),
  ).toBeVisible();
  await panel.getByRole('button', { name: '全部', exact: true }).click();
  await expect(panel.getByRole('article')).toHaveCount(26);
  await panel.getByRole('article').last().scrollIntoViewIfNeeded();
  await expect(
    panel.getByRole('textbox', { name: '新评论', exact: true }),
  ).toBeInViewport();
  await postComment(panel, '长列表后的整份画布评论');
  await expect(panel.getByRole('article').last()).toHaveAttribute(
    'aria-current',
    'true',
  );
});
