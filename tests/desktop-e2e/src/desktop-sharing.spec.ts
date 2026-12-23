import { test, expect, type ElectronApplication } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { electron, writeDesktopLauncher } from './desktop-launcher';
import { openWorkspaceMenu } from '../../web-e2e/src/app-actions';

test('Desktop pairs over loopback and opens the authorized workspace through the remote host', async () => {
  const root = await mkdtemp(join(tmpdir(), 'verd-sharing-'));
  let desktop: ElectronApplication | undefined;
  try {
    const launcher = join(root, 'launch.cjs'),
      data = join(root, 'user'),
      workspace = join(root, 'shared-notes');
    await mkdir(data);
    await mkdir(workspace);
    await writeFile(join(workspace, 'shared.md'), '# Shared');
    await writeDesktopLauncher(launcher, data);
    desktop = await electron.launch({
      args: [launcher],
      env: { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace },
    });
    const page = await desktop.firstWindow();
    await expect(page.getByTestId('workspace-menu-trigger')).toHaveText(
      'shared-notes',
      { timeout: 60000 },
    );
    await desktop.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({
        response: 1,
        checkboxChecked: false,
      });
    });
    await openWorkspaceMenu(page);
    await page.getByTestId('workspace-sharing').click();
    const modal = page.locator('dialog.desktop-sharing');
    await modal.getByLabel('监听地址').selectOption('127.0.0.1');
    await modal.getByText('生成邀请').click();
    const info = modal.getByLabel('连接信息', { exact: true });
    await expect(info).toBeVisible();
    await modal.getByLabel('主机连接信息').fill(await info.inputValue());
    await modal
      .getByLabel('一次性配对码')
      .fill(await modal.locator('strong').last().innerText());
    await modal.getByText('连接并请求授权').click();
    await expect(modal.getByRole('status')).toContainText('已连接');
    await modal.getByLabel('关闭').click();
    await page.locator('.file-tree-file .file-tree-main').first().click();
    await page.getByRole('button', { name: '在其他电脑继续' }).click();
    await expect(page.getByText(/另一台电脑可在此工作区/)).toBeVisible();

    await openWorkspaceMenu(page);
    await page.locator('[data-testid^="workspace-history-remote:"]').click();
    await expect(page.getByTestId('workspace-menu-trigger')).toContainText(
      'shared-notes ·',
    );
    await expect(page.getByTestId('workspace-readonly')).toBeVisible();
    await page.getByRole('button', { name: '继续打开 · shared.md' }).click();
    await expect(page.getByRole('tab', { selected: true })).toContainText(
      'shared',
    );
  } finally {
    await desktop?.close();
    await rm(root, { recursive: true, force: true });
  }
});
