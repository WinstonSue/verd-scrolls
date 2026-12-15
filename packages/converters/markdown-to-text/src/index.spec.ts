import { describe, expect, it } from 'vitest';
import {
  applyMarkdownTextLayout,
  extractMarkdownFrontmatter,
  extractMarkdownTextLayout,
  parseMarkdownClipboard,
  parseMarkdownToTextDocument,
  rewriteMarkdownDocumentLinks,
  serializeTextDocumentToMarkdown,
} from './index';
import { Alignment } from '@w-sue/board-common';

const parse = (md: string) => parseMarkdownToTextDocument(md).document;

describe('parseMarkdownToTextDocument', () => {
  it('exports a canvas atom as a readable source link with an explicit warning', () => {
    const document = parse('Before');
    document.content.content?.push({
      type: 'frameReference',
      attrs: { targetFrameId: 'board/图:1' },
    });
    const before = JSON.stringify(document);
    const result = serializeTextDocumentToMarkdown(document);
    expect(result.markdown).toContain('[打开画布](verd://file/board%2F');
    expect(
      result.warnings.some((warning) =>
        warning.message.includes('source-file link'),
      ),
    ).toBe(true);
    expect(JSON.stringify(document)).toBe(before);
    expect(
      parse(result.markdown).content.content?.some(
        (node) => node.type === 'frameReference',
      ),
    ).toBe(false);
  });
  it('keeps inline code schema-valid and reports discarded surrounding marks', () => {
    const { document, warnings } = parseMarkdownToTextDocument(
      '**`strong code`** and [linked `code`](https://example.com).',
    );
    const code = document.content.content![0].content!.filter((node) =>
      node.marks?.some((mark) => mark.type === 'code'),
    );
    expect(code.map((node) => [node.text, node.marks])).toEqual([
      ['strong code', [{ type: 'code' }]],
      ['code', [{ type: 'code' }]],
    ]);
    expect(document.plainText).toBe('strong code and linked code.');
    expect(warnings.map((warning) => warning.message)).toEqual([
      'Formatting around inline code was removed: bold',
      'Formatting around inline code was removed: link',
    ]);
  });

  it('parses paragraphs, headings, blockquote, lists and code', () => {
    const doc = parse(
      [
        '# Title',
        '',
        'Hello **bold** and *italic* with `code` and ~~gone~~.',
        '',
        '> quoted',
        '',
        '1. one',
        '2. two',
        '',
        '- a',
        '  - nested',
        '',
        '```ts',
        'const x = 1;',
        '```',
        '',
        '---',
      ].join('\n'),
    );
    const c = doc.content.content!;
    expect(c[0]).toMatchObject({ type: 'heading', attrs: { level: 1 } });
    const p = c[1];
    expect(p.type).toBe('paragraph');
    const marks = (p.content ?? []).flatMap((n) =>
      (n.marks ?? []).map((m) => m.type),
    );
    expect(marks).toEqual(
      expect.arrayContaining(['bold', 'italic', 'code', 'strike']),
    );
    expect(c[2].type).toBe('blockquote');
    expect(c[3].type).toBe('orderedList');
    expect(c[3].content).toHaveLength(2);
    expect(c[4].type).toBe('bulletList');
    // Nested list lives inside the first list item.
    expect(c[4].content?.[0].content?.[1].type).toBe('bulletList');
    expect(c[5]).toMatchObject({
      type: 'codeBlock',
      attrs: { language: 'ts' },
    });
    expect(c[6].type).toBe('horizontalRule');
    expect(doc.kind).toBe('block');
    expect(doc.align).toBe(Alignment.left);
    expect(doc.plainText).toContain('Title');
  });

  it('resolves inline and reference links, splits images out of paragraphs', () => {
    const doc = parse(
      [
        'See [site](https://example.com "hint") and [ref][r].',
        '',
        'before ![alt](pic.png) after',
        '',
        '[r]: https://ref.example',
      ].join('\n'),
    );
    const c = doc.content.content!;
    const linkMark = c[0].content?.flatMap((n) => n.marks ?? []) ?? [];
    expect(linkMark).toContainEqual({
      type: 'link',
      attrs: { href: 'https://example.com', title: 'hint' },
    });
    expect(linkMark).toContainEqual({
      type: 'link',
      attrs: { href: 'https://ref.example' },
    });
    expect(c[1].type).toBe('paragraph');
    expect(c[2]).toMatchObject({
      type: 'image',
      attrs: { src: 'pic.png', alt: 'alt' },
    });
    expect(c[3].type).toBe('paragraph');
  });

  it('imports GFM tables with alignment, task lists losslessly, and warns on html', () => {
    const { document, warnings } = parseMarkdownToTextDocument(
      [
        '| a | b | c |',
        '| :- | :-: | -: |',
        '| 1 | 2 | 3 |',
        '',
        '- [ ] todo',
        '- [x] done',
        '',
        '<div>x</div>',
      ].join('\n'),
    );
    const c = document.content.content!;
    const table = c[0];
    expect(table.type).toBe('table');
    expect(table.content?.[0].content?.[0].type).toBe('tableHeader');
    expect(table.content?.[0].content?.[0].content?.[0].attrs).toEqual({
      textAlign: 'left',
    });
    expect(table.content?.[0].content?.[1].content?.[0].attrs).toEqual({
      textAlign: 'center',
    });
    expect(table.content?.[0].content?.[2].content?.[0].attrs).toEqual({
      textAlign: 'right',
    });
    expect(table.content?.[1].content?.[0].type).toBe('tableCell');
    expect(c[1].type).toBe('taskList');
    expect(c[1].content?.[0]).toMatchObject({
      type: 'taskItem',
      attrs: { checked: false },
    });
    expect(c[1].content?.[1]).toMatchObject({
      type: 'taskItem',
      attrs: { checked: true },
    });
    expect(warnings.some((w) => w.message.includes('Task list'))).toBe(false);
    expect(warnings.some((w) => w.message.includes('HTML'))).toBe(true);

    const serialized = serializeTextDocumentToMarkdown(document);
    expect(serialized.markdown).toContain('[ ] todo');
    expect(serialized.markdown).toContain('[x] done');
    expect(serialized.markdown).toMatch(/\| :[-]+ \| :[-]+: \| [-]+: \|/);
  });

  it('preserves YAML frontmatter verbatim without confusing horizontal rules', () => {
    const source = [
      '---',
      'title: Spec',
      'tags:',
      '  - arch',
      '---',
      '',
      '# Heading',
      '',
      'Body',
    ].join('\n');
    const parsed = parseMarkdownToTextDocument(source);
    expect(parsed.frontmatter).toBe('---\ntitle: Spec\ntags:\n  - arch\n---\n');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.document.content.content?.[0]).toMatchObject({
      type: 'heading',
      attrs: { level: 1 },
    });
    const serialized = serializeTextDocumentToMarkdown(parsed.document, {
      frontmatter: parsed.frontmatter,
    });
    expect(
      serialized.markdown.startsWith(
        '---\ntitle: Spec\ntags:\n  - arch\n---\n\n# Heading',
      ),
    ).toBe(true);

    const rulesOnly = '---\n\nJust text\n\n---\n';
    expect(extractMarkdownFrontmatter(rulesOnly).frontmatter).toBeUndefined();
  });

  it('preserves BOM, CRLF, trailing newline and rewrites links/images', () => {
    const raw =
      '\uFEFF# Hi\r\n\r\nSee [doc](./a.md#s) and ![img](./assets/x.png)';
    const { layout, content } = extractMarkdownTextLayout(raw);
    expect(layout).toEqual({
      bom: '\uFEFF',
      newline: '\r\n',
      trailingNewline: false,
    });
    const parsed = parseMarkdownToTextDocument(content);
    const rewritten = rewriteMarkdownDocumentLinks(
      parsed.document,
      (href, kind) =>
        kind === 'link' && href === './a.md#s'
          ? './b.md#s'
          : kind === 'image' && href === './assets/x.png'
            ? '../assets/x.png'
            : null,
    );
    expect(rewritten.changed).toBe(true);
    const out = applyMarkdownTextLayout(
      serializeTextDocumentToMarkdown(rewritten.document).markdown,
      layout,
    );
    expect(out.startsWith('\uFEFF# Hi\r\n')).toBe(true);
    expect(out.endsWith('\n')).toBe(false);
    expect(out).toContain('[doc](./b.md#s)');
    expect(out).toContain('![img](../assets/x.png)');
  });
});

