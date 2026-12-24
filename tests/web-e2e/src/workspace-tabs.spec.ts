import { test, expect, serviceFixture, type Page } from './service-fixture';
import { setAppLanguage } from './app-actions';
import { persistedNavigation, persistedWorkspace } from './workspace-nav';
import {
  activeTabTitle,
  openGroups,
  createGroup,
  switchGroup,
  deleteGroup,
  requestDeleteGroup,
} from './tab-actions';
import { renameFile } from './workspace-file-actions';

const strip = (page: Page) => page.locator('ylib-tabs');
const tab = (page: Page, id: string) =>
  strip(page).locator(`[role="tab"][data-tab-id="${id}"]`);
const ids = (page: Page) =>
  strip(page)
    .getByRole('tab')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tab-id')),
    );
const active = (page: Page) => page.locator('.workspace-pane.is-active');
const close = async (page: Page, id: string, label: string) => {
  await tab(page, id).click({ button: 'right' });
  await strip(page).getByRole('button', { name: label, exact: true }).click();
};
async function seed(page: Page, moreTabs = 0) {
  await page.goto('/');
  await setAppLanguage(page, 'zh');
  const files = [
    'a',
    'b',
    'c',
    ...Array.from({ length: moreTabs }, (_, index) => String(index)),
  ].map((id) => ({
    format: 'verd-frame',
    version: 2,
    frame: {
      id,
      name: `Tab ${id.toUpperCase()}`,
      kind: 'frame',
      cellType: 'frame',
      geometry: { x: 0, y: 0, width: 1000, height: 800 },
      children: [],
      groups: [],
    },
    cells: {},
  }));
  await page
    .locator(
      'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
    )
    .setInputFiles({
      name: 'tabs.verd',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          format: 'verd-canvas-bundle',
          version: 1,
          rootFileId: 'a',
          files: [
            ...files,
            {
              format: 'verd-document',
              version: 1,
              id: 'doc',
              title: 'Tab document',
              text: {
                schemaVersion: 1,
                id: 'doc',
                kind: 'block',
                plainText: 'Saved body',
                content: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Saved body' }],
                    },
                  ],
                },
              },
            },
          ],
        }),
      ),
    });
  await page
    .locator('.file-tree-name')
    .getByText('Tab A', { exact: true })
    .click();
  await close(page, 'a', '关闭其他所有');
  for (const name of ['Tab B', 'Tab C', 'Tab document'])
    await page
      .locator('.file-tree-name')
      .getByText(name, { exact: true })
      .click();
  await expect.poll(() => ids(page)).toEqual(['a', 'b', 'c', 'doc']);
}

test('keeps the Workspace overview entry fixed before file tabs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await seed(page, 12);
  const pinned = page.getByTestId('fixed-workspace-tab');
  const sidebar = page.locator('.management-navigation');
  const workspace = sidebar.getByRole('button', {
    name: '工作区',
    exact: true,
  });
  const current = sidebar.locator('[aria-current="page"]');
  await expect(current).toHaveText('Tab document');
  await expect(pinned).toHaveText('');
  await page.keyboard.press('Tab');
  await pinned.focus();
  await expect(
    page.getByRole('tooltip', { name: '打开工作区概览', exact: true }),
  ).toBeVisible();
  await expect(pinned).not.toHaveAttribute('aria-current', 'page');
  for (let index = 0; index < 12; index++) {
    await page
      .locator('.file-tree-name')
      .getByText('Tab ' + index, { exact: true })
      .click();
  }
  await expect(
    strip(page).locator('[part="scroll-left-button"]'),
  ).toBeVisible();
  await expect(pinned).toBeInViewport({ ratio: 1 });
  const before = await ids(page);
  await pinned.click();
  await expect(pinned).toHaveAttribute('aria-current', 'page');
  await expect(current).toHaveText('工作区');
  await page.getByRole('button', { name: '图表', exact: true }).click();
  await expect(pinned).toHaveAttribute('aria-current', 'page');
  await expect(current).toHaveText('工作区');
  await pinned.click();
  await expect(
    page.getByRole('heading', { name: '工作区', exact: true }),
  ).toBeVisible();
  await expect(workspace).toHaveAttribute('aria-current', 'page');
  expect(await ids(page)).toEqual(before);
  const last = before.at(-1)!;
  await close(page, last, '关闭其他所有');
  await expect(strip(page).getByRole('tab')).toHaveCount(1);
  const item = tab(page, last);
  await item.hover();
  await item.locator('[part="close-button"]').click();
  await expect(item).toHaveCount(0);
  await pinned.click();
  await expect(pinned).toHaveAttribute('aria-current', 'page');
  await expect(strip(page).getByRole('tab')).toHaveCount(0);
});

