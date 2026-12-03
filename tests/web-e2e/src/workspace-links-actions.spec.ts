import { createLocalWorkspace } from './service-actions';
import { serviceFixture } from './service-fixture';
import { cellBodyPoint } from '../../helpers/port-controls';
import { expect, test, type Page } from './service-fixture';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  Cell,
  FrameCell,
} from '../../../packages/engine/core/src/cell/types';
import {
  createFolder,
  directoryRow,
  folderAction,
} from './workspace-file-actions';
import { persistedWorkspace } from './workspace-nav';
import { activeTabTitle } from './tab-actions';

test.use({ actionTimeout: 10_000 });

type SceneFile = {
  format: 'verd-frame';
  version: 2;
  frame: FrameCell;
  cells: Record<string, Cell>;
};
const fixtures = path.resolve(__dirname, '../../fixtures/ai-canvas');
const pane = (page: Page) => page.locator('.workspace-pane.is-active');
const canvas = (page: Page) =>
  pane(page).locator('svg[aria-label="Frame canvas"][data-surface="root"]');
const cell = (page: Page, id: string) =>
  canvas(page).locator(`[data-cell-id="${id}"]`);
async function expectLinkedCellSelected(page: Page, id: string) {
  const target = cell(page, id);
  await expect(target).toBeInViewport();
  const selectionColor = await target.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--board-selection').trim(),
  );
  expect(selectionColor).not.toBe('');
  await expect(
    target.locator('[data-interaction-stroke="selected"]'),
  ).toHaveAttribute('stroke', selectionColor);
}
const fileRow = (page: Page, name: string) =>
  page.locator('.file-tree-name').filter({ hasText: name });
const importInput = (page: Page) =>
  page.locator(
    'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
  );
const fixture = (name: string): SceneFile =>
  JSON.parse(readFileSync(path.join(fixtures, name), 'utf8'));
function collapsedMindFixture(): SceneFile {
  const scene = fixture('mind-map.verd.json');
  for (const id of ['mind-root', 'topic-features']) {
    const ancestor = scene.cells[id];
    if (ancestor.cellType === 'node')
      ancestor.data = { ...Object(ancestor.data), collapsed: true };
  }
  return scene;
}
const paragraph = (value: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text: value }],
});
const documentWithLink = (id: string, title: string, href: string) => ({
  format: 'verd-document',
  version: 1,
  id,
  title,
  text: {
    schemaVersion: 1,
    id,
    kind: 'block',
    align: 'left',
    plainText: [
      ...Array.from({ length: 35 }, (_, index) => `Before link ${index}`),
      'Open linked element',
      ...Array.from({ length: 25 }, (_, index) => `After link ${index}`),
    ].join('\n'),
    content: {
      type: 'doc',
      content: [
        ...Array.from({ length: 35 }, (_, index) =>
          paragraph(`Before link ${index}`),
        ),
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Open linked element',
              marks: [{ type: 'link', attrs: { href } }],
            },
          ],
        },
        ...Array.from({ length: 25 }, (_, index) =>
          paragraph(`After link ${index}`),
        ),
      ],
    },
  },
});
async function importJson(page: Page, name: string, value: unknown) {
  await importInput(page).setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(value)),
  });
}
async function paletteAction(page: Page, id: string, query: string) {
  // Focus the canvas without replacing its selection before capture.
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+p');
  const dialog = page.getByRole('dialog', { name: '命令面板', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox').fill(query);
  const action = dialog.locator(`[data-action-id="${id}"]`);
  await expect(action).toHaveAttribute('aria-disabled', 'false');
  await action.click();
  await expect(dialog).toHaveCount(0);
}
async function openDocumentLink(page: Page, title: string) {
  await fileRow(page, title).click();
  await expect(activeTabTitle(page)).toHaveText(title);
  const link = pane(page).getByRole('link', { name: 'Open linked element' });
  await link.scrollIntoViewIfNeeded();
  await link.click({ modifiers: ['ControlOrMeta'] });
}
async function exportScene(
  page: Page,
  title: string,
): Promise<{
  format: 'verd-canvas-bundle';
  files: SceneFile[];
}> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: `「${title}」的操作` }).click();
  await page
    .getByRole('menuitem', { name: '导出(含依赖)', exact: true })
    .click();
  const downloaded = await downloading;
  return JSON.parse(readFileSync((await downloaded.path())!, 'utf8'));
}

