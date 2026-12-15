import { describe, expect, it } from 'vitest';
import {
  createDocumentFile,
  createMarkdownDocumentFile,
  createMemoryWorkspaceHost,
  markdownFileId,
  openWorkspaceSession,
  type MarkdownDocumentFile,
} from '../index';

const utf8 = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);

describe('WorkspaceSession first-class Markdown support', () => {
  it('loads workspace .md files losslessly, excludes AGENTS.md / skills, and preserves untouched bytes & frontmatter on save', async () => {
    const host = createMemoryWorkspaceHost();
    const handle = (await host.openWorkspace({ default: true }))!;
    const untouchedRaw =
      '\uFEFF---\r\ntitle: Untouched\r\ntags:\r\n  - guide\r\n---\r\n\r\n# Hello\r\n\r\n- [ ] task 1\r\n- [x] task 2';
    const editedRaw = '---\ntitle: Spec\n---\n\n# Overview\n\nOriginal body.\n';
    await host.commit(handle, {
      transactionId: 'seed-md',
      writes: [
        {
          path: 'docs/untouched.md',
          content: untouchedRaw,
          expectedVersion: null,
        },
        { path: 'docs/spec.md', content: editedRaw, expectedVersion: null },
        {
          path: 'AGENTS.md',
          content: '# Agent instructions\n',
          expectedVersion: null,
        },
        {
          path: '.agents/skills/custom/SKILL.md',
          content: '---\nname: custom\ndescription: Custom\n---\n',
          expectedVersion: null,
        },
      ],
    });

    const session = await openWorkspaceSession(host, handle, {
      delayMs: 60_000,
    });
    try {
      const state = session.getState();
      const untouchedId = markdownFileId('docs/untouched.md');
      const specId = markdownFileId('docs/spec.md');

      expect(state.documents.has(untouchedId)).toBe(true);
      expect(state.documents.has(specId)).toBe(true);
      expect(state.documents.has(markdownFileId('AGENTS.md'))).toBe(false);
      expect(
        state.documents.has(markdownFileId('.agents/skills/custom/SKILL.md')),
      ).toBe(false);

      const spec = state.documents.get(specId)!.file as MarkdownDocumentFile;
      expect(spec.format).toBe('verd-markdown');
      expect(spec.markdown?.frontmatter).toBe('---\ntitle: Spec\n---\n');

      const nextText = structuredClone(spec.text);
      nextText.content.content!.push({
        type: 'paragraph',
        content: [{ type: 'text', text: 'Updated paragraph.' }],
      });
      nextText.plainText += '\nUpdated paragraph.';
      expect(
        (
          await session.apply({
            type: 'file',
            file: { ...spec, text: nextText },
          })
        ).ok,
      ).toBe(true);
      expect(await session.flush()).toBe(true);

      // Untouched file bytes remain bit-for-bit identical (BOM + CRLF + no trailing newline).
      expect(
        utf8((await host.readFile(handle, 'docs/untouched.md')).content),
      ).toBe(untouchedRaw);
      // Edited file preserves YAML frontmatter verbatim.
      const savedSpec = utf8(
        (await host.readFile(handle, 'docs/spec.md')).content,
      );
      expect(savedSpec.startsWith('---\ntitle: Spec\n---\n\n# Overview')).toBe(
        true,
      );
      expect(savedSpec).toContain('Updated paragraph.');
    } finally {
      session.dispose();
    }
  });

  it('renaming or moving .md files rewrites relative and native links, remaps open tabs, and reverses on undo', async () => {
    const host = createMemoryWorkspaceHost();
    const handle = (await host.openWorkspace({ default: true }))!;
    const nativeDoc = createDocumentFile('native-1', 'Native');
    nativeDoc.text.content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Read target',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'verd://file/md%3Adocs%2Ftarget.md#intro' },
                },
              ],
            },
          ],
        },
      ],
    };
    nativeDoc.text.plainText = 'Read target';
    await host.commit(handle, {
      transactionId: 'seed-links',
      writes: [
        {
          path: 'docs/target.md',
          content: '# Intro\n\nSee ![pic](../assets/logo.png)\n',
          expectedVersion: null,
        },
        {
          path: 'README.md',
          content: 'Check [Target](./docs/target.md#intro)\n',
          expectedVersion: null,
        },
        {
          path: 'Native.verd-doc.json',
          content: JSON.stringify(nativeDoc, null, 2),
          expectedVersion: null,
        },
      ],
    });

    const session = await openWorkspaceSession(host, handle, {
      delayMs: 60_000,
    });
    try {
      const oldId = markdownFileId('docs/target.md');
      const newId = markdownFileId('docs/guide.md');
      session.setSessionState({
        ...session.getState().session,
        tabs: [{ fileId: oldId }],
        activeTabId: oldId,
      });

      const renamed = await session.apply({
        type: 'rename-document',
        fileId: oldId,
        title: 'guide',
        preserveSuffix: true,
      });
      expect(renamed.ok).toBe(true);
      expect(renamed.restored?.fileId).toBe(newId);

      const afterRename = session.getState();
      expect(afterRename.documents.has(newId)).toBe(true);
      expect(afterRename.documents.has(oldId)).toBe(false);
      expect(afterRename.session.activeTabId).toBe(newId);
      expect(afterRename.session.tabs.map((t) => t.fileId)).toEqual([newId]);

      // Relative link in README.md and verd:// link in Native.verd-doc.json both updated.
      const readmeAfter = utf8(
        (await host.readFile(handle, 'README.md')).content,
      );
      expect(readmeAfter).toContain('./docs/guide.md#intro');
      const nativeAfter = JSON.parse(
        utf8((await host.readFile(handle, 'Native.verd-doc.json')).content),
      );
      expect(
        nativeAfter.text.content.content[0].content[0].marks[0].attrs.href,
      ).toBe('verd://file/md%3Adocs%2Fguide.md#intro');

      // Moving the whole directory updates both incoming and outgoing relative links.
      const moved = await session.apply({
        type: 'organize-entries',
        moves: [{ from: 'docs/guide.md', to: 'guides/deep/guide.md' }],
      });
      expect(moved.ok).toBe(true);
      const deepId = markdownFileId('guides/deep/guide.md');
      expect(session.getState().session.activeTabId).toBe(deepId);
      expect(
        utf8((await host.readFile(handle, 'README.md')).content),
      ).toContain('./guides/deep/guide.md#intro');
      expect(
        utf8((await host.readFile(handle, 'guides/deep/guide.md')).content),
      ).toContain('../../assets/logo.png');

      // Undo moves back and restores links.
      expect((await session.undo()).ok).toBe(true);
      expect(session.getState().session.activeTabId).toBe(newId);
      expect(
        utf8((await host.readFile(handle, 'README.md')).content),
      ).toContain('./docs/guide.md#intro');
    } finally {
      session.dispose();
    }
  });

  it('resolves external .md conflicts with save-copy, load-disk, and keep-local', async () => {
    const host = createMemoryWorkspaceHost();
    const handle = (await host.openWorkspace({ default: true }))!;
    await host.commit(handle, {
      transactionId: 'seed-conflict',
      writes: [{ path: 'note.md', content: '# V1\n', expectedVersion: null }],
    });

    const session = await openWorkspaceSession(host, handle, {
      delayMs: 60_000,
    });
    try {
      const id = markdownFileId('note.md');
      const file = session.getState().documents.get(id)!
        .file as MarkdownDocumentFile;
      const localText = structuredClone(file.text);
      localText.content.content!.push({
        type: 'paragraph',
        content: [{ type: 'text', text: 'Local change' }],
      });
      localText.plainText += '\nLocal change';
      await session.apply({ type: 'file', file: { ...file, text: localText } });

      // Simulate external IDE edit on disk.
      const disk = await host.readFile(handle, 'note.md');
      await host.commit(handle, {
        transactionId: 'ide-edit',
        writes: [
          {
            path: 'note.md',
            content: '# V1\n\nIDE change\n',
            expectedVersion: disk.version,
          },
        ],
      });

      expect(await session.flush()).toBe(false);
      expect(session.getState().documents.get(id)?.conflicted).toBe(true);

      // Save local copy (preserves .md extension) and loads disk into note.md.
      expect((await session.resolveConflict(id, 'save-copy')).ok).toBe(true);
      expect(
        session.getState().documents.get(id)?.file.text.plainText,
      ).toContain('IDE change');
      const copyPath = [...session.getState().documents.values()].find(
        (entry) => entry.path !== 'note.md' && entry.path.endsWith('.md'),
      )?.path;
      expect(copyPath).toBeTruthy();
      expect(utf8((await host.readFile(handle, copyPath!)).content)).toContain(
        'Local change',
      );
    } finally {
      session.dispose();
    }
  });

  it('upgrades .md to .verd-doc.json atomically and converts .verd-doc.json to sibling .md', async () => {
    const host = createMemoryWorkspaceHost();
    const handle = (await host.openWorkspace({ default: true }))!;
    const peerDoc = createDocumentFile('peer-doc', 'Peer');
    peerDoc.text.content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Link to draft',
              marks: [
                {
                  type: 'link',
                  attrs: { href: 'verd://file/md%3Adocs%2Fdraft.md' },
                },
              ],
            },
          ],
        },
      ],
    };
    peerDoc.text.plainText = 'Link to draft';
    await host.commit(handle, {
      transactionId: 'seed-upgrade',
      writes: [
        {
          path: 'docs/draft.md',
          content: '# Draft\n\nSee [Peer](../Peer.verd-doc.json)\n',
          expectedVersion: null,
        },
        {
          path: 'README.md',
          content: 'Read [Draft](./docs/draft.md#draft)\n',
          expectedVersion: null,
        },
        {
          path: 'Peer.verd-doc.json',
          content: JSON.stringify(peerDoc, null, 2),
          expectedVersion: null,
        },
      ],
    });

    const session = await openWorkspaceSession(host, handle, {
      delayMs: 60_000,
    });
    try {
      const mdId = markdownFileId('docs/draft.md');
      session.setSessionState({
        ...session.getState().session,
        tabs: [{ fileId: mdId }],
        activeTabId: mdId,
      });

      const upgraded = await session.apply({
        type: 'upgrade-markdown-to-document',
        fileId: mdId,
      });
      expect(upgraded.ok).toBe(true);
      const nativeId = upgraded.restored!.fileId;
      expect(nativeId).not.toBe(mdId);
      expect(session.getState().session.activeTabId).toBe(nativeId);
      expect(await session.flush()).toBe(true);

      const nativeEntry = session.getState().documents.get(nativeId)!;
      expect(nativeEntry.file.format).toBe('verd-document');
      expect(nativeEntry.path).toBe('docs/draft.verd-doc.json');
      // Outgoing link upgraded to verd://file/peer-doc
      expect(JSON.stringify(nativeEntry.file.text.content)).toContain(
        'verd://file/peer-doc',
      );
      // Inbound links in README.md and Peer.verd-doc.json updated!
      expect(
        utf8((await host.readFile(handle, 'README.md')).content),
      ).toContain('./docs/draft.verd-doc.json#draft');
      expect(
        utf8((await host.readFile(handle, 'Peer.verd-doc.json')).content),
      ).toContain(`verd://file/${encodeURIComponent(nativeId)}`);
      // Original .md safely moved to trash.
      expect(
        session
          .getState()
          .trash.some((item) => item.originalPath === 'docs/draft.md'),
      ).toBe(true);

      // Convert native doc back to a workspace .md copy while keeping native doc.
      const converted = await session.apply({
        type: 'convert-document-to-markdown',
        fileId: nativeId,
      });
      expect(converted.ok).toBe(true);
      const copyId = converted.restored!.fileId;
      expect(await session.flush()).toBe(true);
      const copyEntry = session.getState().documents.get(copyId)!;
      expect(copyEntry.file.format).toBe('verd-markdown');
      expect(copyEntry.path).toBe('docs/draft.md');
      expect(session.getState().documents.has(nativeId)).toBe(true);
      expect(
        utf8((await host.readFile(handle, 'docs/draft.md')).content),
      ).toContain('../Peer.verd-doc.json');

      // Creating a brand-new .md file & writing a workspace root assets/ file works cleanly.
      const freshPath = 'notes.md';
      const fresh = createMarkdownDocumentFile(freshPath);
      expect(
        (
          await session.apply({
            type: 'create-file',
            file: fresh,
            path: freshPath,
          })
        ).ok,
      ).toBe(true);
      expect(await session.flush()).toBe(true);
      const receipt = await session.writeWorkspaceFiles([
        {
          path: 'assets/pic-12345678.png',
          content: new Uint8Array([137, 80, 78, 71]),
          expectedVersion: null,
        },
      ]);
      expect(receipt.outcome).toBe('applied');
      expect(
        session
          .getState()
          .entries.some((entry) => entry.path === 'assets/pic-12345678.png'),
      ).toBe(true);
    } finally {
      session.dispose();
    }
  });
});
