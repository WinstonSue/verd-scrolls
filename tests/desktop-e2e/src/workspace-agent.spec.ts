import { openDocumentBlockMenu } from '../../web-e2e/src/document-block-actions';
import { electron, writeDesktopLauncher } from './desktop-launcher';
import {
  openWorkspaceMenu,
  selectHistoryAction,
} from '../../web-e2e/src/app-actions';
import { folderIdentityWrite } from '../../../packages/workspace/core/src/host/folder-identity';
import { prepareFakeCodex } from '../../fixtures/codex-test-cli';
import { expandPropertyGroup } from '../../web-e2e/src/property-group';
import { test, expect, type ElectronApplication } from '@playwright/test';
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  realpath,
} from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('hands off and reviews quick documents and canvases using their on-disk versions', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-quick-agent-'));
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'user-data');
    const quick = path.join(userData, 'quick-edit');
    const source = path.join(quick, 'Agent draft.md');
    const canvasFile = path.join(quick, 'Agent board.verd');
    const canvasBytes = await readFile(
      path.join(
        __dirname,
        '../../fixtures/ai-canvas/whiteboard-basic.verd.json',
      ),
      'utf8',
    );
    const launcher = path.join(directory, 'launch.cjs');
    const codex = await prepareFakeCodex(directory);
    await mkdir(quick, { recursive: true });
    await writeFile(source, 'Review this draft\n\nKeep this paragraph\n');
    await writeFile(canvasFile, canvasBytes);
    await writeDesktopLauncher(launcher, userData, codex.preload);
    desktop = await electron.launch({
      args: [launcher],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: undefined,
        VERDBOARD_QUICK_EDIT_PATH: undefined,
        VERDBOARD_CODEX_PATH: codex.executable,
      },
    });
    const page = await desktop.firstWindow();
    await desktop.evaluate(({ shell }) => {
      shell.openExternal = async (url) => {
        (globalThis as { codexHandoff?: string }).codexHandoff = url;
      };
    });
    const lastHandoff = () =>
      desktop!.evaluate(
        () => (globalThis as { codexHandoff?: string }).codexHandoff,
      );
    await page.getByRole('button', { name: '快速创建', exact: true }).click();
    await page
      .getByRole('button', { name: 'Agent draft', exact: true })
      .click();
    const file = page.locator('[data-testid="external-file-editor"]:visible');
    const editor = file.locator('.tiptap');
    await expect(editor).toBeFocused();
    await editor.press('End');
    await editor.press('Shift+Home');
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.toString()))
      .toBe('Review this draft');
    await file.getByTestId('document-agent-launch').click();
    await expect.poll(lastHandoff).toMatch(/^codex:\/\/threads\/new\?/);
    const handoff = new URL((await lastHandoff())!);
    expect(handoff.searchParams.get('path')).toBe(await realpath(quick));
    const prompt = handoff.searchParams.get('prompt');
    expect(prompt).toContain(JSON.stringify(await realpath(source)));
    expect(prompt).toContain('"selection": "Review this draft"');

    const dialog = page.getByTestId('workspace-ai-optimization');
    const apply = dialog.getByRole('button', { name: '应用改动', exact: true });
    await (
      await openDocumentBlockMenu(file, editor.locator('p').first())
    )
      .getByTestId('document-block-ai-optimize')
      .click();
    await expect(apply).toBeEnabled();
    await expect(dialog).toContainText('Reviewed Codex change');
    await expect(readFile(source, 'utf8')).resolves.toBe(
      'Review this draft\n\nKeep this paragraph\n',
    );
    await apply.click();
    await expect(dialog).toBeHidden();
    await expect(readFile(source, 'utf8')).resolves.toBe(
      'Reviewed Codex change\n\nKeep this paragraph\n',
    );

    await writeFile(source, 'Another draft to review\n');
    await expect(editor).toHaveText('Another draft to review');
    await (
      await openDocumentBlockMenu(file, editor.locator('p').first())
    )
      .getByTestId('document-block-ai-optimize')
      .click();
    await expect(dialog).toContainText('Codex read Another draft to review');
    await expect(apply).toBeEnabled();
    await writeFile(source, 'Changed on disk during review\n');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('原内容已变化');
    await expect(readFile(source, 'utf8')).resolves.toBe(
      'Changed on disk during review\n',
    );

    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '快速创建', exact: true }).click();
    await page
      .getByRole('button', { name: 'Agent board', exact: true })
      .click();
    const canvas = file.locator(
      'svg[data-surface="root"][aria-label="Frame canvas"]',
    );
    const shape = canvas.locator('[data-cell-id="shape-request"]').first();
    const openShapeMenu = async () => {
      await expect(shape).toBeVisible();
      const bounds = (await shape.boundingBox())!;
      // On narrow canvases the top and bottom ports overlap the shape center.
      await shape.click({
        button: 'right',
        position: { x: bounds.width * 0.3, y: bounds.height / 2 },
      });
    };
    await openShapeMenu();
    await page
      .getByRole('menuitem', { name: '发起 Agent', exact: true })
      .click();
    await expect.poll(lastHandoff).toContain('Agent+board.verd');
    const canvasPrompt = new URL((await lastHandoff())!).searchParams.get(
      'prompt',
    );
    expect(canvasPrompt).toContain(JSON.stringify(await realpath(canvasFile)));
    expect(canvasPrompt).toContain('shape-request');

    await canvas.click({ position: { x: 20, y: 20 } });
    await openShapeMenu();
    await page.getByRole('menuitem', { name: 'AI 优化', exact: true }).click();
    await expect(
      dialog.getByText('Codex read shape-request', { exact: true }),
    ).toBeVisible();
    await expect(apply).toBeEnabled();
    await expect(readFile(canvasFile, 'utf8')).resolves.toBe(canvasBytes);
    await apply.click();
    await expect(dialog).toBeHidden();
    const readCells = async () =>
      JSON.parse(await readFile(canvasFile, 'utf8')).cells;
    expect((await readCells())['shape-request'].content.label).toBe(
      'Reviewed canvas change',
    );

    await canvas.click({ position: { x: 20, y: 20 } });
    await expandPropertyGroup(page);
    await page.getByTestId('frame-ai-layout').click();
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(dialog).toBeHidden();
    const originalCells = JSON.parse(canvasBytes).cells;
    const savedCells = await readCells();
    expect(savedCells['shape-request'].geometry.y).toBe(
      originalCells['shape-request'].geometry.y + 240,
    );
    expect(savedCells['shape-process']).toEqual(originalCells['shape-process']);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('optimizes a selection in a standalone Markdown window', async () => {
  const directory = await mkdtemp(
    path.join(tmpdir(), 'verd-standalone-agent-'),
  );
  let desktop: ElectronApplication | undefined;
  try {
    const source = path.join(directory, 'Independent draft.md');
    const launcher = path.join(directory, 'launch.cjs');
    const codex = await prepareFakeCodex(directory);
    await writeFile(source, 'Target words stay\n');
    await writeDesktopLauncher(
      launcher,
      path.join(directory, 'user-data'),
      codex.preload,
    );
    desktop = await electron.launch({
      args: [launcher, source],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: undefined,
        VERDBOARD_QUICK_EDIT_PATH: undefined,
        VERDBOARD_CODEX_PATH: codex.executable,
      },
    });
    const standalone = await desktop.firstWindow();
    const editor = standalone
      .getByTestId('external-file-editor')
      .locator('.tiptap');
    await expect(editor).toHaveText('Target words stay');
    await editor.click();
    await expect(editor).toBeFocused();
    // Let ProseMirror finish restoring the focus selection before extending it.
    await editor.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await standalone.keyboard.press('Home');
    const selection = () =>
      standalone.evaluate(() => getSelection()?.toString());
    await expect.poll(selection).toBe('');
    const word = 'Target';
    for (let index = 0; index < word.length; index++) {
      await standalone.keyboard.press('Shift+ArrowRight');
      await expect.poll(selection).toBe(word.slice(0, index + 1));
    }
    await standalone
      .getByRole('toolbar', { name: '文字格式' })
      .getByRole('button', { name: 'AI 优化', exact: true })
      .click();
    const review = standalone.getByTestId('workspace-ai-optimization');
    try {
      await expect(review).toBeVisible();
      await expect
        .poll(
          async () => ({
            reviewText: await review.innerText(),
            exactAnswerVisible: await review
              .getByText('Codex read Target', { exact: true })
              .isVisible(),
            alerts: await review.getByRole('alert').allTextContents(),
          }),
          {
            message:
              'Standalone optimization must return the exact selected-word answer',
          },
        )
        .toMatchObject({ exactAnswerVisible: true, alerts: [] });
      await expect(
        review.getByText('Codex read Target', { exact: true }),
      ).toBeVisible();
    } catch (cause) {
      const reviewText = await review
        .innerText({ timeout: 1000 })
        .catch(() => 'missing optimization dialog');
      const publicEditorState = await standalone
        .evaluate(() => {
          const selection = getSelection();
          const editor = document.querySelector(
            '[data-testid="external-file-editor"] .tiptap',
          );
          const toolbar = document.querySelector(
            '[role="toolbar"][aria-label="文字格式"]',
          );
          const host = toolbar?.closest('.document-block-popover-host');
          return {
            selection: selection
              ? {
                  text: selection.toString(),
                  anchorOffset: selection.anchorOffset,
                  focusOffset: selection.focusOffset,
                  collapsed: selection.isCollapsed,
                }
              : null,
            editor: {
              text: editor?.textContent,
              contenteditable: editor?.getAttribute('contenteditable'),
              focused: editor?.contains(document.activeElement) ?? false,
            },
            toolbar: {
              present: !!toolbar,
              positioned: host?.hasAttribute('data-positioned') ?? false,
              inert: host?.hasAttribute('inert') ?? false,
              ariaHidden: host?.getAttribute('aria-hidden'),
            },
          };
        })
        .catch((error: unknown) => ({ unavailable: String(error) }));
      await test.info().attach('standalone-optimization-public-state', {
        body: JSON.stringify({ reviewText, publicEditorState }, null, 2),
        contentType: 'application/json',
      });
      const screenshot = await standalone
        .screenshot({ fullPage: true, timeout: 5000 })
        .catch(() => undefined);
      if (screenshot)
        await test.info().attach('standalone-optimization-failure', {
          body: screenshot,
          contentType: 'image/png',
        });
      throw cause;
    }
    await review.getByRole('button', { name: '应用改动', exact: true }).click();
    await expect(review).toBeHidden();
    await expect(readFile(source, 'utf8')).resolves.toBe(
      'Reviewed Codex change words stay\n',
    );
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('new Desktop workspace exposes project context and built-in tools to an external agent', async () => {
  const resources = process.env['VERD_AGENT_RESOURCE_TEST_PATH'];
  test.skip(
    !resources,
    'Set VERD_AGENT_RESOURCE_TEST_PATH to an isolated prepared agent bundle',
  );
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-project-e2e-'));
  let desktop: ElectronApplication | undefined;
  try {
    const userData = path.join(directory, 'user-data'),
      project = path.join(directory, 'Project with spaces');
    const codex = await prepareFakeCodex(directory);
    await mkdir(userData);
    await mkdir(project);
    const folder = '选中的文件夹 & 草稿';
    await mkdir(path.join(project, folder));
    const folderId = 'c88c7b95-5dcf-49ad-8a08-52bb4c2ee0bd';
    const marker = folderIdentityWrite(folder, folderId);
    await writeFile(path.join(project, marker.path), marker.content);
    await writeFile(
      path.join(project, 'AGENTS.md'),
      '# Existing project\nPreserve this.\n',
    );
    for (const [id, title] of [
      ['project-home', 'Project Home'],
      ['project-overview', 'Project Overview'],
    ]) {
      await writeFile(
        path.join(project, `${id}.verd-doc.json`),
        JSON.stringify({
          format: 'verd-document',
          version: 1,
          id,
          title,
          text: {
            schemaVersion: 1,
            id,
            kind: 'block',
            plainText: title,
            content: {
              type: 'doc',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: title }] },
              ],
            },
          },
        }),
      );
    }
    const launcher = path.join(directory, 'launch.cjs');
    await writeDesktopLauncher(launcher, userData, codex.preload);
    desktop = await electron.launch({
      args: [launcher],
      env: {
        ...process.env,
        VERDBOARD_WORKSPACE_PATH: project,
        VERD_AGENT_RESOURCES: resources!,
        VERDBOARD_CODEX_PATH: codex.executable,
      },
    });
    const page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible({
      timeout: 60000,
    });
    expect(await readFile(path.join(project, 'AGENTS.md'), 'utf8')).toBe(
      '# Existing project\nPreserve this.\n',
    );
    await openWorkspaceMenu(page);
    await page.getByTestId('workspace-open-settings').click();
    await page.getByTestId('settings-nav-workspace.data').click();
    await page
      .getByRole('button', { name: '启用或修复编写工具', exact: true })
      .click();
    await expect
      .poll(async () =>
        (await readFile(path.join(project, 'AGENTS.md'), 'utf8')).includes(
          'verdscrolls:agent:start',
        ),
      )
      .toBe(true);
    expect(
      (await readFile(path.join(project, 'AGENTS.md'), 'utf8')).startsWith(
        '# Existing project\nPreserve this.\n',
      ),
    ).toBe(true);
    const shared = await realpath(path.join(project, '.verdscrolls/shared'));
    expect(
      shared.startsWith(await realpath(path.join(userData, 'agent-resources'))),
    ).toBe(true);
    const verd = path.join(
      project,
      '.verdscrolls/shared/bin',
      process.platform === 'win32' ? 'verd.cmd' : 'verd',
    );
    function context() {
      const result = spawnSync(verd, ['context', '--json'], {
        cwd: project,
        env: { ...process.env, PATH: '/usr/bin:/bin' },
        encoding: 'utf8',
        shell: process.platform === 'win32',
      });
      expect(result.status, result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    }
    expect(context().agent.ready).toBe(true);
    await expect(page.getByTestId('workspace-agent-status')).toContainText(
      '已就绪',
    );
    await page.getByTestId('settings-nav-workspace.project').click();
    await page
      .getByTestId('workspace-settings-description')
      .fill('Frontend delivery project');
    await page.getByTestId('workspace-settings-description').press('Tab');
    await expect
      .poll(() => context().description)
      .toBe('Frontend delivery project');
    await page
      .getByTestId('workspace-entry-documents')
      .getByRole('button', { name: '添加入口…', exact: true })
      .click();
    const picker = page.getByRole('dialog', {
      name: '添加阅读入口',
      exact: true,
    });
    await picker.getByRole('button', { name: /^添加 Project Home / }).click();
    await expect
      .poll(() => context().entryDocumentIds)
      .toEqual(['project-home']);
    await picker
      .getByRole('button', { name: /^添加 Project Overview / })
      .click();
    await expect
      .poll(() => context().entryDocumentIds)
      .toEqual(['project-home', 'project-overview']);
    await page.getByRole('button', { name: '返回工作区', exact: true }).click();
    await page
      .locator(
        '.file-tree-file[data-file-id="project-overview"] .file-tree-main',
      )
      .click();
    await desktop.evaluate(({ shell }) => {
      shell.openExternal = async (target) => {
        (globalThis as { codexHandoff?: string }).codexHandoff = target;
      };
    });
    const lastHandoff = () =>
      desktop!.evaluate(
        () => (globalThis as { codexHandoff?: string }).codexHandoff,
      );
    await page
      .locator(`.file-tree-dir[data-entry-path=${JSON.stringify(folder)}]`)
      .getByRole('button', { name: folder, exact: true })
      .click({ button: 'right' });
    await page
      .getByRole('menuitem', { name: '发起 Agent', exact: true })
      .click();
    await expect.poll(lastHandoff).toMatch(/^codex:\/\/threads\/new\?/);
    const handoff = new URL((await lastHandoff())!);
    expect(handoff.searchParams.get('path')).toBe(await realpath(project));
    expect(handoff.searchParams.get('prompt')).toContain(
      '"path": "' + folder + '"',
    );
    expect(handoff.searchParams.get('prompt')).toContain(
      'verd://folder/' + folderId,
    );
    await expect(page.getByTestId('workspace-ai-optimization')).toHaveCount(0);
    await expect(page.getByTestId('workspace-agent-handoff')).toHaveCount(0);

    const active = page.locator('.workspace-pane.is-active');
    await active.getByTestId('document-agent-launch').click();
    await expect.poll(lastHandoff).toContain('project-overview.verd-doc.json');

    await page
      .locator('.file-tree-file[data-file-id="project-home"] .file-tree-main')
      .click();
    await expect(active.locator('.ProseMirror')).toHaveText('Project Home');
    await (
      await openDocumentBlockMenu(
        active,
        active.locator('.tiptap p, .tiptap h1').first(),
      )
    )
      .getByTestId('document-block-ai-optimize')
      .click();
    const ai = page.getByTestId('workspace-ai-optimization');
    const apply = ai.getByRole('button', { name: '应用改动', exact: true });
    await expect(apply).toBeEnabled();
    const document = path.join(project, 'project-home.verd-doc.json');
    const plaintext = async () =>
      JSON.parse(await readFile(document, 'utf8')).text.plainText;
    expect(await plaintext()).toBe('Project Home');
    await apply.click();
    await expect(ai).toHaveCount(0);
    await expect.poll(plaintext).toBe('Reviewed Codex change');
    await selectHistoryAction(page, '撤销');
    await expect.poll(plaintext).toBe('Project Home');

    const pidFile = path.join(project, '.verdscrolls/codex-fixture.pid');
    await writeFile(
      document,
      (await readFile(document, 'utf8')).replaceAll(
        'Project Home',
        'fixture-cancel',
      ),
    );
    await expect(active.locator('.ProseMirror')).toHaveText('fixture-cancel');
    await (
      await openDocumentBlockMenu(
        active,
        active.locator('.tiptap p, .tiptap h1').first(),
      )
    )
      .getByTestId('document-block-ai-optimize')
      .click();
    await expect(ai).toBeVisible();
    await expect
      .poll(() => readFile(pidFile, 'utf8').catch(() => ''))
      .toMatch(/^\d+$/);
    const pid = Number(await readFile(pidFile, 'utf8'));
    const closed = page.waitForEvent('close');
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
    await closed;
    await desktop.close();
    desktop = undefined;
    await expect
      .poll(() => {
        try {
          process.kill(pid, 0);
          return true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
          throw error;
        }
      })
      .toBe(false);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
