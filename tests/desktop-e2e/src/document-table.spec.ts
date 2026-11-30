import { test, expect, type ElectronApplication } from '@playwright/test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { electron, writeDesktopLauncher } from './desktop-launcher';

test('Desktop table edits commit to disk and survive a native close and restart', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'verd-table-'));
  const workspace = path.join(directory, 'workspace');
  const document = path.join(workspace, 'Table.verd-doc.json');
  await mkdir(workspace);
  const paragraph = (text: string) => ({
    type: 'paragraph',
    content: [{ type: 'text', text }],
  });
  await writeFile(
    document,
    JSON.stringify({
      format: 'verd-document',
      version: 1,
      id: 'desktop-table',
      title: 'Table',
      text: {
        schemaVersion: 1,
        id: 'desktop-table',
        kind: 'block',
        plainText: 'Overview\nHeader\nBefore',
        content: {
          type: 'doc',
          content: [
            {
              type: 'heading',
              attrs: { level: 2 },
              content: [{ type: 'text', text: 'Overview' }],
            },
            {
              type: 'table',
              content: ['Header', 'Before'].map((text, index) => ({
                type: 'tableRow',
                content: [
                  {
                    type: index === 0 ? 'tableHeader' : 'tableCell',
                    content: [paragraph(text)],
                  },
                ],
              })),
            },
          ],
        },
      },
    }),
  );
  const launcher = path.join(directory, 'launch.cjs');
  await writeDesktopLauncher(launcher, path.join(directory, 'user-data'));
  const env = { ...process.env, VERDBOARD_WORKSPACE_PATH: workspace };
  let desktop: ElectronApplication | undefined;
  try {
    desktop = await electron.launch({ args: [launcher], env });
    let page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible();
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(900, 800),
    );
    await page
      .locator('.file-tree-name')
      .filter({ hasText: /^Table$/ })
      .click();
    const active = page.locator('.workspace-pane.is-active');
    const outlineToggle = active.locator('.document-page__toc-toggle');
    await expect(outlineToggle).toHaveAttribute('aria-expanded', 'false');
    await outlineToggle.click();
    const section = active
      .locator('.document-page__toc')
      .getByRole('button', { name: 'Overview', exact: true });
    await section.press('Enter');
    await expect(section).toHaveAttribute('aria-current', 'location');
    await expect(active.locator('.tiptap')).toBeFocused();
    const cell = active.locator('.tiptap td p');
    await cell.fill('Persisted');
    await expect(cell).toHaveText('Persisted');
    await expect
      .poll(async () =>
        (await readFile(document, 'utf8')).includes('Persisted'),
      )
      .toBe(true);
    const closed = page.waitForEvent('close');
    await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
    await closed;
    await desktop.close();
    desktop = await electron.launch({ args: [launcher], env });
    page = await desktop.firstWindow();
    await expect(page.locator('.workspace-shell')).toBeVisible();
    await page
      .locator('.file-tree-name')
      .filter({ hasText: /^Table$/ })
      .click();
    await expect(
      page.locator('.workspace-pane.is-active .tiptap td p'),
    ).toHaveText('Persisted');
    await expect(
      page.locator('.workspace-pane.is-active .tiptap table'),
    ).toHaveCount(1);
  } finally {
    await desktop?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