test('saves the inline title before switching workspace tabs and retains the file identity', async ({
  page,
}) => {
  await seed(page);
  const title = active(page).getByTestId('inline-file-title');
  const input = active(page).getByRole('textbox', {
    name: '文件名',
    exact: true,
  });
  await expect(title).toHaveText('Tab document');
  await title.click();
  await input.fill('Edited document');
  await tab(page, 'a').click();
  await expect(tab(page, 'a')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'doc')).toContainText('Edited document');
  await expect(
    page.locator('.file-tree-name[title="Edited document.verd-doc.json"]'),
  ).toHaveText('Edited document');
  await expect
    .poll(async () => {
      const disk = await serviceFixture(page).readDisk();
      return disk.nodes
        .filter((node) => node.kind === 'file')
        .map((node) => node.path);
    })
    .toContain('Edited document.verd-doc.json');

  await title.click();
  await input.fill('Tab B');
  await input.press('Enter');
  await expect(
    active(page).locator('.inline-file-title [role="alert"]'),
  ).toContainText('Path is occupied');
  await expect(title).toHaveText('Tab A');
  await expect(tab(page, 'a')).toContainText('Tab A');
  await title.click();
  await input.fill('Edited board');
  await input.press('Enter');
  await expect(tab(page, 'a')).toContainText('Edited board');
  await expect
    .poll(async () => (await persistedWorkspace(page))?.paths.a)
    .toBe('Edited board.verd');
});

