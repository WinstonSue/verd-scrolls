import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { electron, writeDesktopLauncher } from './desktop-launcher';
import { openProductHome } from '../../web-e2e/src/app-actions';
import { activeTabTitle } from '../../web-e2e/src/tab-actions';
import { checkFileShortcuts } from './file-shortcuts';

async function closeNativeWindow(desktop: ElectronApplication, page: Page) {
  const closed = page.waitForEvent('close');
  const window = await desktop.browserWindow(page);
  await window.evaluate((window) => window.close());
  await closed;
}

async function clickFileMenu(desktop: ElectronApplication, id: string) {
  await desktop.evaluate(({ BrowserWindow, Menu }, id) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(id);
    if (!item) throw new Error(`Missing File menu item ${id}`);
    const window = BrowserWindow.getFocusedWindow();
    item.click({}, window, window?.webContents);
  }, id);
}

async function writeTrayLauncher(directory: string) {
  const launcher = path.join(directory, 'launch.cjs');
  const capture = path.join(directory, 'tray-menu.cjs');
  await writeFile(
    capture,
    [
      "const { Tray } = require('electron');",
      'const set = Tray.prototype.setContextMenu;',
      'Tray.prototype.setContextMenu = function(menu) { globalThis.verdTrayMenu = menu; return set.call(this, menu); };',
    ].join('\n'),
  );
  await writeDesktopLauncher(
    launcher,
    path.join(directory, 'user-data'),
    capture,
  );
  return launcher;
}

function clickTrayMenu(desktop: ElectronApplication, id: string) {
  return desktop.evaluate(({ BrowserWindow }, id) => {
    const menu = (globalThis as unknown as { verdTrayMenu: Electron.Menu })
      .verdTrayMenu;
    const item = menu.getMenuItemById(id);
    if (!item) throw new Error(`Missing tray command ${id}`);
    const window = BrowserWindow.getFocusedWindow();
    setImmediate(() => item.click({}, window, window?.webContents));
  }, id);
}

async function stubFilePicker(
  desktop: ElectronApplication,
  filePaths: string[],
) {
  await desktop.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({
      canceled: filePaths.length === 0,
      filePaths,
    });
  }, filePaths);
}

const quickCreate = (page: Page) =>
  page.getByRole('button', { name: /^(快速创建|Quick Create)$/ });
const newQuickDocument = (page: Page) =>
  page.getByRole('button', { name: /^(新建文档|New document)$/ });
const quickTabs = (page: Page) => page.getByTestId('quick-file-tabs');
const quickEditor = (page: Page) =>
  quickTabs(page).locator('[data-testid="external-file-editor"]:visible');
const quickTab = (page: Page, title: string) =>
  quickTabs(page)
    .getByRole('tab')
    .filter({
      has: page.getByText(title, { exact: true }),
    });
async function closeQuickTab(page: Page, title: string) {
  const tab = quickTab(page, title);
  await tab.hover();
  await tab.locator('[part="close-button"]').click();
}

const nativeCanvas = (id: string) =>
  JSON.stringify({
    format: 'verd-frame',
    version: 2,
    frame: {
      id,
      kind: 'frame',
      cellType: 'frame',
      name: id,
      geometry: { x: 0, y: 0, width: 960, height: 640 },
      children: [],
      groups: [],
    },
    cells: {},
  });

const nativeDocument = (id: string, title: string, text: string) => ({
  format: 'verd-document',
  version: 1,
  id,
  title,
  text: {
    schemaVersion: 1,
    id,
    kind: 'block',
    plainText: text,
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  },
});

test(
  'dispatches native open and actual size shortcuts in production',
  checkFileShortcuts,
);

