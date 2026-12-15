import * as fs from 'node:fs/promises';
import path from 'node:path';
import { test, expect } from './service-fixture';
import { activeTabTitle } from './tab-actions';

test('workspace Markdown supports tab editing, outline, full-text search, relative links, rename rewrite and native upgrade', async ({
  page,
  localService,
}) => {
  const workspaceDir = localService.workspace;
  await page.setViewportSize({ width: 1440, height: 900 });
  await fs.mkdir(path.join(workspaceDir, 'docs'), { recursive: true });
  await fs.writeFile(
    path.join(workspaceDir, 'README.md'),
    [
      '---',
      'title: Project Guide',
      '---',
      '',
      '# 项目指南',
      '',
      '查看 [架构说明](./docs/arch.md#系统总览)。',
      '',
      '- [ ] 完成 Markdown 一等化',
      '',
    ].join('\n'),
    'utf8',
  );
  await fs.writeFile(
    path.join(workspaceDir, 'docs/arch.md'),
    [
      '# 架构说明',
      '',
      '## 系统总览',
      '',
      '这是一段用于正文全文搜索验证的独特关键字：VERD_MD_SEARCH_TOKEN。',
      '',
    ].join('\n'),
    'utf8',
  );

  await page.goto('/');

  // First-class Markdown entries appear in FileTree with MD badges.
  const readmeRow = page
    .locator('.file-tree-file')
    .filter({ hasText: 'README' });
  await expect(readmeRow).toBeVisible({ timeout: 15000 });
  await expect(
    readmeRow.locator('[data-testid="file-tree-md-badge"]'),
  ).toHaveText('MD');

  // Open README.md directly in a workspace tab and check outline & task list.
  await readmeRow.locator('.file-tree-name').click();
  await expect(activeTabTitle(page)).toHaveText('README');
  const pane = page.locator('.workspace-pane.is-active');
  await expect(pane.locator('.document-page__toc-list')).toContainText(
    '项目指南',
  );
  await expect(
    pane.locator('ul[data-type="taskList"] input[type="checkbox"]'),
  ).toHaveCount(1);

  // Full-text body search finds content inside docs/arch.md and navigates to it.
  await page.keyboard.press('ControlOrMeta+Shift+f');
  const searchDialog = page.getByTestId('workspace-search-dialog');
  await searchDialog.getByRole('combobox').fill('VERD_MD_SEARCH_TOKEN');
  await expect(searchDialog).toContainText('arch');
  await searchDialog
    .getByRole('option')
    .filter({ hasText: 'VERD_MD_SEARCH_TOKEN' })
    .first()
    .click();
  await expect(activeTabTitle(page)).toHaveText('arch');

  // Verify backlinks (KnowledgePanel) show README -> arch relative link.
  await page
    .locator('.workspace-pane.is-active')
    .getByRole('button', { name: /关联内容|Related content/ })
    .click();
  const knowledgeDialog = page.getByRole('dialog', {
    name: /关联内容|Related content/,
  });
  await expect(knowledgeDialog).toContainText('README');
  await page.keyboard.press('Escape');

  // Upgrade docs/arch.md to native .verd-doc.json and verify comments unlock & README.md link updates.
  const activePane = page.locator('.workspace-pane.is-active');
  await activePane
    .locator('[data-testid="document-markdown-upgrade-comments"]')
    .click();
  await expect(
    activePane.locator('[data-testid="document-comments-toggle"]'),
  ).toBeVisible({ timeout: 10000 });

  await expect
    .poll(async () => fs.readFile(path.join(workspaceDir, 'README.md'), 'utf8'))
    .toContain('./docs/arch.verd-doc.json#系统总览');
});