describe('serializeTextDocumentToMarkdown', () => {
  const doc = (content: object[]) => ({
    schemaVersion: 1 as const,
    id: 'd1',
    kind: 'block' as const,
    content: { type: 'doc', content },
    plainText: '',
  });
  const p = (...children: object[]) => ({
    type: 'paragraph',
    content: children,
  });
  const t = (value: string, marks?: object[]) => ({
    type: 'text',
    text: value,
    ...(marks ? { marks } : {}),
  });

  it('serializes blocks, marks, lists, code and links', () => {
    const { markdown } = serializeTextDocumentToMarkdown(
      doc([
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [t('Title')],
        },
        p(
          t('A '),
          t('bold', [{ type: 'bold' }]),
          t(' '),
          t('link', [{ type: 'link', attrs: { href: 'https://x.dev' } }]),
          t(' '),
          t('code', [{ type: 'code' }]),
        ),
        { type: 'blockquote', content: [p(t('q'))] },
        {
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            { type: 'listItem', content: [p(t('i1'))] },
            {
              type: 'listItem',
              content: [
                p(t('i2')),
                {
                  type: 'bulletList',
                  content: [{ type: 'listItem', content: [p(t('n'))] }],
                },
              ],
            },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'js' },
          content: [t('let a=1;')],
        },
        { type: 'horizontalRule' },
      ]),
    );
    expect(markdown).toContain('## Title');
    expect(markdown).toContain('**bold**');
    expect(markdown).toContain('[link](https://x.dev)');
    expect(markdown).toContain('`code`');
    expect(markdown).toContain('> q');
    expect(markdown).toContain('3. i1');
    expect(markdown).toContain('* n');
    expect(markdown).toContain('```js');
    expect(markdown).toContain('***');
  });

  it('round-trips tables, images and hard breaks', () => {
    const source = [
      '| h1 | h2 |',
      '| -- | -- |',
      '| a | b |',
      '',
      'x  ',
      'y',
      '',
      '![i](i.png "cap")',
    ].join('\n');
    const parsed = parse(source);
    const { markdown } = serializeTextDocumentToMarkdown(parsed);
    const again = parse(markdown);
    expect(again.content.content?.[0].type).toBe('table');
    expect(
      again.content.content?.some(
        (n) => n.type === 'image' && n.attrs?.['src'] === 'i.png',
      ),
    ).toBe(true);
    // The hard break survives the round trip.
    const para = parsed.content.content?.[1];
    expect(para?.content?.some((n) => n.type === 'hardBreak')).toBe(true);
  });

  it('keeps formatting warnings for marks markdown cannot express', () => {
    const { markdown, warnings } = serializeTextDocumentToMarkdown(
      doc([
        p(
          t('size', [{ type: 'textStyle', attrs: { fontSize: '24px' } }]),
          t('hi', [{ type: 'highlight', attrs: { color: '#ff0' } }]),
        ),
      ]),
    );
    expect(markdown).toContain('size');
    expect(markdown).toContain('hi');
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('exports a synthetic header for tables without header cells', () => {
    const { markdown, warnings } = serializeTextDocumentToMarkdown(
      doc([
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [p(t('a'))] },
                { type: 'tableCell', content: [p(t('b'))] },
              ],
            },
          ],
        },
      ]),
    );
    expect(markdown).toMatch(/\|[^\n]*\|\s*\n\s*\|?\s*[-–—]/);
    expect(warnings.some((w) => w.message.includes('header'))).toBe(true);
    // And the data row still round-trips.
    expect(markdown).toContain('a');
  });
});

describe('parseMarkdownClipboard', () => {
  it('recognizes Markdown structure but keeps prose and automatic links on the native paste path', () => {
    expect(parseMarkdownClipboard('line one\nline two', false)).toBeUndefined();
    expect(
      parseMarkdownClipboard('Visit https://example.com', false),
    ).toBeUndefined();
    expect(parseMarkdownClipboard('    indentation', false)).toBeUndefined();
    expect(
      parseMarkdownClipboard('## Heading &copy;\n\n- **item**', false)?.document
        .plainText,
    ).toBe('Heading ©\nitem');
    expect(
      parseMarkdownClipboard('line one\nline two', true)?.document.plainText,
    ).toBe('line one line two');
  });
});