test('a copied folder link reveals the folder after rename and reload', async ({
  page,
  context,
  localService,
}) => {
  const readFolderId = async (directory: string) => {
    const marker = (await localService.readDisk()).nodes.find(
      (node) => node.path === `${directory}/.verd-folder.json`,
    );
    return marker ? (JSON.parse(marker.text).id as string) : undefined;
  };
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await createFolder(page, 'Link Parent');
  await createFolder(page, 'Empty Target', 'Link Parent');
  await folderAction(page, 'Empty Target', '复制链接');
  let folderId = '';
  await expect
    .poll(async () => {
      folderId = (await readFolderId('Link Parent/Empty Target')) ?? '';
      return folderId;
    })
    .toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  const href = `verd://folder/${folderId}`;
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(href);
  await importJson(
    page,
    'Folder Links.verd-doc.json',
    documentWithLink('folder-links', 'Folder Links', href),
  );
  await folderAction(page, 'Link Parent', '重命名');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Moved Parent');
  await dialog.getByRole('button', { name: '确定', exact: true }).click();
  await expect(directoryRow(page, 'Moved Parent')).toBeVisible();
  await expect
    .poll(() => readFolderId('Moved Parent/Empty Target'))
    .toBe(folderId);
  await page.reload();
  const parent = directoryRow(page, 'Moved Parent').getByRole('button', {
    name: 'Moved Parent',
    exact: true,
  });
  if ((await parent.getAttribute('aria-expanded')) === 'true')
    await parent.click();
  await fileRow(page, 'Folder Links').click();
  await page.getByRole('button', { name: '收起侧栏', exact: true }).click();
  await pane(page)
    .getByRole('link', { name: 'Open linked element' })
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(parent).toHaveAttribute('aria-expanded', 'true');
  const target = directoryRow(page, 'Empty Target').getByRole('button', {
    name: 'Empty Target',
    exact: true,
  });
  await expect(target).toHaveAccessibleDescription('已选择');
  await expect(target).toBeFocused();
  await expect(activeTabTitle(page)).toHaveText('Folder Links');
});

test('workflow paste routes menu and native text and rejects damaged Verd fragments', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await importJson(page, 'Flow.verd', fixture('workflow-dag.verd.json'));
  await fileRow(page, 'DAG 流程').click();
  const start = cell(page, 'flow-start');
  await expect(start).toBeVisible();
  await page.evaluate(() => navigator.clipboard.writeText('Menu task'));
  {
    const point = await cellBodyPoint(start);
    await page.mouse.click(point.x, point.y, { button: 'right' });
  }
  await page
    .getByRole('menu', { name: /^(画布编辑|Canvas editing)$/ })
    .getByRole('menuitem', { name: '粘贴', exact: true })
    .click();
  await expect(
    canvas(page).getByText('Menu task', { exact: true }),
  ).toBeVisible();
  {
    const point = await cellBodyPoint(start);
    await page.mouse.click(point.x, point.y);
  }
  await page.evaluate(() => navigator.clipboard.writeText('Keyboard task'));
  await page.keyboard.press('ControlOrMeta+v');
  await expect(
    canvas(page).getByText('Keyboard task', { exact: true }),
  ).toBeVisible();
  const count = await canvas(page)
    .locator('[data-cell-kind="workflow-task"]')
    .count();
  await page.evaluate(() =>
    navigator.clipboard.writeText('{"format":"verd-cells","version":1,broken}'),
  );
  await page.keyboard.press('ControlOrMeta+v');
  await expect(
    page
      .getByText('Clipboard does not contain valid Verd cells', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    canvas(page).locator('[data-cell-kind="workflow-task"]'),
  ).toHaveCount(count);
});

test('an imported module link copied through the palette opens from a document and returns to its reading position', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await importInput(page).setInputFiles(
    path.join(fixtures, 'architecture.verd.json'),
  );
  await fileRow(page, '分层架构').click();
  await cell(page, 'mod-order').click();
  await paletteAction(page, 'canvas.link.copy', '链接');
  const href = await page.evaluate(() => navigator.clipboard.readText());
  const address = new URL(href);
  expect(address.protocol).toBe('verd:');
  expect(address.host).toBe('file');
  expect(decodeURIComponent(address.pathname.slice(1))).toBe('canvas-arch');
  expect(decodeURIComponent(address.hash.slice(1))).toBe('cell:mod-order');

  const source = documentWithLink(
    'e2e-module-links',
    'Module link source',
    href,
  );
  await importJson(page, 'module-links.verd-doc.json', source);
  await fileRow(page, source.title).click();
  const link = pane(page).getByRole('link', { name: 'Open linked element' });
  await expect(link).toHaveAttribute('href', href);
  await link.scrollIntoViewIfNeeded();
  const readingPosition = await pane(page)
    .locator('.document-page__content')
    .evaluate((element) => element.scrollTop);
  expect(readingPosition).toBeGreaterThan(0);
  await link.click({ modifiers: ['ControlOrMeta'] });
  await expectLinkedCellSelected(page, 'mod-order');
  await page.getByTestId('navigation-return').click();
  await expect(activeTabTitle(page)).toHaveText(source.title);
  await expect
    .poll(async () =>
      Math.abs(
        (await pane(page)
          .locator('.document-page__content')
          .evaluate((element) => element.scrollTop)) - readingPosition,
      ),
    )
    .toBeLessThanOrEqual(2);
  await expect(link).toBeInViewport();
  await expect(pane(page).locator('.tiptap p')).toHaveCount(61);
});