test('real tab menus close left, right and others after dragging, preserving the active tab and saved content', async ({
  page,
}) => {
  await seed(page);
  await renameFile(page, 'doc', 'Renamed before closing');
  await tab(page, 'doc').dragTo(tab(page, 'b'), {
    targetPosition: { x: 2, y: 15 },
  });
  await expect.poll(() => ids(page)).toEqual(['a', 'doc', 'b', 'c']);
  await close(page, 'b', '关闭右侧所有');
  await expect.poll(() => ids(page)).toEqual(['a', 'doc', 'b']);
  await expect(tab(page, 'doc')).toHaveAttribute('aria-selected', 'true');
  await close(page, 'b', '关闭左侧所有');
  await expect.poll(() => ids(page)).toEqual(['b']);
  await expect(tab(page, 'b')).toHaveAttribute('aria-selected', 'true');
  await page
    .locator('.file-tree-name')
    .getByText('Tab A', { exact: true })
    .click();
  await expect(tab(page, 'a')).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(async () => (await persistedWorkspace(page))?.tabs)
    .toEqual(['b', 'a']);
  await close(page, 'b', '关闭其他所有');
  await expect.poll(() => ids(page)).toEqual(['b']);
  await expect(tab(page, 'b')).toHaveAttribute('aria-selected', 'true');
  await expect(active(page).getByTestId('save-status')).toHaveAttribute(
    'data-save-state',
    'saved',
  );
  await expect
    .poll(async () => (await persistedWorkspace(page))?.tabs)
    .toEqual(['b']);
  await page.reload();
  await expect.poll(() => ids(page)).toEqual(['b']);
  await page
    .locator('.file-tree-name')
    .getByText('Renamed before closing', { exact: true })
    .click();
  await expect(activeTabTitle(page)).toHaveText('Renamed before closing');
  await expect(page.locator('.workspace-content')).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect
    .poll(async () => (await persistedWorkspace(page))?.tabs)
    .toEqual(['b', 'doc']);
  await tab(page, 'doc').hover();
  await tab(page, 'doc')
    .getByRole('button', { name: '关闭 Renamed before closing', exact: true })
    .click();
  await expect(tab(page, 'doc')).toHaveCount(0);
  await expect(tab(page, 'b')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.workspace-content')).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect
    .poll(async () => (await persistedWorkspace(page))?.tabs)
    .toEqual(['b']);
  await close(page, 'b', '关闭');
  await expect(page.locator('.workspace-empty')).toBeVisible();
});

test('groups retain independent tab sets, share one editor, rename, delete and restore after reload', async ({
  page,
}) => {
  await seed(page);
  const editor = active(page).locator('.ProseMirror[contenteditable="true"]');
  await editor.click();
  await editor.press('ControlOrMeta+End');
  await editor.pressSequentially(' shared edit');
  await editor.evaluate((node) =>
    node.setAttribute('data-shared-instance', 'yes'),
  );
  await createGroup(page, '  Research  ');
  await expect(page.locator('.workspace-empty')).toBeVisible();
  await expect(page.locator('.workspace-content')).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect(strip(page).getByRole('tab')).toHaveCount(0);
  await page
    .locator('.file-tree-name')
    .getByText('Tab document', { exact: true })
    .click();
  await expect(
    active(page).locator('[data-shared-instance="yes"]'),
  ).toBeVisible();
  await expect(
    page
      .locator('.workspace-panes > .workspace-pane')
      .filter({ has: page.locator('.document-page') }),
  ).toHaveCount(1);
  await page
    .locator('.file-tree-name')
    .getByText('Tab A', { exact: true })
    .click();
  await expect.poll(() => ids(page)).toEqual(['doc', 'a']);
  await switchGroup(page, '默认分组');
  await expect.poll(() => ids(page)).toEqual(['a', 'b', 'c', 'doc']);
  await expect(tab(page, 'doc')).toHaveAttribute('aria-selected', 'true');
  await switchGroup(page, 'Research');
  await expect(tab(page, 'a')).toHaveAttribute('aria-selected', 'true');
  await openGroups(page);
  await strip(page)
    .getByRole('button', { name: 'Research', exact: true })
    .hover();
  await strip(page)
    .getByRole('button', { name: '重命名分组 Research', exact: true })
    .click();
  await page.getByRole('dialog').getByRole('textbox').fill('Writing');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '确定', exact: true })
    .click();
  await expect(active(page).getByTestId('save-status')).toHaveAttribute(
    'data-save-state',
    'saved',
  );
  await expect
    .poll(async () => {
      const navigation = await persistedNavigation(page);
      return {
        name: navigation?.groups?.find(
          (group) => group.id === navigation?.activeGroupId,
        )?.name,
        activeTabId: navigation?.activeTabId,
        tabs: navigation?.tabs.map((tab) => tab.fileId),
      };
    })
    .toEqual({ name: 'Writing', activeTabId: 'a', tabs: ['doc', 'a'] });
  await page.reload();
  await expect.poll(() => ids(page)).toEqual(['doc', 'a']);
  await expect(tab(page, 'a')).toHaveAttribute('aria-selected', 'true');
  await page
    .locator('.file-tree-name')
    .getByText('Tab document', { exact: true })
    .click();
  await renameFile(page, 'doc', 'Group source title');
  await requestDeleteGroup(page, 'Writing');
  await expect(
    page.getByRole('dialog', { name: '删除分组', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    strip(page).getByLabel('选择分组', { exact: true }),
  ).toBeFocused();
  await expect.poll(() => ids(page)).toEqual(['doc', 'a']);
  await deleteGroup(page, 'Writing');
  await expect.poll(() => ids(page)).toEqual(['a', 'b', 'c', 'doc']);
  await expect(active(page).locator('.board-document-content')).toContainText(
    'shared edit',
  );
  await deleteGroup(page, '默认分组');
  await expect(page.locator('.workspace-empty')).toBeVisible();
  await expect(
    page
      .locator('.file-tree-name')
      .getByText('Group source title', { exact: true }),
  ).toBeVisible();
  await page
    .locator('.file-tree-name')
    .getByText('Group source title', { exact: true })
    .click();
  await expect(active(page).locator('.board-document-content')).toContainText(
    'shared edit',
  );
});
