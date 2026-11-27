import { electron, writeDesktopLauncher } from './desktop-launcher';
import {
  openWorkspaceMenu,
  selectHistoryAction,
} from '../../web-e2e/src/app-actions';
import { folderIdentityWrite } from '../../../packages/workspace/core/src/host/folder-identity';
import { prepareFakeCodex } from '../../fixtures/codex-test-cli';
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
    await active.getByTestId('document-ai-optimize').click();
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
    await active.getByTestId('document-ai-optimize').click();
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