test('a link expands both collapsed Mind ancestors temporarily while export and reopen keep canonical content', async ({
  page,
  browser,
}) => {
  const scene = collapsedMindFixture();
  await page.goto('/');
  await importJson(page, 'collapsed-mind.verd', scene);
  await fileRow(page, '思维导图').click();
  await expect(cell(page, 'mind-root')).toBeVisible();
  await expect(cell(page, 'topic-features')).toHaveCount(0);
  await expect(cell(page, 'leaf-canvas')).toHaveCount(0);
  const source = documentWithLink(
    'e2e-mind-links',
    'Mind link source',
    'verd://file/canvas-mind#cell%3Aleaf-canvas',
  );
  await importJson(page, 'mind-links.verd-doc.json', source);
  await openDocumentLink(page, source.title);
  await expectLinkedCellSelected(page, 'leaf-canvas');
  await expect(cell(page, 'topic-features')).toBeVisible();
  await expect
    .poll(async () => (await persistedWorkspace(page))?.records['canvas-mind'])
    .toMatchObject({ cells: scene.cells });

  const exported = await exportScene(page, '思维导图');
  expect(exported.format).toBe('verd-canvas-bundle');
  const mindFile = exported.files.find(
    (file) => file.frame.id === 'canvas-mind',
  );
  expect(mindFile).toBeDefined();
  for (const id of ['mind-root', 'topic-features'])
    expect(mindFile!.cells[id]).toMatchObject({
      data: { collapsed: true },
    });
  expect(mindFile!.cells['leaf-canvas']).toMatchObject(
    scene.cells['leaf-canvas'],
  );
  await expect(cell(page, 'leaf-canvas')).toBeVisible();

  // Reopen the actual exported artifact in an empty workspace, with no live
  // occurrence from the navigation able to supply temporary view state.
  const reopened = await browser.newContext();
  try {
    const target = await reopened.newPage();
    await target.goto(page.url());
    await createLocalWorkspace(
      target,
      'Reopened mind',
      serviceFixture(page).root,
    );
    await importJson(target, 'reopened-mind.json', exported);
    await fileRow(target, '思维导图').click();
    await expect(cell(target, 'mind-root')).toBeVisible();
    await expect(cell(target, 'topic-features')).toHaveCount(0);
    await expect(cell(target, 'leaf-canvas')).toHaveCount(0);
    await expect(
      canvas(target).locator('[data-mind-fold="mind-root"]'),
    ).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await reopened.close();
  }
});

test('professional creation through the palette is one undoable action with a stable redo identity', async ({
  page,
}) => {
  await page.goto('/');
  await importInput(page).setInputFiles(
    path.join(fixtures, 'architecture.verd.json'),
  );
  await fileRow(page, '分层架构').click();
  const modules = () =>
    canvas(page).locator('[data-cell-kind="architecture-module"]');
  await expect(modules()).toHaveCount(4);
  const originalIds = await modules().evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-cell-id')),
  );
  await cell(page, 'mod-order').click();
  await paletteAction(page, 'architecture.box', '模块');
  await expect(modules()).toHaveCount(4);
  const placement = await cell(page, 'layer-service').evaluate((element) => {
    const shape = element as SVGGraphicsElement;
    const bounds = shape.getBBox();
    const point = new DOMPoint(bounds.x + 20, bounds.y + 48).matrixTransform(
      shape.getScreenCTM()!,
    );
    return { x: point.x, y: point.y };
  });
  await page.mouse.click(placement.x, placement.y);
  await expect(modules()).toHaveCount(5);
  const createdId = await modules().evaluateAll(
    (elements, originalIds) =>
      elements
        .map((element) => element.getAttribute('data-cell-id'))
        .find((id) => !originalIds.includes(id)),
    originalIds,
  );
  expect(createdId).toBeTruthy();
  // End the label editor before asking the canvas scope for history commands.
  await page.keyboard.press('Escape');
  await expect
    .poll(
      async () =>
        (await persistedWorkspace(page))?.records['canvas-arch'].cells[
          'layer-service'
        ].data.memberIds,
    )
    .toContain(createdId);
  await paletteAction(page, 'canvas.history.undo', '撤销');
  await expect(modules()).toHaveCount(4);
  await expect(cell(page, createdId!)).toHaveCount(0);
  await paletteAction(page, 'canvas.history.redo', '重做');
  await expect(modules()).toHaveCount(5);
  await expect(cell(page, createdId!)).toBeVisible();
  await expect
    .poll(
      async () =>
        (await persistedWorkspace(page))?.records['canvas-arch'].cells[
          'layer-service'
        ].data.memberIds,
    )
    .toContain(createdId);
});

