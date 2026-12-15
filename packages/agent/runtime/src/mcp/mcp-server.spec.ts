import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBlockText } from '@w-sue/board-common';
import { createDocumentFile } from '@w-sue/verd-board-workspace';
import { editWorkspaceLease } from '../node/authoring-lease';
import { createFsWorkspaceHost } from '../node/workspace-host-fs';
import { createVerdMcpServer } from './server';

const tempDirs: string[] = [];

async function seedWorkspace() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-mcp-test-'));
  tempDirs.push(root);
  const host = createFsWorkspaceHost({ defaultRoot: () => root });
  const handle = (await host.openWorkspace({ path: root }))!;
  const doc = {
    ...createDocumentFile('doc-spec', 'Spec'),
    text: {
      ...createBlockText('Initial architecture overview paragraph.'),
      id: 'doc-spec',
    },
  };
  await host.commit(handle, {
    transactionId: 'seed-mcp',
    writes: [
      {
        path: 'Spec.verd-doc.json',
        content: JSON.stringify(doc, null, 2),
        expectedVersion: null,
      },
      {
        path: 'README.md',
        content: '# Workspace Readme\n\nPlain markdown note.\n',
        expectedVersion: null,
      },
    ],
  });
  await host.closeWorkspace(handle);
  return root;
}

function parseToolJson(result: { content?: unknown[]; isError?: boolean }) {
  const first = (result.content ?? [])[0] as
    { type?: string; text?: string } | undefined;
  expect(first?.type).toBe('text');
  return JSON.parse(first?.text ?? '{}');
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('VerdBoard MCP Server', () => {
  it('exposes all 8 tools and 4 resources over InMemoryTransport with private leases and server-side plan cache', async () => {
    const root = await seedWorkspace();
    const { server, close } = createVerdMcpServer({ defaultWorkspace: root });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'verd-test-client', version: '1.0.0' });
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'verd_apply',
        'verd_comment',
        'verd_context',
        'verd_edit_lock',
        'verd_inspect',
        'verd_plan',
        'verd_preview',
        'verd_validate',
      ]);

      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri).sort()).toEqual([
        'verd://guide/authoring',
        'verd://patterns',
        'verd://rules',
        'verd://schema/operations',
      ]);
      const guide = await client.readResource({
        uri: 'verd://guide/authoring',
      });
      expect(guide.contents[0]).toMatchObject({
        uri: 'verd://guide/authoring',
      });

      const context = parseToolJson(
        await client.callTool({ name: 'verd_context', arguments: {} }),
      );
      expect(
        context.entries.some(
          (e: { fileId: string }) => e.fileId === 'doc-spec',
        ),
      ).toBe(true);

      const inspectedMd = parseToolJson(
        await client.callTool({
          name: 'verd_inspect',
          arguments: { query: 'README.md' },
        }),
      );
      expect(inspectedMd.entries[0].format).toBe('markdown');
      expect(inspectedMd.entries[0].markdown).toContain('Plain markdown note.');

      // Acquire edit lock — token MUST NEVER appear in the response!
      const lockRes = await client.callTool({
        name: 'verd_edit_lock',
        arguments: { action: 'acquire', ownerId: 'mcp-test-agent' },
      });
      const lockText = JSON.stringify(lockRes);
      expect(lockText).not.toContain('"token"');
      const lockJson = parseToolJson(lockRes);
      expect(lockJson.heldBySession).toBe(true);
      expect(lockJson.state.phase).toBe('active');

      // Plan a new document using server-side planId cache
      const planned = parseToolJson(
        await client.callTool({
          name: 'verd_plan',
          arguments: {
            operations: [
              {
                type: 'file.create',
                kind: 'document',
                id: 'mcp-doc-1',
                path: 'CreatedByMcp.verd-doc.json',
                title: 'Created By MCP',
              },
              {
                type: 'document.set',
                fileId: 'mcp-doc-1',
                markdown: '# Hello MCP\n\nGenerated via standard MCP tools.',
              },
            ],
          },
        }),
      );
      expect(planned.valid).toBe(true);
      expect(typeof planned.planId).toBe('string');

      // Validate overlaid plan via planId
      const validated = parseToolJson(
        await client.callTool({
          name: 'verd_validate',
          arguments: { planId: planned.planId },
        }),
      );
      expect(validated.diagnostics).toEqual([]);
      expect(validated.valid).toBe(true);

      // Apply via planId (using private server-held credential)
      const applied = parseToolJson(
        await client.callTool({
          name: 'verd_apply',
          arguments: { planId: planned.planId },
        }),
      );
      expect(applied.outcome).toBe('applied');

      // Comment create -> list -> reply -> set_status
      const createdComment = parseToolJson(
        await client.callTool({
          name: 'verd_comment',
          arguments: {
            action: 'create',
            fileId: 'doc-spec',
            anchor: { kind: 'file' },
            body: 'Clarify system boundaries here.',
          },
        }),
      );
      expect(createdComment.applied).toBe(true);

      const listed = parseToolJson(
        await client.callTool({
          name: 'verd_comment',
          arguments: { action: 'list', fileId: 'doc-spec' },
        }),
      );
      expect(listed.comments).toHaveLength(1);
      const commentId = listed.comments[0].id as string;

      const replied = parseToolJson(
        await client.callTool({
          name: 'verd_comment',
          arguments: {
            action: 'reply',
            fileId: 'doc-spec',
            commentId,
            body: 'Updated architecture details.',
          },
        }),
      );
      expect(replied.applied).toBe(true);

      const resolved = parseToolJson(
        await client.callTool({
          name: 'verd_comment',
          arguments: {
            action: 'set_status',
            fileId: 'doc-spec',
            commentId,
            status: 'resolved',
          },
        }),
      );
      expect(resolved.applied).toBe(true);

      // Release lock
      const released = parseToolJson(
        await client.callTool({
          name: 'verd_edit_lock',
          arguments: { action: 'release' },
        }),
      );
      expect(released.heldBySession).toBe(false);
      expect(released.state.phase).toBe('idle');
    } finally {
      await client.close();
      await close();
    }
  });

  it('runs over real stdio child process and releases held edit lock when client disconnects', async () => {
    const root = await seedWorkspace();
    const cliDist = fileURLToPath(
      new URL('../../dist/cli.js', import.meta.url),
    );
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliDist, 'mcp', '--workspace', root],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'verd-stdio-test', version: '1.0.0' });
    await client.connect(transport);
    try {
      const lock = parseToolJson(
        await client.callTool({
          name: 'verd_edit_lock',
          arguments: { action: 'acquire', ownerId: 'stdio-client' },
        }),
      );
      expect(lock.state.phase).toBe('active');
      expect(
        (await editWorkspaceLease(root, { type: 'status' })).state.phase,
      ).toBe('active');
    } finally {
      await client.close();
    }
    // Wait briefly for child process stdin close cleanup to release the lease.
    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const poll = async () => {
        const status = await editWorkspaceLease(root, { type: 'status' });
        if (status.state.phase === 'idle') {
          resolve();
          return;
        }
        if (Date.now() > deadline) {
          reject(
            new Error('Expected edit lease to auto-release on stdin close'),
          );
          return;
        }
        setTimeout(() => void poll(), 50);
      };
      void poll();
    });
  });
});
