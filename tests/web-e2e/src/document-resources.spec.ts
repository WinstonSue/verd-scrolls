import { test, expect } from './service-fixture';
import { exerciseDocumentResources } from './document-resource-actions';
test('native formulas, folds and local PDF remain usable after reload', async ({
  page,
}) => {
  await page.goto('/');
  await exerciseDocumentResources(page);
});

test('HTTPS embed loads on demand and cannot access the app document', async ({
  page,
}) => {
  await page.route('https://embed.example.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<p>Embedded page</p><script>try{parent.document.body.dataset.compromised="yes"}catch{document.body.dataset.isolated="yes"}</script>',
    }),
  );
  await page.goto('/');
  const native = {
    format: 'verd-document',
    version: 1,
    id: 'embed-test',
    title: 'Embed Test',
    text: {
      schemaVersion: 1,
      id: 'embed-test',
      kind: 'block',
      plainText: '',
      content: {
        type: 'doc',
        content: [
          {
            type: 'webEmbed',
            attrs: {
              url: 'https://embed.example.test/page',
              title: 'External reference',
            },
          },
        ],
      },
    },
  };
  await page
    .locator(
      'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
    )
    .setInputFiles({
      name: 'Embed Test.verd-doc.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(native)),
    });
  await page
    .locator('.file-tree-name')
    .filter({ hasText: /^Embed Test$/ })
    .click();
  const pane = page.locator('.workspace-pane.is-active');
  await expect(pane.locator('iframe')).toHaveCount(0);
  await pane.getByRole('button', { name: '加载网页' }).click();
  await expect(pane.locator('iframe')).toHaveAttribute(
    'sandbox',
    'allow-scripts allow-forms allow-same-origin',
  );
  await expect(pane.frameLocator('iframe').locator('body')).toHaveAttribute(
    'data-isolated',
    'yes',
  );
  await expect(page.locator('body')).not.toHaveAttribute(
    'data-compromised',
    'yes',
  );
  await pane.getByRole('button', { name: '收起', exact: true }).click();
  await expect(pane.locator('iframe')).toHaveCount(0);
});

test('pasting a HTTPS URL offers a non-loading bookmark choice', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator(
      'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
    )
    .setInputFiles({
      name: 'Paste Note.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('Text'),
    });
  await page
    .locator('.file-tree-name')
    .filter({ hasText: /^Paste Note$/ })
    .click();
  const pane = page.locator('.workspace-pane.is-active');
  await pane.locator('.tiptap').evaluate((element) => {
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
  const choice = page.getByRole('dialog', { name: '插入网页', exact: true });
  await expect(choice).toBeVisible();
  await choice.getByLabel('标题', { exact: true }).fill('Saved reference');
  await choice.getByRole('button', { name: '书签卡片', exact: true }).click();
  await expect(
    pane.getByText('Saved reference', { exact: true }),
  ).toBeVisible();
  await expect(pane.locator('iframe')).toHaveCount(0);
});

test('new fold blocks stay open while editing their body', async ({ page }) => {
  await page.goto('/');
  await page
    .locator(
      'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
    )
    .setInputFiles({
      name: 'Folds.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(''),
    });
  await page
    .locator('.file-tree-name')
    .filter({ hasText: /^Folds$/ })
    .click();
  const editor = page.locator('.workspace-pane.is-active .tiptap');
  await editor.click();
  await page.keyboard.type('/');
  await page
    .getByRole('menu', { name: '插入内容', exact: true })
    .getByRole('button', { name: '折叠块', exact: true })
    .click();
  const details = editor.locator('[data-type=details]');
  await expect(details).toHaveClass(/is-open/);
  const body = details.locator('[data-type=detailsContent] p').first();
  await body.click();
  await page.keyboard.type('Folded body');
  await expect(details).toHaveClass(/is-open/);
  await expect(body).toHaveText('Folded body');
});

test('pastes Markdown as rich content, preserves HTML and supports explicit paste', async ({
  context,
  page,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page
    .locator(
      'input[accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"]',
    )
    .setInputFiles({
      name: 'Clipboard draft.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('Original paragraph\n'),
    });
  await page
    .locator('.file-tree-name')
    .filter({ hasText: /^Clipboard draft$/ })
    .click();
  const pane = page.locator('.workspace-pane.is-active');
  const editor = pane.locator('.tiptap');
  const paste = async (plain: string, html?: string) => {
    await editor.evaluate(
      (element, { plain, html }) => {
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', plain);
        if (html) clipboard.setData('text/html', html);
        element.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: clipboard,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      { plain, html },
    );
  };
  const append = async () => {
    await editor.press('ControlOrMeta+End');
    await editor.press('Enter');
  };
  await editor.click();
  await append();
  await paste('## Pasted heading\n\n- **List content**');
  await expect(
    editor.getByRole('heading', { name: 'Pasted heading' }),
  ).toBeVisible();
  await expect(editor.locator('li strong')).toHaveText('List content');
  await editor.press('ControlOrMeta+z');
  await expect(
    editor.getByRole('heading', { name: 'Pasted heading' }),
  ).toHaveCount(0);
  await expect(editor.locator('li')).toHaveCount(0);
  await expect(editor).toContainText('Original paragraph');

  await paste('## Do not parse', '<p><em>Rich from clipboard</em></p>');
  await expect(editor.locator('em')).toHaveText('Rich from clipboard');
  await expect(editor.getByRole('heading')).toHaveCount(0);

  await append();
  await page.keyboard.down('Shift');
  try {
    await paste('## Literal Markdown', '<h2>Rich heading</h2>');
  } finally {
    await page.keyboard.up('Shift');
  }
  await expect(
    editor.getByText('## Literal Markdown', { exact: true }),
  ).toBeVisible();
  await expect(editor.getByRole('heading')).toHaveCount(0);

  const pasteAsMarkdown = async () => {
    await pane.getByRole('button', { name: '文档', exact: true }).click();
    await page
      .getByRole('dialog', { name: '文档', exact: true })
      .getByRole('button', { name: '粘贴为 Markdown', exact: true })
      .click();
  };
  await append();
  await page.evaluate(() =>
    navigator.clipboard.writeText('## Explicit heading'),
  );
  await pasteAsMarkdown();
  await expect(
    editor.getByRole('heading', { name: 'Explicit heading' }),
  ).toBeVisible();

  await append();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'readText', {
      value: () => Promise.reject(new Error('Clipboard unavailable')),
      configurable: true,
    });
  });
  await pasteAsMarkdown();
  const fallback = page.getByRole('dialog', {
    name: '粘贴为 Markdown',
    exact: true,
  });
  await fallback
    .getByRole('textbox', { name: 'Markdown 源文' })
    .fill('## Manual heading');
  await fallback.getByRole('button', { name: '插入', exact: true }).click();
  await expect(fallback).toHaveCount(0);
  await expect(
    editor.getByRole('heading', { name: 'Manual heading' }),
  ).toBeVisible();
  await expect(pane.getByTestId('save-status')).toHaveAttribute(
    'data-save-state',
    'saved',
  );
  await page.reload();
  await page
    .locator('.file-tree-name')
    .filter({ hasText: /^Clipboard draft$/ })
    .click();
  await expect(
    editor.getByRole('heading', { name: 'Manual heading' }),
  ).toBeVisible();
});