test('return to an embedded document waits for its editor and restores the original caret and scroll', async ({
  page,
}) => {
  await page.goto('/');
  await importInput(page).setInputFiles(
    path.join(fixtures, 'architecture.verd.json'),
  );
  const source = documentWithLink(
    'e2e-embedded-origin-document',
    'Embedded origin document',
    'verd://file/canvas-arch#cell%3Amod-order',
  );
  await importJson(page, 'embedded-origin.verd-doc.json', source);
  const board: SceneFile = {
    format: 'verd-frame',
    version: 2,
    frame: {
      id: 'e2e-embedded-origin-board',
      kind: 'frame',
      cellType: 'frame',
      name: 'Embedded origin board',
      geometry: { x: 0, y: 0, width: 960, height: 640 },
      children: ['e2e-origin-card'],
      groups: [],
    },
    cells: {
      'e2e-origin-card': {
        id: 'e2e-origin-card',
        kind: 'document-frame',
        cellType: 'node',
        geometry: { x: 100, y: 80, width: 560, height: 340 },
        data: { targetDocumentId: source.id },
      },
    },
  };
  await importJson(page, 'embedded-origin-board.verd', board);
  await fileRow(page, 'Embedded origin board').click();
  const card = cell(page, 'e2e-origin-card');
  await card.getByText('Before link 0', { exact: true }).dblclick();
  const editing = card.locator('[data-document-editing]');
  await expect(editing).toBeVisible();
  const link = editing.getByRole('link', {
    name: 'Open linked element',
    exact: true,
  });
  await link.scrollIntoViewIfNeeded();
  {
    const point = await cellBodyPoint(link);
    await page.mouse.click(point.x, point.y);
  }
  await link.evaluate(async (element) => {
    const text = element.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  await page.keyboard.press('Shift+ArrowRight');
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe('O');
  const scroller = editing.locator('[data-document-preview-scroll]');
  const scroll = await scroller.evaluate((element) => element.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await link.dispatchEvent('click', { button: 0, ctrlKey: true });
  await expect(cell(page, 'mod-order')).toBeInViewport();
  await page.getByTestId('navigation-return').click();
  await expect(editing).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe('O');
  await expect
    .poll(async () =>
      Math.abs(
        (await scroller.evaluate((element) => element.scrollTop)) - scroll,
      ),
    )
    .toBeLessThanOrEqual(2);
  await expect(editing.locator('.tiptap p')).toHaveCount(61);
});

test('canvas text opens with click preference and presentation overrides modifier preference', async ({
  page,
}) => {
  await page.goto('/');
  const scene = fixture('whiteboard-basic.verd.json');
  const node = scene.cells['shape-request'];
  if (node.cellType !== 'node') throw new Error('Expected fixture node');
  const label = 'Open toolbar document';
  const text = {
    schemaVersion: 1,
    id: 'canvas-link-text',
    kind: 'inline',
    plainText: label,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: label,
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'verd://file/canvas-link-target' },
                },
              ],
            },
          ],
        },
      ],
    },
  };
  node.content = { ...node.content, label, text } as typeof node.content;
  await importJson(page, 'linked.verd', scene);
  await importJson(
    page,
    'target.verd-doc.json',
    documentWithLink(
      'canvas-link-target',
      'Canvas link target',
      'https://example.com',
    ),
  );
  await fileRow(page, scene.frame.name!).click();
  const link = pane(page).getByRole('link', { name: label, exact: true });
  {
    const point = await cellBodyPoint(link);
    await page.mouse.click(point.x, point.y);
  }
  await expect(canvas(page)).toBeVisible();
  await page.evaluate(() => {
    const key = 'verdboard.interaction-settings';
    localStorage.setItem(key, JSON.stringify({ linkActivation: 'click' }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  {
    const point = await cellBodyPoint(link);
    await page.mouse.move(point.x, point.y);
  }
  await expect(link).toHaveAttribute('title', '单击打开链接');
  {
    const point = await cellBodyPoint(link);
    await page.mouse.click(point.x, point.y);
  }
  await expect(activeTabTitle(page)).toHaveText('Canvas link target');
  await fileRow(page, scene.frame.name!).click();
  await page.evaluate(() => {
    const key = 'verdboard.interaction-settings';
    localStorage.setItem(key, JSON.stringify({ linkActivation: 'modifier' }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  await page.getByRole('button', { name: '演示', exact: true }).click();
  const presentation = page.getByTestId('presentation-mode');
  await expect(presentation).toBeVisible();
  await presentation.getByRole('link', { name: label, exact: true }).click();
  await expect(activeTabTitle(page)).toHaveText('Canvas link target');
  await expect(presentation).toBeVisible();
});