test('keeps the tray after closing all windows and restores the product page', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-tray-'));
  let desktop: ElectronApplication | undefined;
  try {
    const launcher = await writeTrayLauncher(directory);
    const application = (desktop = await electron.launch({
      args: [launcher],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: undefined,
        VERDBOARD_QUICK_EDIT_PATH: undefined,
      },
    }));
    const page = await application.firstWindow();
    await expect(await openProductHome(page)).toBeVisible();
    await quickCreate(page).click();
    await expect(page.getByTestId('quick-create-page')).toBeVisible();
    await closeNativeWindow(application, page);
    expect(application.windows()).toHaveLength(0);

    const openDiagram = application.waitForEvent('window');
    await clickTrayMenu(application, 'tray-mind');
    const diagram = await openDiagram;
    await expect(
      diagram.locator('[data-cell-kind="mind-root"]').first(),
    ).toBeVisible();
    await closeNativeWindow(application, diagram);

    const main = application.waitForEvent('window');
    await clickTrayMenu(application, 'tray-new-workspace');
    const restored = await main;
    const dialog = restored.getByRole('dialog', {
      name: /^(新建工作区|New workspace)$/,
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/^(父目录|Parent folder)$/)).toBeVisible();
    await dialog.getByRole('button', { name: /^(取消|Cancel)$/ }).click();
    await expect(quickTab(restored, '未命名思维导图')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      quickEditor(restored).locator('[data-cell-kind="mind-root"]').first(),
    ).toBeVisible();
    await quickCreate(restored).click();
    await expect(restored.getByTestId('quick-create-page')).toBeVisible();
    const mind = restored.getByRole('button', {
      name: '未命名思维导图',
      exact: true,
    });
    await expect(mind.locator('svg')).toHaveClass(/lucide-network/);
    await closeNativeWindow(application, restored);
    const closed = application.waitForEvent('close');
    await clickTrayMenu(application, 'tray-quit');
    await closed;
    desktop = undefined;
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opens a lightweight file from workspace startup recovery', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-quick-edit-recovery-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const invalidWorkspace = path.join(directory, 'invalid-workspace');
    const source = path.join(directory, 'Recovery note.md');
    const launcher = path.join(directory, 'launch.cjs');
    await writeFile(invalidWorkspace, 'not a directory');
    await writeFile(source, '# Opened during recovery\n');
    await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
    desktop = await electron.launch({
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: invalidWorkspace },
    });
    const page = await desktop.firstWindow();
    await expect(
      page.getByRole('heading', {
        name: /无法打开工作区|Unable to open workspace/,
      }),
    ).toBeVisible();
    await expect(page.locator('.workspace-loading')).toHaveCount(0);
    await mkdir(path.join(directory, 'user-data/quick-edit'), {
      recursive: true,
    });
    await writeFile(
      path.join(directory, 'user-data/quick-edit', path.basename(source)),
      await readFile(source),
    );
    await quickCreate(page).click();
    await page
      .getByRole('button', { name: path.parse(source).name, exact: true })
      .click();
    await expect(
      quickEditor(page).locator('[contenteditable="true"]').first(),
    ).toContainText('Opened during recovery');
    expect(desktop.windows()).toEqual([page]);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('queues startup file requests and routes mixed canvas suffixes to the workspace owner', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-file-owner-'));
  let desktop: ElectronApplication | undefined;
  try {
    const workspace = path.join(directory, 'workspace');
    await mkdir(workspace);
    const source = path.join(workspace, '当前.verd');
    const legacy = path.join(workspace, '旧文件.verd.json');
    await writeFile(source, nativeCanvas('Current'));
    await writeFile(legacy, nativeCanvas('Legacy'));
    const launcher = path.join(directory, 'launch.cjs');
    const holdWorkspaceOpen = path.join(directory, 'hold-workspace-open.cjs');
    await writeFile(
      holdWorkspaceOpen,
      [
        "const {ipcMain} = require('electron');",
        'const pending = new Promise(resolve => { globalThis.resumeWorkspaceOpen = resolve; });',
        'const register = ipcMain.handle.bind(ipcMain);',
        "ipcMain.handle = (channel, listener) => register(channel, channel === 'workspace-host:open' ? async (...args) => { await pending; return listener(...args); } : listener);",
      ].join('\n'),
    );
    await writeDesktopLauncher(
      launcher,
      path.join(directory, 'user-data'),
      holdWorkspaceOpen,
    );
    desktop = await electron.launch({
      observeStartup: true,
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace },
    });
    const page = await desktop.firstWindow();
    const loading = page.getByRole('status').filter({
      hasText: /正在打开工作区…|Opening workspace…/,
    });
    await page.emulateMedia({
      colorScheme: 'light',
      reducedMotion: 'no-preference',
    });
    await expect(loading).toBeVisible();
    await expect(loading).toHaveCSS('justify-content', 'center');
    await expect(loading).toHaveCSS('align-items', 'center');
    const windowBounds = await page.evaluate(() => ({
      x: 0,
      y: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    expect(await loading.boundingBox()).toEqual(windowBounds);
    const icon = loading.locator('svg');
    await expect(icon).toHaveCSS('animation-name', 'workspace-spin');
    const lightBackground = await loading.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expect(icon).toHaveCSS('animation-name', 'none');
    await expect(loading).not.toHaveCSS('background-color', lightBackground);
    await desktop.evaluate(
      ({ app }, filename) =>
        app.emit('open-file', { preventDefault() {} }, filename),
      source,
    );
    await desktop.evaluate(() => {
      (
        globalThis as unknown as { resumeWorkspaceOpen: () => void }
      ).resumeWorkspaceOpen();
    });
    await expect(activeTabTitle(page)).toHaveText('Current');
    await expect(loading).toHaveCount(0);
    await stubFilePicker(desktop, [legacy]);
    await clickFileMenu(desktop, 'open-file');
    await expect(activeTabTitle(page)).toHaveText('Legacy');
    expect(
      await desktop.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
    ).toBe(1);
    await expect(
      page.locator('.file-tree-name[title="当前.verd"]'),
    ).toBeVisible();
    await expect(
      page.locator('.file-tree-name[title="旧文件.verd.json"]'),
    ).toBeVisible();
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opens multiple files from the File menu and reports invalid selections', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-file-picker-'));
  let desktop: ElectronApplication | undefined;
  try {
    const source = path.join(directory, '原文.md');
    const markdown = path.join(directory, '说明.markdown');
    const canvas = path.join(directory, '旧画布.verd.json');
    const invalid = path.join(directory, '无效.verd');
    await writeFile(source, '# Original\n');
    await writeFile(markdown, '# Picked Markdown\n');
    await writeFile(canvas, nativeCanvas('Picked Canvas'));
    await writeFile(invalid, 'not a canvas');
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
    desktop = await electron.launch({ args: [launcher, source] });
    const initial = await desktop.firstWindow();
    await expect(initial.getByTestId('external-file-editor')).toBeVisible();
    await stubFilePicker(desktop, []);
    await clickFileMenu(desktop, 'open-file');
    expect(desktop.windows()).toEqual([initial]);

    const errors = await desktop.evaluateHandle(({ dialog }) => {
      const details: string[] = [];
      dialog.showMessageBox = async (...args) => {
        const options = args.at(-1) as { detail?: string };
        details.push(options.detail ?? '');
        return { response: 0, checkboxChecked: false };
      };
      return details;
    });
    await stubFilePicker(desktop, [source, invalid, markdown, canvas]);
    await clickFileMenu(desktop, 'open-file');
    await expect.poll(() => desktop!.windows().length).toBe(3);
    const [, document, board] = desktop.windows();
    await expect(
      document.locator('[contenteditable="true"]').first(),
    ).toContainText('Picked Markdown');
    await expect(board.locator('svg[aria-label="Frame canvas"]')).toBeVisible();
    await expect
      .poll(() => errors.jsonValue())
      .toEqual([expect.stringMatching(/无效\.verd: .+/)]);
    await errors.dispose();
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opens selected Quick Create files as separate tabs in the main window', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-quick-selection-'));
  const userData = path.join(directory, 'user-data');
  const quickEdit = path.join(userData, 'quick-edit');
  let desktop: ElectronApplication | undefined;
  try {
    await mkdir(quickEdit, { recursive: true });
    await Promise.all([
      writeFile(path.join(quickEdit, 'Draft.md'), '# Quick draft\n'),
      writeFile(path.join(quickEdit, 'Board.verd'), nativeCanvas('Board')),
    ]);
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData);
    desktop = await electron.launch({
      args: [launcher],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: undefined,
        VERDBOARD_QUICK_EDIT_PATH: undefined,
      },
    });
    const page = await desktop.firstWindow();
    await quickCreate(page).click();
    const list = page.getByTestId('quick-create-page');
    const files = list.getByRole('list').first();
    const openDraft = files.getByRole('button', { name: 'Draft', exact: true });
    const openBoard = files.getByRole('button', { name: 'Board', exact: true });

    await openDraft.click();
    await expect(quickEditor(page).locator('.tiptap')).toContainText(
      'Quick draft',
    );
    await closeQuickTab(page, 'Draft');

    const draft = files.getByRole('checkbox', {
      name: /^(选择|Select) Draft$/,
    });
    const board = files.getByRole('checkbox', {
      name: /^(选择|Select) Board$/,
    });
    await draft.check();
    await board.check();
    await draft.uncheck();
    await expect(board).toBeChecked();
    await list
      .getByRole('button', { name: /^(清除选择|Clear selection)$/ })
      .click();
    await expect(board).not.toBeChecked();
    await expect(draft).not.toBeChecked();

    await openBoard.click({ modifiers: ['ControlOrMeta'] });
    await expect(board).toBeChecked();
    await expect(draft).not.toBeChecked();
    await openDraft.click({ modifiers: ['Shift'] });
    await expect(board).toBeChecked();
    await expect(draft).toBeChecked();
    await expect(list).toBeVisible();
    await expect(quickTabs(page).getByRole('tab')).toHaveCount(0);

    await list
      .getByRole('button', { name: /^(打开所选文件|Open selected files)$/ })
      .click();
    await expect(quickTab(page, 'Draft')).toBeVisible();
    await expect(quickTab(page, 'Board')).toBeVisible();
    await expect(quickTabs(page).getByRole('tab')).toHaveCount(2);
    expect(desktop.windows()).toEqual([page]);
    await page.getByTestId('fixed-quick-create-tab').click();
    await expect(board).not.toBeChecked();
    await expect(draft).not.toBeChecked();
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('creates and reopens editable files in the app-level quick edit directory', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-quick-edit-e2e-'));
  const userData = path.join(directory, 'user-data');
  const quickEdit = path.join(userData, 'quick-edit');
  const documentFile = path.join(quickEdit, '未命名文档 2.md');
  let desktop: ElectronApplication | undefined;
  try {
    const workspace = path.join(directory, 'workspace');
    const existing = path.join(quickEdit, '未命名文档.md');
    const canvasFile = path.join(quickEdit, '未命名画布.verd');
    await mkdir(workspace);
    await writeFile(
      path.join(workspace, '工作区画布.verd'),
      nativeCanvas('Workspace'),
    );
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData);
    desktop = await electron.launch({
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace },
    });
    const workspacePage = await desktop.firstWindow();
    await expect(
      workspacePage.locator('.file-tree-name[title="工作区画布.verd"]'),
    ).toBeVisible();
    const workspaceHistory = () =>
      workspacePage.evaluate(() => {
        const { electronAPI } = window as unknown as {
          electronAPI: {
            workspaceHost: { listWorkspaceHistory(): Promise<unknown[]> };
          };
        };
        return electronAPI.workspaceHost.listWorkspaceHistory();
      });
    const historyBefore = await workspaceHistory();
    await expect(readdir(quickEdit)).rejects.toMatchObject({ code: 'ENOENT' });

    const revealed = await desktop.evaluateHandle(({ shell }) => {
      const directories: string[] = [];
      shell.openPath = async (directory) => {
        directories.push(directory);
        return '';
      };
      return directories;
    });
    await workspacePage
      .getByRole('button', { name: /^(收起侧栏|Collapse sidebar)$/ })
      .click();
    await expect(workspacePage.locator('.workspace-sidebar')).toHaveClass(
      /management-collapsed/,
    );
    await quickCreate(workspacePage).click();
    const pinnedQuick = workspacePage.getByTestId('fixed-quick-create-tab');
    await expect(pinnedQuick).toBeVisible();
    await expect(pinnedQuick).toHaveAttribute('aria-current', 'page');
    const quickHeading = workspacePage
      .getByTestId('quick-create-page')
      .getByRole('heading', { level: 1 });
    await quickHeading.hover();
    const accent = await pinnedQuick.evaluate((element) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--vm-primary)';
      element.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    await expect(pinnedQuick.locator('svg')).toHaveCSS('stroke', accent);
    await expect(pinnedQuick).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(pinnedQuick).toHaveCSS('box-shadow', 'none');
    await pinnedQuick.hover();
    await expect(
      workspacePage.getByRole('tooltip', { name: '返回快速创建列表' }),
    ).toBeVisible();
    await workspacePage
      .getByRole('button', {
        name: /^(在文件管理器中显示|Show in file manager)$/,
      })
      .click();
    await expect
      .poll(() => revealed.jsonValue())
      .toEqual([await realpath(quickEdit)]);
    await workspacePage
      .getByRole('button', { name: /^(展开侧栏|Expand sidebar)$/ })
      .click();
    await revealed.dispose();
    expect(await readdir(quickEdit)).toEqual([]);
    await writeFile(existing, '# Existing draft\n');

    const newDocument = newQuickDocument(workspacePage);
    await newDocument.click();
    const document = quickEditor(workspacePage);
    const closeDocument = () => closeQuickTab(workspacePage, '未命名文档 2');
    await expect(document).toBeInViewport({ ratio: 1 });
    expect(desktop.windows()).toEqual([workspacePage]);
    await expect(document.getByTestId('inline-file-title')).toHaveText(
      '未命名文档 2',
    );
    const editor = document.locator('.tiptap');
    await expect(editor).toBeFocused();
    await workspacePage.evaluate(async () => {
      const { electronAPI } = window as unknown as {
        electronAPI: {
          files: import('../../../apps/desktop/src/external-file-types').DesktopFilesApi;
        };
      };
      await electronAPI.files.product.quickFiles!.openFile({
        kind: 'directory-entry',
        path: '未命名文档 2.md',
      });
    });
    expect(desktop.windows()).toEqual([workspacePage]);
    await expect(quickTabs(workspacePage).getByRole('tab')).toHaveCount(1);
    await expect(editor).toBeFocused();
    await workspacePage.keyboard.insertText('轻量编辑正文');
    await expect
      .poll(() => readFile(documentFile, 'utf8'))
      .toContain('轻量编辑正文');
    expect(await readFile(existing, 'utf8')).toBe('# Existing draft\n');
    const quickMenu = document.getByTestId('quick-file-more');
    await expect(
      document.getByRole('button', { name: '保存', exact: true }),
    ).toHaveCount(0);
    await quickMenu.click();
    const actions = workspacePage.getByRole('menu', {
      name: '更多',
      exact: true,
    });
    await expect(
      actions.getByRole('menuitem', { name: '另存副本' }),
    ).toBeEnabled();
    await actions.getByRole('menuitem', { name: '保存', exact: true }).click();
    await expect(actions).toHaveCount(0);
    const copy = path.join(directory, 'Quick copy.md');
    await desktop.evaluate(({ dialog }, destination) => {
      dialog.showSaveDialog = async () => ({
        canceled: false,
        filePath: destination,
      });
    }, copy);
    await quickMenu.click();
    await actions
      .getByRole('menuitem', { name: '另存副本', exact: true })
      .click();
    await expect
      .poll(() => readFile(copy, 'utf8').catch(() => ''))
      .toContain('轻量编辑正文');
    await expect(editor).toContainText('轻量编辑正文');

    await editor.press('End');
    await editor.press('Enter');
    await editor.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', '## Quick pasted heading');
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(
      editor.getByRole('heading', { name: 'Quick pasted heading' }),
    ).toBeVisible();
    await expect
      .poll(() => readFile(documentFile, 'utf8'))
      .toContain('## Quick pasted heading');
    await workspacePage.keyboard.press('ControlOrMeta+s');

    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await editor.press('End');
    await editor.press('Enter');
    await workspacePage.keyboard.type('/');
    const insertion = document.getByRole('menu', {
      name: '插入内容',
      exact: true,
    });
    await expect(insertion).toBeVisible();
    await workspacePage.keyboard.press('Escape');
    await expect(insertion).toBeHidden();
    await expect(document).toBeVisible();
    await workspacePage.keyboard.press('Backspace');
    await workspacePage.keyboard.type('/');
    await insertion
      .getByRole('button', { name: '行内公式', exact: true })
      .click();
    const formula = workspacePage.getByRole('dialog', { name: '编辑公式' });
    await formula.getByLabel('LaTeX').fill('x^2');
    await formula.getByRole('button', { name: '确认' }).click();
    await expect(formula).toBeHidden();
    await expect(editor.locator('.katex')).toBeVisible();
    await editor.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', 'https://example.test/reference');
      element.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    const web = workspacePage.getByRole('dialog', { name: '插入网页' });
    await web.getByLabel('标题', { exact: true }).fill('Saved reference');
    await web.getByRole('button', { name: '普通链接', exact: true }).click();
    await expect(
      editor.getByText('Saved reference', { exact: true }),
    ).toBeVisible();

    await chmod(documentFile, 0o444);
    await editor.press('End');
    await editor.press('Enter');
    await workspacePage.keyboard.insertText('关闭时保存');
    await expect(editor).toContainText('关闭时保存');
    await closeDocument();
    await expect(
      quickTabs(workspacePage)
        .getByRole('alert')
        .filter({ hasText: '文件仍有未保存的修改或冲突' }),
    ).toBeVisible();
    await expect(editor).toContainText('关闭时保存');
    await chmod(documentFile, 0o600);
    await closeDocument();
    await expect(document).toHaveCount(0);
    await expect(newDocument).toBeFocused();
    expect(await readFile(documentFile, 'utf8')).toContain('关闭时保存');
    await expect(
      workspacePage.getByRole('button', {
        name: '未命名文档 2',
        exact: true,
      }),
    ).toBeVisible();

    await workspacePage
      .getByRole('button', { name: /^(新建图|New diagram)$/ })
      .click();
    await workspacePage
      .getByRole('menuitem', { name: /^(白板|Whiteboard)$/ })
      .click();
    const board = workspacePage;
    const canvas = quickEditor(board).locator(
      'svg[aria-label="Frame canvas"][data-surface="root"]',
    );
    const cells = (page: Page) =>
      quickEditor(page).locator(
        'svg[data-surface="root"] [data-cell-kind="geometry"]',
      );
    await expect(canvas).toBeVisible();
    expect(desktop.windows()).toEqual([workspacePage]);
    await board.getByRole('button', { name: /^(形状|Shape)$/ }).click();
    await board.getByTestId('shape-rectangle').click();
    await canvas.click({ position: { x: 180, y: 150 } });
    await expect(cells(board)).toHaveCount(1);
    await expect
      .poll(
        async () =>
          Object.keys(JSON.parse(await readFile(canvasFile, 'utf8')).cells)
            .length,
      )
      .toBe(1);

    await expect(pinnedQuick).not.toHaveAttribute('aria-current', 'page');
    await pinnedQuick.click();
    await expect(pinnedQuick).toHaveAttribute('aria-current', 'page');
    await expect(quickTab(workspacePage, '未命名画布')).toBeVisible();
    const openDocument = workspacePage.getByRole('button', {
      name: '未命名文档 2',
      exact: true,
    });
    await expect(openDocument.locator('svg')).toHaveClass(/lucide-file-text/);
    const fileRow = workspacePage
      .getByTestId('quick-create-page')
      .getByRole('listitem')
      .filter({ has: openDocument });
    await expect(fileRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await openDocument.hover();
    await expect(openDocument).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await expect(fileRow).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const rowFill = await fileRow.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    await fileRow.hover();
    await expect(fileRow).toHaveCSS('background-color', rowFill);
    await openDocument.click();
    await expect(editor).toContainText('轻量编辑正文');
    await expect(quickTabs(workspacePage).getByRole('tab')).toHaveCount(2);
    await workspacePage
      .locator('.file-tree-name[title="工作区画布.verd"]')
      .click();
    await expect(quickTabs(workspacePage)).toBeHidden();
    await expect(
      workspacePage.getByTestId('fixed-workspace-tab'),
    ).toBeVisible();
    await expect(
      workspacePage.getByTestId('fixed-workspace-tab'),
    ).not.toHaveAttribute('aria-current', 'page');
    await workspacePage.getByTestId('fixed-workspace-tab').click();
    await expect(
      workspacePage.getByTestId('fixed-workspace-tab'),
    ).toHaveAttribute('aria-current', 'page');
    await quickCreate(workspacePage).click();
    await quickTab(workspacePage, '未命名画布').click();
    await expect(cells(board)).toHaveCount(1);
    await closeQuickTab(workspacePage, '未命名画布');
    await expect(quickTab(workspacePage, '未命名文档 2')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await quickCreate(workspacePage).click();
    const whiteboard = workspacePage.getByRole('button', {
      name: '未命名画布',
      exact: true,
    });
    await expect(whiteboard.locator('svg')).toHaveClass(
      /lucide-layout-template/,
    );
    await whiteboard.click();
    await expect(cells(board)).toHaveCount(1);
    await expect(
      workspacePage.locator('.file-tree-name[title^="未命名"]'),
    ).toHaveCount(0);
    expect(await workspaceHistory()).toEqual(historyBefore);
    expect((await readdir(quickEdit)).sort()).toEqual([
      '未命名文档 2.md',
      '未命名文档.md',
      '未命名画布.verd',
    ]);
    await desktop.close();
    desktop = undefined;

    desktop = await electron.launch({
      args: [launcher, documentFile, canvasFile],
    });
    const reopened = await desktop.firstWindow();
    await expect(quickTabs(reopened).getByRole('tab')).toHaveCount(2);
    expect(desktop.windows()).toEqual([reopened]);
    await expect(cells(reopened)).toHaveCount(1);
    await quickTab(reopened, '未命名文档 2').click();
    await expect(quickEditor(reopened).locator('.tiptap')).toContainText(
      '轻量编辑正文',
    );
  } finally {
    await chmod(documentFile, 0o600).catch(() => {});
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('saves quick tabs, restores them after a window closes and clears them on quit', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-quick-close-'));
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'user-data');
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData);
    desktop = await electron.launch({
      args: [launcher],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: undefined,
        VERDBOARD_QUICK_EDIT_PATH: undefined,
      },
    });
    const page = await desktop.firstWindow();
    await quickCreate(page).click();
    const newDocument = newQuickDocument(page);
    await newDocument.click();
    const document = quickEditor(page);
    const editor = document.locator('.tiptap');
    const quickEdit = path.join(userData, 'quick-edit');
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('关闭标签时保存');
    await expect(editor).toContainText('关闭标签时保存');
    await closeQuickTab(page, '未命名文档');
    await expect(document).toBeHidden();
    await expect(newDocument).toBeFocused();
    expect(
      await readFile(path.join(quickEdit, '未命名文档.md'), 'utf8'),
    ).toContain('关闭标签时保存');

    await newDocument.click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('主窗口关闭时保存');
    await expect(editor).toContainText('主窗口关闭时保存');
    await quickCreate(page).click();
    await page.getByRole('button', { name: '未命名文档', exact: true }).click();
    await expect(quickTab(page, '未命名文档')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await quickTab(page, '未命名文档 2').click();
    await expect(quickTab(page, '未命名文档 2')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await closeNativeWindow(desktop, page);
    await rm(path.join(quickEdit, '未命名文档.md'));
    expect(
      await readFile(path.join(quickEdit, '未命名文档 2.md'), 'utf8'),
    ).toContain('主窗口关闭时保存');
    const reopening = desktop.waitForEvent('window');
    await clickFileMenu(desktop, 'show-primary-window');
    const reopened = await reopening;
    const restored = quickTab(reopened, '未命名文档 2');
    await expect(restored).toHaveAttribute('aria-selected', 'true');
    await expect(quickTabs(reopened).getByRole('tab')).toHaveCount(1);
    await expect(quickEditor(reopened).locator('.tiptap')).toContainText(
      '主窗口关闭时保存',
    );
    const otherCanvas = path.join(quickEdit, '另一张画布.verd.json');
    await writeFile(otherCanvas, nativeCanvas('Quick canvas'));
    await stubFilePicker(desktop, [otherCanvas]);
    await quickEditor(reopened).getByTestId('inline-file-title').click();
    await quickEditor(reopened)
      .getByRole('textbox', { name: '文件名', exact: true })
      .fill('改名草稿');
    await clickFileMenu(desktop, 'open-file');
    await expect(quickTab(reopened, '另一张画布')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(quickTab(reopened, '改名草稿')).toBeVisible();
    await expect(
      readFile(path.join(quickEdit, '改名草稿.md'), 'utf8'),
    ).resolves.toContain('主窗口关闭时保存');
    await quickEditor(reopened).getByTestId('inline-file-title').click();
    await quickEditor(reopened)
      .getByRole('textbox', { name: '文件名', exact: true })
      .fill('退出前画布');
    await desktop.close();
    await expect(
      readFile(path.join(quickEdit, '退出前画布.verd.json'), 'utf8'),
    ).resolves.toContain('Quick canvas');
    desktop = await electron.launch({ args: [launcher] });
    const restarted = await desktop.firstWindow();
    await expect(restarted.getByTestId('quick-create-page')).toBeVisible();
    await expect(quickTabs(restarted).getByRole('tab')).toHaveCount(0);
    await expect(
      restarted.getByRole('button', { name: '改名草稿', exact: true }),
    ).toBeVisible();
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opens Markdown in its own editor, preserves untouched bytes and saves back across restart', async () => {
  const info = test.info();
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-external-markdown-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const source = path.join(directory, '中文 笔记.md');
    const original = [
      '---\ntitle: Note\n---',
      '# 原标题',
      '<div>原始 HTML 提示</div>',
      ...Array.from({ length: 40 }, (_, index) => `正文第 ${index + 1} 段。`),
      '## 文档末尾',
      '最后一段正文。\n',
    ].join('\n\n');
    await writeFile(source, original);
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
    const launch = async () => {
      desktop = await electron.launch({ args: [launcher, source] });
      const page = await desktop.firstWindow();
      await expect(page.getByTestId('external-file-editor')).toBeVisible();
      return page;
    };
    let page = await launch();
    const app = page.getByTestId('external-file-editor');
    const header = app.locator('.external-file-app__header');
    const filename = header.getByTestId('inline-file-title');
    const save = header.getByRole('button', { name: '保存', exact: true });
    const notice = app.locator('.external-file-app__notice');
    const content = app.locator('.document-page__content');
    const topHeading = content.getByRole('heading', { name: '原标题' });
    const endHeading = content.getByRole('heading', { name: '文档末尾' });
    await expect(filename).toHaveText(path.parse(source).name);
    await expect(header).toHaveCSS('display', 'flex');
    await expect(header).toHaveCSS('padding-inline-start', '16px');
    await expect(notice).toContainText('部分格式在保存为 Markdown 时会转换');
    await expect(topHeading).toBeInViewport();
    await expect(endHeading).not.toBeInViewport();
    const headerBox = (await header.boundingBox())!;
    const titleBox = (await filename.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    const noticeBox = (await notice.boundingBox())!;
    expect(saveBox.x).toBeGreaterThan(titleBox.x);
    const titleCenter = titleBox.y + titleBox.height / 2;
    const saveCenter = saveBox.y + saveBox.height / 2;
    expect(Math.abs(saveCenter - titleCenter)).toBeLessThan(1);
    expect(noticeBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);

    const scrollHeight = await content.evaluate(
      (element) => element.scrollHeight,
    );
    await content.hover();
    await page.mouse.wheel(0, scrollHeight);
    await expect
      .poll(() => content.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(endHeading).toBeInViewport();
    expect(await header.boundingBox()).toEqual(headerBox);
    expect(await readFile(source, 'utf8')).toBe(original);
    expect(await readdir(directory)).not.toContain('.verdscrolls');
    expect(await page.locator('.workspace-sidebar').count()).toBe(0);

    await desktop!.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(800, 680),
    );
    await expect
      .poll(() => page.evaluate(() => window.innerWidth))
      .toBeLessThanOrEqual(800);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const actions = header.getByRole('button');
      for (const action of await actions.all())
        await expect(action).toBeInViewport({ ratio: 1 });
      await expect(header.getByRole('status')).toBeInViewport({ ratio: 1 });
      await header.screenshot({
        path: info.outputPath(`external-file-toolbar-${colorScheme}.png`),
      });
    }

    await desktop!.close();
    desktop = undefined;
    expect(await readFile(source, 'utf8')).toBe(original);
    page = await launch();
    await page.getByRole('heading', { name: '原标题' }).click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.insertText('已编辑');
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => readFile(source, 'utf8')).toContain('已编辑');
    expect(await readFile(source, 'utf8')).toMatch(
      /^---\ntitle: Note\n---\n\n/,
    );
    await desktop!.close();
    desktop = undefined;
    page = await launch();
    await expect(
      page.locator('[contenteditable="true"]').first(),
    ).toContainText('已编辑');
    expect(await readFile(source, 'utf8')).not.toContain('verd-document');
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('opens multiple native files and focuses the existing owner for repeated paths', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-external-windows-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const source = path.join(directory, '原文.md');
    const canvas = path.join(directory, '画布.verd');
    await writeFile(source, '保持原文\n');
    const canvasBytes = JSON.stringify({
      format: 'verd-canvas-bundle',
      version: 1,
      rootFileId: 'external-canvas',
      files: [
        JSON.parse(nativeCanvas('external-canvas')),
        JSON.parse(nativeCanvas('member-b')),
      ],
    });
    await writeFile(canvas, canvasBytes);
    const alias = path.join(directory, '别名.md');
    await symlink(source, alias);
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
    desktop = await electron.launch({ args: [launcher, source] });
    const initial = await desktop.firstWindow();
    await expect(initial.getByTestId('external-file-editor')).toBeVisible();
    const newPage = desktop.waitForEvent('window');
    await desktop.evaluate(
      ({ app, dialog }, missing) => {
        dialog.showMessageBox = () =>
          new Promise<{ response: number; checkboxChecked: boolean }>(() => {});
        app.emit('open-file', { preventDefault() {} }, missing);
      },
      path.join(directory, 'missing.verd'),
    );
    await desktop.evaluate(
      ({ app }, filename) =>
        app.emit('open-file', { preventDefault() {} }, filename),
      canvas,
    );
    const opened = await newPage;
    await expect(
      opened.locator('svg[aria-label="Frame canvas"]'),
    ).toBeVisible();
    await opened
      .getByRole('navigation', { name: '文件内页面' })
      .getByRole('button', { name: 'member-b', exact: true })
      .click();
    await expect(
      opened
        .getByRole('navigation', { name: '文件内页面' })
        .getByRole('button', { name: 'member-b', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await closeNativeWindow(desktop, opened);
    const reopenedBundle = desktop.waitForEvent('window');
    await desktop.evaluate(
      ({ app }, filename) =>
        app.emit('open-file', { preventDefault() {} }, filename),
      canvas,
    );
    const bundle = await reopenedBundle;
    await expect(
      bundle
        .getByRole('navigation', { name: '文件内页面' })
        .getByRole('button', { name: 'member-b', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    expect(await readFile(canvas, 'utf8')).toBe(canvasBytes);
    await desktop.evaluate(
      ({ app }, filename) =>
        app.emit('open-file', { preventDefault() {} }, filename),
      alias,
    );
    await expect
      .poll(() =>
        desktop!.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
        ),
      )
      .toBe(2);
    await closeNativeWindow(desktop, initial);
    await expect
      .poll(() =>
        desktop!.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
        ),
      )
      .toBe(1);
    const reopenedPage = desktop.waitForEvent('window');
    await desktop.evaluate(
      ({ app }, filename) =>
        app.emit('open-file', { preventDefault() {} }, filename),
      source,
    );
    const reopened = await reopenedPage;
    await expect(
      reopened.locator('[contenteditable="true"]').first(),
    ).toContainText('保持原文');
    expect(await readFile(source, 'utf8')).toBe('保持原文\n');
    expect(await readdir(directory)).not.toContain('.agents');
    expect(await readdir(directory)).not.toContain('.verdscrolls');
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('keeps all windows and pending edits when one file fails to save during quit', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-external-quit-'));
  let desktop: ElectronApplication | undefined;
  const source = path.join(directory, '只读.md');
  try {
    const other = path.join(directory, '另一份.md');
    await writeFile(source, '# Original\n');
    await writeFile(other, '# Other\n');
    const launcher = await writeTrayLauncher(directory);
    desktop = await electron.launch({ args: [launcher, source, other] });
    await expect.poll(() => desktop!.windows().length).toBe(2);
    const pages = desktop.windows();
    for (const page of pages)
      await expect(page.getByTestId('external-file-editor')).toBeVisible();
    const original = (
      await Promise.all(
        pages.map(async (candidate) =>
          (await candidate.getByTestId('inline-file-title').textContent()) ===
          '只读'
            ? candidate
            : undefined,
        ),
      )
    ).find((candidate) => candidate !== undefined)!;
    await chmod(source, 0o444);
    const editor = original.locator('[contenteditable="true"]').first();
    await editor.click();
    await original.keyboard.press('ControlOrMeta+End');
    await original.keyboard.insertText('Pending edit');
    await original.keyboard.press('ControlOrMeta+s');
    await expect(
      original.locator('.external-file-app__header [role="status"]'),
    ).toHaveText('保存失败');
    await desktop.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => {
        (globalThis as { quitSaveFailure?: boolean }).quitSaveFailure = true;
        return { response: 0, checkboxChecked: false };
      };
    });
    await clickTrayMenu(desktop, 'tray-quit');
    await expect
      .poll(() =>
        desktop!.evaluate(
          () => (globalThis as { quitSaveFailure?: boolean }).quitSaveFailure,
        ),
      )
      .toBe(true);
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await expect(editor).toContainText('Pending edit');
    expect(
      await desktop.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
      ),
    ).toBe(2);
    expect(await readFile(source, 'utf8')).toBe('# Original\n');
    await chmod(source, 0o644);
    await original.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );
    await original.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => readFile(source, 'utf8')).toContain('Pending edit');
    await desktop.close();
    desktop = undefined;
  } finally {
    await chmod(source, 0o644).catch(() => {});
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('renders Markdown images relative to the source file', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-markdown-images-'));
  let desktop: ElectronApplication | undefined;
  try {
    await mkdir(path.join(directory, 'images'));
    await writeFile(
      path.join(directory, 'images', 'picture.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    const source = path.join(directory, '图片.md');
    await writeFile(source, '![示例](images/picture.png)\n');
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
    desktop = await electron.launch({ args: [launcher, source] });
    const page = await desktop.firstWindow();
    const image = page.locator('img[alt="示例"]');
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    expect(await readFile(source, 'utf8')).toBe(
      '![示例](images/picture.png)\n',
    );
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('restores a single main window and manages recently opened independent files', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-independent-management-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const profile = path.join(directory, 'profile');
    const launcher = path.join(directory, 'launch.cjs');
    const source = path.join(directory, 'Draft.md');
    const renamed = path.join(directory, 'Renamed.md');
    const final = path.join(directory, 'Final.md');
    const occupied = path.join(directory, 'Occupied.md');
    await writeDesktopLauncher(launcher, profile);
    await writeFile(source, '# Draft text\n');
    await writeFile(occupied, '# Existing file\n');
    desktop = await electron.launch({ args: [launcher, source] });
    const editor = await desktop.firstWindow();
    const editorRoot = editor.getByTestId('external-file-editor');
    await expect(editorRoot).toBeVisible();

    // The native Window command must work when the independent editor is the only window.
    const restored = desktop.waitForEvent('window');
    await clickFileMenu(desktop, 'show-primary-window');
    const main = await restored;
    await quickCreate(main).click();
    await expect(
      main.getByRole('button', { name: 'Draft', exact: true }),
    ).toBeVisible();
    await clickFileMenu(desktop, 'show-primary-window');
    expect(desktop.windows()).toHaveLength(2);

    const title = editorRoot.getByTestId('inline-file-title');
    const editorRename = editorRoot.getByRole('textbox', {
      name: '文件名',
      exact: true,
    });
    await title.click();
    await editorRename.fill('Discarded');
    await editorRename.press('Escape');
    await expect(title).toHaveText('Draft');
    await title.click();
    await editorRename.fill('Renamed');
    await editorRename.press('Tab');
    await expect(editorRoot.getByTestId('inline-file-title')).toHaveText(
      'Renamed',
    );
    await expect(
      main.getByRole('button', { name: 'Renamed', exact: true }),
    ).toBeVisible();
    await expect(readFile(renamed, 'utf8')).resolves.toBe('# Draft text\n');

    const rename = main.getByRole('button', {
      name: '重命名 Renamed',
      exact: true,
    });
    const recentDocument = main.getByRole('button', {
      name: 'Renamed',
      exact: true,
    });
    await expect(recentDocument.locator('svg')).toHaveClass(/lucide-file-text/);
    const listRename = main.getByRole('dialog', { name: '重命名文件' });
    await rename.click();
    await expect(listRename).toBeVisible();
    await main.keyboard.press('Escape');
    await expect(listRename).toBeHidden();
    await expect(rename).toBeFocused();
    await expect(rename).toHaveCSS('outline-style', 'none');
    await expect(rename).toHaveCSS('box-shadow', 'none');
    await rename.click();
    await listRename.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(rename).toBeFocused();
    await expect(rename).toHaveCSS('outline-style', 'none');
    await recentDocument.focus();
    await main.keyboard.press('Tab');
    await expect(rename).toBeFocused();
    await main.keyboard.press('Enter');
    await expect(listRename).toBeVisible();
    await main.keyboard.press('Escape');
    await expect(listRename).toBeHidden();
    await expect(rename).toBeFocused();
    await expect(rename).toHaveCSS('outline-style', 'solid');
    await rename.press('Enter');
    const listName = listRename.getByRole('textbox', { name: '文件名' });
    const confirmRename = listRename.getByRole('button', { name: '重命名' });
    await expect(listName).toBeFocused();
    await expect(listName).toHaveValue('Renamed');
    await expect(listRename.getByText('文件名', { exact: true })).toHaveCount(
      0,
    );
    await expect(listRename.getByText('.md', { exact: true })).toHaveCount(0);
    await listName.fill('Occupied');
    await confirmRename.click();
    await expect(listRename.getByRole('alert')).toContainText('同名文件已存在');
    await expect(listName).toHaveValue('Occupied');
    await expect(readFile(occupied, 'utf8')).resolves.toBe('# Existing file\n');
    await expect(readFile(renamed, 'utf8')).resolves.toBe('# Draft text\n');
    await listName.fill('Final');
    await listName.press('Enter');
    await expect(listRename).toBeHidden();
    await expect(editorRoot.getByTestId('inline-file-title')).toHaveText(
      'Final',
    );
    await expect(readFile(final, 'utf8')).resolves.toBe('# Draft text\n');
    await main.getByRole('button', { name: 'Final', exact: true }).click();
    expect(desktop.windows()).toHaveLength(2);
    await main
      .getByRole('button', { name: '移到废纸篓 Final', exact: true })
      .click();
    await expect(main.getByRole('alert')).toContainText('文件正在编辑');

    await desktop.close();
    desktop = await electron.launch({ args: [launcher] });
    const reopened = await desktop.firstWindow();
    const recent = reopened.getByRole('button', {
      name: 'Final',
      exact: true,
    });
    await expect(recent).toBeVisible();
    await reopened
      .getByRole('button', { name: '从最近记录移除 Final', exact: true })
      .click();
    await expect(recent).toHaveCount(0);
    await expect(readFile(final, 'utf8')).resolves.toBe('# Draft text\n');
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('selects the deepest known workspace and continues a batch after an invalid file', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-known-workspace-'));
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'profile');
    const parent = path.join(directory, 'parent');
    const child = path.join(parent, 'child');
    for (const root of [parent, child]) {
      const metadata = path.join(root, '.verdscrolls');
      const name = path.basename(root);
      await mkdir(metadata, { recursive: true });
      await writeFile(
        path.join(metadata, 'config.json'),
        JSON.stringify({
          version: 1,
          value: {
            identity: name,
            name,
            project: { description: '', entryDocumentIds: [] },
          },
        }),
      );
    }
    await mkdir(userData);
    const source = path.join(child, 'Diagram.verd');
    const notes = path.join(parent, 'notes.verd-doc.json');
    await writeFile(source, nativeCanvas('Diagram'));
    const originalNotes = JSON.stringify(
      nativeDocument('notes', 'Notes', 'Original notes'),
    );
    await writeFile(notes, originalNotes);
    const other = path.join(directory, 'Outside.md');
    await writeFile(other, '# Outside\n');
    await writeFile(
      path.join(userData, 'verdboard-global-config.json'),
      JSON.stringify({
        version: 1,
        value: {
          desktopWorkspace: { kind: 'directory', path: parent },
          desktopWorkspaceHistory: [{ path: parent }, { path: child }],
        },
      }),
    );
    const launcher = path.join(directory, 'launch.cjs');
    const fault = path.join(directory, 'faults.cjs');
    await writeFile(
      fault,
      [
        "const {ipcMain} = require('electron');",
        'const register = ipcMain.handle.bind(ipcMain);',
        "ipcMain.handle = (channel, listener) => register(channel, channel === 'workspace-host:commit' ? (event, handle, request) => { if (globalThis.blockWorkspaceWrite && request?.writes?.length) throw new Error('Failed to save workspace'); return listener(event, handle, request); } : listener);",
      ].join('\n'),
    );
    await writeDesktopLauncher(launcher, userData, fault);
    desktop = await electron.launch({
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: undefined },
    });
    const page = await desktop.firstWindow();
    await expect(page.getByTestId('workspace-menu-trigger')).toHaveText(
      'parent',
    );
    await desktop.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args) => {
        const options = args.at(-1) as { detail?: string };
        (globalThis as { fileErrors?: string }).fileErrors = options.detail;
        return { response: 0, checkboxChecked: false };
      };
    });
    await page
      .locator('.file-tree-row')
      .getByText('Notes', { exact: true })
      .click();
    const current = page
      .locator('.workspace-pane.is-active [contenteditable="true"]')
      .first();
    await current.click();
    await desktop.evaluate(() => {
      (globalThis as { blockWorkspaceWrite?: boolean }).blockWorkspaceWrite =
        true;
    });
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Pending edit');
    const opening = desktop.waitForEvent('window');
    await stubFilePicker(desktop, [source, other]);
    await clickFileMenu(desktop, 'open-file');
    const standalone = await opening;
    await expect(standalone.getByTestId('external-file-editor')).toBeVisible();
    await expect(page.getByTestId('workspace-menu-trigger')).toContainText(
      'parent',
    );
    await expect(current).toContainText('Pending edit');
    await expect
      .poll(() =>
        desktop!.evaluate(
          () => (globalThis as { fileErrors?: string }).fileErrors,
        ),
      )
      .toContain('Diagram.verd');
    const saveError = page.getByTestId('workspace-save-error');
    await expect(saveError).toBeVisible();
    expect(await readFile(notes, 'utf8')).toBe(originalNotes);
    await desktop.evaluate(() => {
      (globalThis as { blockWorkspaceWrite?: boolean }).blockWorkspaceWrite =
        false;
    });
    await closeNativeWindow(desktop, standalone);
    await saveError
      .getByRole('button', { name: /^(重试保存|Retry save)$/ })
      .click();
    await expect.poll(() => readFile(notes, 'utf8')).toContain('Pending edit');
    await expect(saveError).toHaveCount(0);
    await stubFilePicker(desktop, [path.join(directory, 'missing.md'), source]);
    await clickFileMenu(desktop, 'open-file');
    await expect(page.getByTestId('workspace-menu-trigger')).toHaveText(
      'child',
    );
    await expect(activeTabTitle(page)).toHaveText('Diagram');
    await expect(
      page.locator('.workspace-pane.is-active svg[aria-label="Frame canvas"]'),
    ).toBeVisible();
    await expect
      .poll(() =>
        desktop!.evaluate(
          () => (globalThis as { fileErrors?: string }).fileErrors,
        ),
      )
      .toContain('missing.md');
    expect(desktop.windows()).toHaveLength(1);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('confirms managed and recent-file trash and keeps both listings on failure', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-independent-trash-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const profile = path.join(directory, 'profile');
    const quick = path.join(profile, 'quick-edit');
    const managed = path.join(quick, 'Managed.md');
    const outside = path.join(directory, 'Outside.md');
    const launcher = path.join(directory, 'launch.cjs');
    await mkdir(quick, { recursive: true });
    await writeFile(managed, '# Managed\n');
    await writeFile(outside, '# Outside\n');
    await writeDesktopLauncher(launcher, profile);
    desktop = await electron.launch({ args: [launcher] });
    const main = await desktop.firstWindow();
    await quickCreate(main).click();
    const opening = desktop.waitForEvent('window');
    await stubFilePicker(desktop, [outside]);
    await clickFileMenu(desktop, 'open-file');
    await closeNativeWindow(desktop, await opening);
    for (const filename of [managed, outside]) {
      const name = path.parse(filename).name;
      const row = main.getByRole('button', { name, exact: true });
      const trash = main.getByRole('button', {
        name: `移到废纸篓 ${name}`,
        exact: true,
      });
      await expect(row).toBeVisible();
      await desktop.evaluate(({ dialog, shell }) => {
        dialog.showMessageBox = async () => ({
          response: 0,
          checkboxChecked: false,
        });
        shell.trashItem = async () => {
          throw new Error('test trash unavailable');
        };
      });
      await trash.click();
      await expect(readFile(filename, 'utf8')).resolves.toMatch(/^#/);
      await desktop.evaluate(({ dialog }) => {
        dialog.showMessageBox = async () => ({
          response: 1,
          checkboxChecked: false,
        });
      });
      await trash.click();
      await expect(main.getByRole('alert')).toContainText(
        'test trash unavailable',
      );
      await expect(row).toBeVisible();
      await desktop.evaluate(
        ({ shell }, destination) => {
          shell.trashItem = async (source) => {
            await process
              .getBuiltinModule('node:fs/promises')!
              .rename(source, destination);
          };
        },
        path.join(directory, `trashed-${name}`),
      );
      await trash.click();
      await expect(row).toHaveCount(0);
      await expect(
        readFile(path.join(directory, `trashed-${name}`), 'utf8'),
      ).resolves.toMatch(/^#/);
    }
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a workspace takeover preserves an independent editor when saving fails', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-workspace-takeover-'),
  );
  let desktop: ElectronApplication | undefined;
  const owner = path.join(directory, 'Owner');
  const source = path.join(owner, 'Diagram.verd');
  try {
    await mkdir(owner);
    const original = JSON.stringify({
      format: 'verd-canvas-bundle',
      version: 1,
      rootFileId: 'Original',
      files: [
        JSON.parse(nativeCanvas('Original')),
        nativeDocument('notes', 'Notes', 'Original notes'),
      ],
    });
    await writeFile(source, original);
    const launcher = path.join(directory, 'launch.cjs');
    const fault = path.join(directory, 'faults.cjs');
    await writeFile(
      fault,
      [
        "const {ipcMain} = require('electron');",
        'const register = ipcMain.handle.bind(ipcMain);',
        "ipcMain.handle = (channel, listener) => register(channel, channel === 'file-host:commit' ? (event, handle, request) => { if (globalThis.blockCanvasWrite && request?.writes?.length) throw new Error('Failed to save canvas'); return listener(event, handle, request); } : listener);",
      ].join('\n'),
    );
    await writeDesktopLauncher(
      launcher,
      path.join(directory, 'profile'),
      fault,
    );
    desktop = await electron.launch({
      args: [launcher, source],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: undefined },
    });
    const editor = await desktop.firstWindow();
    await expect(editor.getByTestId('external-file-editor')).toBeVisible();
    await desktop.evaluate(() => {
      (globalThis as { blockCanvasWrite?: boolean }).blockCanvasWrite = true;
    });
    await editor
      .getByRole('navigation', { name: '文件内页面' })
      .getByRole('button', { name: 'Notes' })
      .click();
    const text = editor.locator('[contenteditable="true"]').first();
    await text.click();
    await editor.keyboard.press('ControlOrMeta+End');
    await editor.keyboard.insertText(' Pending edit');
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    await expect(
      editor.locator('.external-file-app__header [role="status"]'),
    ).toHaveText('保存失败');

    const reopening = desktop.waitForEvent('window');
    await clickFileMenu(desktop, 'show-primary-window');
    const main = await reopening;
    await openProductHome(main);
    await stubFilePicker(desktop, [owner]);
    await main
      .getByTestId('product-home')
      .getByRole('button', { name: '导入工作区', exact: true })
      .click();
    await expect(
      main.getByText(/文件仍有未保存的修改或冲突|文件未能保存/).first(),
    ).toBeVisible();
    expect(desktop.windows()).toHaveLength(2);
    await expect(editor.getByTestId('external-file-editor')).toBeVisible();
    await expect(readFile(source, 'utf8')).resolves.toBe(original);
    await expect(text).toContainText('Pending edit');
    await desktop.evaluate(() => {
      (globalThis as { blockCanvasWrite?: boolean }).blockCanvasWrite = false;
    });
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    await expect.poll(() => readFile(source, 'utf8')).toContain('Pending edit');
    const editorClosed = editor.waitForEvent('close');
    await main
      .getByTestId('product-home')
      .getByRole('button', { name: '导入工作区', exact: true })
      .click();
    await editorClosed;
    await expect(main.getByTestId('workspace-menu-trigger')).toContainText(
      'Owner',
    );
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('aligns the sidebar and opens workspace files from each product view', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-sidebar-navigation-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const workspace = path.join(directory, 'workspace');
    await mkdir(path.join(workspace, 'A folder'), { recursive: true });
    const mainCanvas = JSON.parse(nativeCanvas('Main'));
    mainCanvas.frame.children = ['needle-node'];
    mainCanvas.cells['needle-node'] = {
      id: 'needle-node',
      cellType: 'node',
      kind: 'geometry',
      geometry: {
        x: 120,
        y: 120,
        width: 160,
        height: 100,
        outline: 'rectangle',
      },
      content: { label: '画布命中示例' },
    };
    await writeFile(
      path.join(workspace, 'Main.verd'),
      JSON.stringify(mainCanvas),
    );
    await writeFile(
      path.join(workspace, 'A folder/Read.verd-doc.json'),
      JSON.stringify(
        nativeDocument('read', 'Read this document', 'Document body'),
      ),
    );
    await writeFile(path.join(workspace, 'Damaged.verd'), '{');
    await Promise.all(
      Array.from({ length: 18 }, (_, i) =>
        writeFile(
          path.join(workspace, `Reference ${i}.txt`),
          'A plain resource',
        ),
      ),
    );
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, path.join(directory, 'profile'));
    desktop = await electron.launch({
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace },
    });
    const page = await desktop.firstWindow();
    const sidebar = page.locator('.workspace-sidebar');
    const app = sidebar.getByRole('navigation', { name: '应用导航' });
    const workspacePage = sidebar.getByRole('button', {
      name: '工作区',
      exact: true,
    });
    const home = app.getByRole('button', { name: '首页', exact: true });
    const quick = app.getByRole('button', { name: '快速创建', exact: true });
    const actions = [
      home,
      quick,
      workspacePage,
      sidebar.getByRole('button', { name: '搜索', exact: true }),
    ];
    for (const action of actions)
      await expect(action).toHaveCSS('height', '30px');
    const bounds = (await home.boundingBox())!;
    for (const action of actions.slice(1)) {
      const other = (await action.boundingBox())!;
      expect(other.x).toBeCloseTo(bounds.x, 0);
      expect(other.width).toBeCloseTo(bounds.width, 0);
    }

    const row = (id: string) =>
      sidebar.locator(`[data-file-id="${id}"] .file-tree-main`);
    const workspaceTabs = page.locator('.workspace-tabs');
    const workspaceContent = page.locator('.workspace-content');
    const pane = page.locator('.workspace-pane.is-active');
    const canvas = pane.locator(
      'svg[aria-label="Frame canvas"][data-surface="root"]',
    );
    const document = pane.locator('.document-page');
    const folder = sidebar.locator(
      '[data-entry-path="A folder"] .file-tree-dir-toggle',
    );
    await workspacePage.click();
    await folder.click();
    await row('read').click();
    await expect(activeTabTitle(page)).toHaveText('Read this document');
    await expect(document).toBeVisible();
    await row('Main').click();
    await expect(activeTabTitle(page)).toHaveText('Main');
    await expect(canvas).toBeVisible();

    await home.click();
    await expect(home).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('product-home')).toBeVisible();
    await expect(workspaceTabs).toHaveCSS('display', 'none');
    await page.keyboard.press('ControlOrMeta+p');
    const search = page.getByTestId('workspace-search-dialog');
    await expect(
      search.getByRole('button', { name: '标题与路径' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await search.getByRole('combobox').fill('Reference 17');
    await expect(search.getByRole('option')).toHaveCount(1);
    await expect(search.getByRole('option')).toContainText('Reference 17.txt');
    await page.keyboard.press('Escape');
    await row('read').click();
    await expect(document).toBeVisible();
    await expect(home).not.toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await search.getByRole('button', { name: '正文', exact: true }).click();
    await search.getByRole('combobox').fill('画布命中');
    const hit = search.getByRole('option', { name: /画布命中/ });
    await expect(hit.getByText('画布命中', { exact: true })).toBeVisible();
    await hit.click();
    await expect(search).toHaveCount(0);
    await expect(
      pane.locator('[data-reveal-cell-id="needle-node"]'),
    ).toBeVisible();
    await expect(activeTabTitle(page)).toHaveText('Main');

    await quick.click();
    const quickPage = page.getByTestId('quick-create-page');
    await expect(quickPage).toBeVisible();
    await expect(quickPage.locator('.product-page__actions')).toHaveCSS(
      'gap',
      '8px',
    );
    await expect(workspaceTabs).toHaveCSS('display', 'none');
    await expect(workspaceContent).toBeHidden();
    await row('Main').click();
    await expect(workspaceTabs).toBeVisible();
    await expect(activeTabTitle(page)).toHaveText('Main');
    await expect(canvas).toBeVisible();
    await expect(quickPage).toHaveCount(0);
    await home.click();
    await sidebar
      .locator('[data-failed-path="Damaged.verd"] .file-tree-main')
      .click();
    const error = page.getByTestId('workspace-file-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('Damaged.verd');
    await expect(page.getByTestId('product-home')).toHaveCount(0);

    const footer = sidebar.locator('.workspace-sidebar-footer');
    const settings = footer.getByTestId('workspace-my');
    const collapse = footer.getByRole('button', {
      name: '收起侧栏',
      exact: true,
    });
    const wrap = await desktop.browserWindow(page);
    await wrap.evaluate((window) => window.setSize(820, 480));
    const footerBounds = (await footer.boundingBox())!;
    const settingsBounds = (await settings.boundingBox())!;
    expect((await collapse.boundingBox())!.x).toBeGreaterThanOrEqual(
      settingsBounds.x + settingsBounds.width,
    );
    await sidebar
      .locator('[data-entry-path="Reference 17.txt"]')
      .scrollIntoViewIfNeeded();
    expect((await footer.boundingBox())!.y).toBe(footerBounds.y);
    await collapse.focus();
    await collapse.press('Enter');
    const expand = footer.getByRole('button', {
      name: '展开侧栏',
      exact: true,
    });
    await expect(expand).toBeFocused();
    await expect(sidebar).toHaveCSS('width', '44px');
    expect((await footer.boundingBox())!.y).toBe(footerBounds.y);
    const centers = await footer.evaluate((element) => {
      const contentCenter = (node: Element) => {
        const { left, right } = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return (
          (left +
            right +
            parseFloat(style.borderLeftWidth) +
            parseFloat(style.paddingLeft) -
            parseFloat(style.borderRightWidth) -
            parseFloat(style.paddingRight)) /
          2
        );
      };
      return {
        footer: contentCenter(element),
        rail: contentCenter(element.closest('.workspace-sidebar')!),
      };
    });
    const expandCenter = await expand.evaluate((element) => {
      const { left, width } = element.getBoundingClientRect();
      return left + width / 2;
    });
    expect(centers.footer).toBeCloseTo(centers.rail, 1);
    expect(expandCenter).toBeCloseTo(centers.footer, 1);
    await expect(home).toBeVisible();
    await expect(quick).toBeVisible();
    await expand.press('Enter');
    await expect(collapse).toBeFocused();
    expect(desktop.windows()).toHaveLength(1);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
