import { createLocalWorkspace } from './service-actions';
import { serviceFixture } from './service-fixture';
import { selectSetting } from '../../helpers/settings-controls';
import { test, expect } from './service-fixture';
test('workspace navigation, drafts, quick open and bounded settings', async ({
  page,
}, info) => {
  await page.goto('/');
  await expect(page.locator('.workspace-shell')).toBeVisible();
  await createLocalWorkspace(page, 'UX source', serviceFixture(page).root);
  await page.screenshot({ path: info.outputPath('home.png') });
  await page.getByTestId('workspace-my').click();
  const dialog = page.getByTestId('my-page');
  await expect(dialog).toBeVisible();
  const settingsNav = dialog.getByRole('menu', { name: '设置栏目' });
  await expect(settingsNav.getByRole('menuitem')).toHaveCount(9);
  await expect(
    settingsNav.getByRole('menuitem', { name: 'Agent', exact: true }),
  ).toBeVisible();
  await dialog.getByTestId('settings-nav-workspace.project').click();
  const name = page.getByTestId('workspace-settings-name');
  await name.fill('界面测试工作区');
  await expect(page.getByTestId('workspace-menu-trigger')).not.toContainText(
    '界面测试工作区',
  );
  await name.press('Enter');
  await expect(page.getByTestId('workspace-menu-trigger')).toContainText(
    '界面测试工作区',
  );
  await page.screenshot({ path: info.outputPath('settings.png') });
  await page.getByTestId('my-back').click();
  await page.keyboard.press('ControlOrMeta+p');
  await expect(page.getByTestId('workspace-search-dialog')).toBeVisible();
  await page.screenshot({ path: info.outputPath('quick-open.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .locator('.management-navigation nav')
    .getByRole('button', { name: '工作区', exact: true })
    .click();
  await expect(page.getByTestId('workspace-management-page')).toBeVisible();
  await page.screenshot({ path: info.outputPath('content.png') });
  await page
    .locator('.management-navigation nav')
    .getByRole('button', { name: '搜索', exact: true })
    .click();
  await page
    .getByTestId('workspace-search-dialog')
    .getByRole('combobox')
    .fill('未命名');
  await expect(
    page.getByTestId('workspace-search-dialog').getByRole('option').first(),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('search.png') });
  await page.keyboard.press('Escape');
  const openSettingsAt = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    if (width === 390)
      await page.getByRole('button', { name: '展开侧栏', exact: true }).click();
    await page.getByTestId('workspace-my').click();
    await expect(dialog).toBeVisible();
  };
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [800, 600],
    [390, 844],
  ]) {
    await openSettingsAt(width, height);
    await page.screenshot({ path: info.outputPath(`settings-${width}.png`) });
    if (width === 390) {
      await page.getByTestId('settings-nav-workspace.project').click();
      await page.screenshot({
        path: info.outputPath('settings-mobile-content.png'),
      });
    }
    await page.getByTestId('my-back').click();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('workspace-my').click();
  await selectSetting(page.getByTestId('settings-appearance'), 'dark');
  await page.getByTestId('my-back').click();
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [800, 600],
    [390, 844],
  ]) {
    await openSettingsAt(width, height);
    await page.screenshot({
      path: info.outputPath(`settings-dark-${width}.png`),
    });
    await page.getByTestId('my-back').click();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('workspace-menu-trigger').click();
  await page.screenshot({ path: info.outputPath('switcher-dark.png') });
  await page.keyboard.press('Escape');
});
