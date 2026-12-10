import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  patterns,
  patternWorkspaceUrl,
  patternRules,
  loadPatternGuide,
  loadPatternGuides,
} from '@w-sue/verd-board-agent-patterns/agent';
import {
  createDocumentFile,
  validateNativeWorkspace,
  WORKSPACE_RULES,
  type DocumentFileV1,
} from '@w-sue/verd-board-workspace';
import { readNativeSnapshot } from './node/workspace-lock';
import { initializePatternWorkspace } from './node/test-workspace-init';
import { runCli } from './cli';
import { prepareAuthoringBatch, describeAuthoring } from './authoring';
import { applyPreparedBatch as applyBatch } from './apply';
import { editWorkspaceLease } from './node/authoring-lease';
import type { WorkspaceEditCredential } from '@w-sue/verd-board-workspace';
import type { PreparedBatch } from './types';
import { runOperations } from './operations';
import type { AuthoringOperation } from './types';
import { parseOperations } from './schema';

function expectDirectionWarnings(
  diagnostics: ReturnType<typeof validateNativeWorkspace>,
  count: number,
) {
  expect(diagnostics).toHaveLength(count);
  expect(
    diagnostics.every(
      (issue) =>
        issue.code === 'workflow.port-direction' &&
        issue.severity === 'warning',
    ),
  ).toBe(true);
}
const temporary: string[] = [];
const leases = new Map<string, WorkspaceEditCredential>();
const applyPreparedBatch = (root: string, plan: PreparedBatch) =>
  applyBatch(root, plan, leases.get(root));
async function workspace() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-agent-test-'));
  temporary.push(root);
  const { credential } = await editWorkspaceLease(root, {
    type: 'acquire',
    ownerId: 'authoring-test',
  });
  if (!credential) throw new Error('Missing test lease');
  leases.set(root, credential);
  return root;
}
afterEach(async () => {
  await Promise.all(
    [...leases].map(([root, credential]) =>
      editWorkspaceLease(root, { type: 'release', credential }),
    ),
  );
  leases.clear();
  await Promise.all(
    temporary.splice(0).map((p) => fs.rm(p, { recursive: true, force: true })),
  );
});
describe('agent patterns and real authoring contracts', () => {
  it('keeps an acquired credential out of CLI output when a private output file is requested', async () => {
    const parent = await fs.mkdtemp(
      path.join(os.tmpdir(), 'verd-cli-credential-'),
    );
    temporary.push(parent);
    const root = path.join(parent, 'workspace');
    const credentialFile = path.join(parent, 'credential.json');
    await fs.mkdir(root);
    const acquired = await runCli([
      'edit-lock',
      'acquire',
      '--workspace',
      root,
      '--owner',
      'cli-test',
      '--out',
      credentialFile,
    ]);
    try {
      const saved = JSON.parse(await fs.readFile(credentialFile, 'utf8')) as {
        credential: WorkspaceEditCredential;
      };
      expect(saved.credential.token).toEqual(expect.any(String));
      expect(acquired.result).toMatchObject({
        state: { phase: 'active' },
        credentialFile,
      });
      expect(acquired.result).not.toHaveProperty('credential');
      expect(JSON.stringify(acquired.result)).not.toContain(
        saved.credential.token,
      );
      const expiry = (await editWorkspaceLease(root, { type: 'status' })).state
        .expiresAt;
      if (typeof expiry !== 'number') throw new Error('Missing lease deadline');
      // Advance beyond the acquisition timestamp so an implicit renewal cannot
      // accidentally have the same millisecond deadline as the original lease.
      await new Promise((resolve) => setTimeout(resolve, 20));
      const operationsPath = path.join(parent, 'operations.json');
      const planPath = path.join(parent, 'plan.json');
      await fs.writeFile(
        operationsPath,
        JSON.stringify([
          {
            type: 'file.create',
            kind: 'document',
            id: 'lease-deadline',
            title: 'Lease deadline',
            path: 'deadline.verd-doc.json',
          },
        ]),
      );
      await runCli([
        'plan',
        '--workspace',
        root,
        '--input',
        operationsPath,
        '--out',
        planPath,
        '--lease',
        credentialFile,
      ]);
      expect(
        (await editWorkspaceLease(root, { type: 'status' })).state.expiresAt,
      ).toBe(expiry);
      await runCli([
        'apply',
        '--workspace',
        root,
        '--plan',
        planPath,
        '--lease',
        credentialFile,
      ]);
      expect(
        (await editWorkspaceLease(root, { type: 'status' })).state.expiresAt,
      ).toBe(expiry);
      const renewed = await runCli([
        'edit-lock',
        'renew',
        '--workspace',
        root,
        '--lease',
        credentialFile,
      ]);
      expect(renewed.result).toMatchObject({ state: { phase: 'active' } });
      expect(
        (await editWorkspaceLease(root, { type: 'status' })).state.expiresAt,
      ).toBeGreaterThan(expiry);
      expect(
        (
          await runCli([
            'edit-lock',
            'renew',
            '--workspace',
            root,
            '--lease',
            credentialFile,
          ])
        ).result,
      ).toMatchObject({ state: { phase: 'active' } });
    } finally {
      await runCli([
        'edit-lock',
        'release',
        '--workspace',
        root,
        '--lease',
        credentialFile,
      ]);
    }
    const raw = await runCli([
      'edit-lock',
      'acquire',
      '--workspace',
      root,
      '--owner',
      'machine-caller',
    ]);
    const credential = (raw.result as { credential: WorkspaceEditCredential })
      .credential;
    try {
      expect(credential.token).toEqual(expect.any(String));
    } finally {
      await editWorkspaceLease(root, { type: 'release', credential });
    }
  });
  it('edits legacy canvas files without changing their suffix', async () => {
    const root = await workspace();
    const original = runOperations(
      [],
      [
        {
          type: 'file.create',
          kind: 'whiteboard',
          id: 'legacy',
          title: 'Legacy',
          path: 'old.verd.json',
        },
      ],
    ).entries[0];
    await fs.writeFile(
      path.join(root, original.path),
      JSON.stringify(original.file),
    );
    if (original.file.format !== 'verd-frame')
      throw new Error('Expected canvas');
    const file = {
      ...original.file,
      frame: { ...original.file.frame, name: 'Edited' },
    };
    const plan = await prepareAuthoringBatch(await readNativeSnapshot(root), [
      { type: 'file.replace', fileId: 'legacy', file },
    ]);
    expect((await applyPreparedBatch(root, plan)).outcome).toBe('applied');
    const saved = await readNativeSnapshot(root);
    expect(saved.entries[0].path).toBe('old.verd.json');
    expect((saved.entries[0].file as typeof file).frame.name).toBe('Edited');
  });

  it('inspects the exact saved node from an older owner link and rejects duplicate identities', async () => {
    const root = await workspace();
    const id = 'node/with~escaped';
    const board = (frameId: string, hasNode: boolean) => ({
      format: 'verd-frame',
      version: 2,
      frame: {
        id: frameId,
        cellType: 'frame',
        kind: 'frame',
        geometry: { x: 0, y: 0, width: 100, height: 100 },
        children: hasNode ? [id] : [],
        groups: [],
      },
      cells: hasNode
        ? {
            [id]: {
              id,
              kind: 'geometry',
              cellType: 'node',
              geometry: { x: 5, y: 10, width: 40, height: 20 },
              content: { label: 'Saved label' },
            },
          }
        : {},
    });
    const original = path.join(root, 'old.verd');
    const current = path.join(root, 'current.verd');
    await fs.writeFile(original, JSON.stringify(board('old', false)));
    await fs.writeFile(current, JSON.stringify(board('current', true)));
    const inspect = (target: string) =>
      runCli(['inspect', target, '--workspace', root, '--json']);
    const href = 'verd://file/old#' + encodeURIComponent('cell:' + id);
    expect((await inspect(href)).result).toEqual({
      fileId: 'current',
      path: 'current.verd',
      fileVersion: expect.stringMatching(/^sha256-/),
      pointer: '/cells/node~1with~0escaped',
      node: board('current', true).cells[id],
    });
    expect(
      (await inspect('verd://file/current#cell%3Acurrent')).result,
    ).toMatchObject({ pointer: '/frame', node: { id: 'current' } });
    expect((await inspect('current.verd')).result).toMatchObject({
      entries: [{ fileId: 'current' }],
    });
    await fs.writeFile(original, JSON.stringify(board('old', true)));
    expect(await inspect(href)).toMatchObject({
      exitCode: 2,
      result: { code: 'ambiguous-cell' },
    });
    await fs.writeFile(original, JSON.stringify(board('old', false)));
    await fs.unlink(current);
    expect(await inspect(href)).toMatchObject({
      exitCode: 2,
      result: { code: 'missing-cell' },
    });
  });

  it('uses its published operation schema for nested input checks', () => {
    expect(() =>
      parseOperations([
        {
          type: 'file.create',
          kind: 'invented',
          title: 'X',
          path: 'x.verd',
        },
      ]),
    ).toThrow();
    expect(() =>
      parseOperations([{ type: 'element.remove', fileId: 'x', ids: [null] }]),
    ).toThrow();
    expect(() =>
      parseOperations([
        {
          type: 'table.track',
          fileId: 'x',
          id: 'table',
          axis: 'diagonal',
          action: 'insert',
          index: 0,
        },
      ]),
    ).toThrow();
  });
  it('uses semantic builders for whiteboard, mind, architecture, and UML updates', () => {
    const ops: AuthoringOperation[] = [
      {
        type: 'file.create',
        kind: 'whiteboard',
        id: 'board',
        title: 'Board',
        path: 'board.verd',
      },
      {
        type: 'node.upsert',
        fileId: 'board',
        id: 'text',
        kind: 'text',
        label: 'Text',
      },
      { type: 'node.upsert', fileId: 'board', id: 'table', kind: 'table' },
      {
        type: 'table.track',
        fileId: 'board',
        id: 'table',
        axis: 'row',
        action: 'insert',
        index: 1,
      },
      {
        type: 'table.merge',
        fileId: 'board',
        id: 'table',
        range: { top: 0, left: 0, bottom: 0, right: 1 },
      },
      {
        type: 'file.create',
        kind: 'mind',
        id: 'mind',
        title: 'Mind',
        path: 'mind.verd',
      },
      { type: 'node.upsert', fileId: 'mind', id: 'topic', kind: 'mind-child' },
      { type: 'node.upsert', fileId: 'mind', id: 'topic2', kind: 'mind-child' },
      {
        type: 'relation.move',
        fileId: 'mind',
        id: 'topic2',
        parentId: 'topic',
      },
      {
        type: 'file.create',
        kind: 'architecture',
        id: 'arch',
        title: 'Architecture',
        path: 'arch.verd',
      },
      {
        type: 'node.upsert',
        fileId: 'arch',
        id: 'layer',
        kind: 'architecture-layer',
      },
      {
        type: 'node.upsert',
        fileId: 'arch',
        id: 'module',
        kind: 'architecture-module',
      },
      {
        type: 'relation.move',
        fileId: 'arch',
        id: 'module',
        parentId: 'layer',
      },
      {
        type: 'architecture.reorder',
        fileId: 'arch',
        ids: ['layer', 'arch:root'],
      },
      {
        type: 'file.create',
        kind: 'uml-class',
        id: 'class',
        title: 'Classes',
        path: 'class.verd',
      },
      { type: 'node.upsert', fileId: 'class', id: 'one', kind: 'uml-class' },
      {
        type: 'node.upsert',
        fileId: 'class',
        id: 'two',
        kind: 'uml-class',
        data: { classifier: 'interface' },
      },
      {
        type: 'edge.upsert',
        fileId: 'class',
        id: 'relation',
        sourceId: 'one',
        targetId: 'two',
        relation: 'realization',
      },
      {
        type: 'file.create',
        kind: 'uml-sequence',
        id: 'sequence',
        title: 'Sequence',
        path: 'sequence.verd',
      },
      {
        type: 'node.upsert',
        fileId: 'sequence',
        id: 'user',
        kind: 'uml-participant',
      },
      {
        type: 'node.upsert',
        fileId: 'sequence',
        id: 'service',
        kind: 'uml-participant',
      },
      {
        type: 'edge.upsert',
        fileId: 'sequence',
        id: 'request',
        sourceId: 'user',
        targetId: 'service',
      },
      {
        type: 'edge.upsert',
        fileId: 'sequence',
        id: 'response',
        sourceId: 'service',
        targetId: 'user',
        messageKind: 'return',
      },
      {
        type: 'sequence.activation',
        fileId: 'sequence',
        participantId: 'service',
        startId: 'request',
        endId: 'response',
      },
    ];
    const created = runOperations([], ops).entries;
    expect(validateNativeWorkspace(created)).toEqual([]);
    const edited = runOperations(created, [
      {
        type: 'edge.upsert',
        fileId: 'sequence',
        id: 'request',
        sourceId: 'user',
        targetId: 'service',
        messageKind: 'async',
      },
      {
        type: 'edge.upsert',
        fileId: 'class',
        id: 'relation',
        sourceId: 'one',
        targetId: 'two',
        sourcePort: 'bottom',
        targetPort: 'top',
      },
    ]).entries;
    const sequence = edited.find(
      (e) => e.file.format === 'verd-frame' && e.file.frame.id === 'sequence',
    )!.file;
    if (sequence.format !== 'verd-frame') throw new Error('Expected sequence');
    expect(
      (sequence.cells.request as { data: { messageKind: string } }).data
        .messageKind,
    ).toBe('async');
    const diagram = edited.find(
      (e) => e.file.format === 'verd-frame' && e.file.frame.id === 'class',
    )!.file;
    if (diagram.format !== 'verd-frame') throw new Error('Expected class');
    expect(
      (diagram.cells.relation as { source: { portId: string } }).source.portId,
    ).toBe('bottom');
    expect(validateNativeWorkspace(edited)).toEqual([]);
  });
  it('imports Markdown and Mermaid using the canonical converters', async () => {
    const root = await workspace();
    const plan = await prepareAuthoringBatch(await readNativeSnapshot(root), [
      {
        type: 'file.create',
        kind: 'document',
        id: 'doc',
        title: 'Doc',
        path: 'doc.verd-doc.json',
      },
      {
        type: 'document.set',
        fileId: 'doc',
        markdown: '# Title\n\n**Important** text.',
      },
      {
        type: 'mermaid.import',
        scene: 'workflow',
        source: 'flowchart TD\n A[Start] --> B[Task]',
        path: 'flow.verd',
      },
      {
        type: 'mermaid.import',
        scene: 'architecture',
        source: 'flowchart LR\n A[Client] --> B[Service]',
        path: 'arch.verd',
      },
      {
        type: 'mermaid.import',
        scene: 'uml-class',
        source:
          'classDiagram\n class Order\n class Repository\n Order --> Repository',
        path: 'class.verd',
      },
      {
        type: 'mermaid.import',
        scene: 'uml-sequence',
        source:
          'sequenceDiagram\n participant User\n participant Service\n User->>Service: request()',
        path: 'sequence.verd',
      },
    ]);
    expect(plan.diagnostics).toEqual([]);
  });
  it('repairs an isolated invalid runtime file while preserving its old bytes in trash', async () => {
    const root = await workspace();
    const original = runOperations(
      [],
      [
        {
          type: 'file.create',
          kind: 'workflow',
          id: 'flow',
          title: 'Flow',
          path: 'flow.verd',
        },
        {
          type: 'node.upsert',
          fileId: 'flow',
          id: 'task',
          kind: 'workflow-task',
        },
      ],
    ).entries[0];
    const broken = structuredClone(original.file);
    if (broken.format !== 'verd-frame') throw new Error('Expected frame');
    (
      broken.cells['flow:root'] as { data: { memberIds: string[] } }
    ).data.memberIds = [];
    const bytes = JSON.stringify(broken);
    await fs.writeFile(path.join(root, original.path), bytes);
    const plan = await prepareAuthoringBatch(await readNativeSnapshot(root), [
      { type: 'file.replace', fileId: 'flow', file: original.file },
    ]);
    expect(plan.diagnostics).toEqual([]);
    expect((await applyPreparedBatch(root, plan)).outcome).toBe('applied');
    expect(
      validateNativeWorkspace((await readNativeSnapshot(root)).entries),
    ).toEqual([]);
    const trash = await fs.readdir(path.join(root, '.verdscrolls/trash'));
    expect(trash.length).toBeGreaterThan(0);
  });
  it('ships a native template closure and explanations for actual rule IDs', async () => {
    const snapshot = await readNativeSnapshot(
      fileURLToPath(patternWorkspaceUrl),
    );
    expectDirectionWarnings(validateNativeWorkspace(snapshot.entries), 12);
    expect(snapshot.entries.map((entry) => entry.path).sort()).toEqual(
      [...new Set(patterns.flatMap((pattern) => pattern.templatePaths))].sort(),
    );
    expect(patterns).toHaveLength(13);
    expect(patterns.map((pattern) => pattern.id)).toEqual(
      expect.arrayContaining([
        'technical-proposal',
        'adr',
        'system-design',
        'requirements',
      ]),
    );
    expect(patternRules.map((rule) => rule.id).sort()).toEqual(
      Object.keys(WORKSPACE_RULES).sort(),
    );
    for (const pattern of patterns) {
      expect(pattern.ruleIds.every((id) => id in WORKSPACE_RULES)).toBe(true);
      const plan = await prepareAuthoringBatch(
        await readNativeSnapshot(await workspace()),
        [
          {
            type: 'pattern.instantiate',
            patternId: pattern.id,
            parameters: { title: 'Custom title' },
          },
        ],
      );
      const count =
        pattern.id === 'workflow-process'
          ? 3
          : pattern.id === 'multi-system'
            ? 9
            : 0;
      expectDirectionWarnings(plan.diagnostics, count);
      expect(plan.files.length).toBe(pattern.templatePaths.length);
      expectDirectionWarnings(validateNativeWorkspace(plan.files), count);
      expect(
        plan.files.some((e) =>
          e.file.format === 'verd-document'
            ? e.file.title === 'Custom title'
            : e.file.frame.name === 'Custom title',
        ),
      ).toBe(true);
    }
  });
  it('discovers Markdown rules independently from the native template workspace', async () => {
    const common = await loadPatternGuides();
    for (const guide of common) {
      expect(guide.path).toMatch(/\.md$/);
      expect(guide.source).toBe(
        await fs.readFile(new URL(guide.path, patternWorkspaceUrl), 'utf8'),
      );
    }
    for (const id of [
      'rich-document',
      'technical-proposal',
      'adr',
      'system-design',
      'requirements',
    ]) {
      const pattern = patterns.find((pattern) => pattern.id === id)!;
      const guide = await loadPatternGuide(id);
      expect(pattern.guidePath).toBe(
        'skills/verd-rich-document/references/guide.md',
      );
      expect(guide.source).toBe(
        (await loadPatternGuide('rich-document')).source,
      );
      expect(pattern.ruleIds).toEqual(
        expect.arrayContaining([
          'document.identity',
          'text.schema',
          'text.cache',
          'reference.invalid',
          'link.file',
          'link.heading',
        ]),
      );
      expect(pattern.ruleIds).not.toContain('frame.invalid');
      expect(pattern.ruleIds).not.toContain('organization.invalid');
    }
  });
  it('seeds once, preserves edited copies and refuses explicit replacement', async () => {
    const root = await workspace(),
      target = path.join(root, 'patterns');
    expect((await initializePatternWorkspace(target)).created).toBe(true);
    const file = path.join(target, '范式导航.verd-doc.json');
    await fs.writeFile(file, 'user edit');
    expect(
      (await initializePatternWorkspace(target, { preserveExisting: true }))
        .created,
    ).toBe(false);
    expect(await fs.readFile(file, 'utf8')).toBe('user edit');
    await expect(initializePatternWorkspace(target)).rejects.toThrow(
      'TARGET_EXISTS',
    );
    const failed = path.join(root, 'failed');
    await expect(
      initializePatternWorkspace(failed, {
        source: path.join(root, 'missing'),
      }),
    ).rejects.toThrow();
    expect(await fs.readdir(root)).not.toContain('failed');
    expect((await fs.readdir(root)).some((p) => p.includes('.seed-'))).toBe(
      false,
    );
  });
  it('preserves rich marks while editing selected document blocks, deriving the cache', async () => {
    const doc = createDocumentFile('doc', 'Doc');
    doc.text.content.content = [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Keep', marks: [{ type: 'bold' }] }],
      },
    ];
    doc.text.plainText = 'Keep';
    const { entries } = runOperations(
      [{ path: 'doc.verd-doc.json', file: doc }],
      [
        {
          type: 'document.splice',
          fileId: 'doc',
          index: 1,
          blocks: [
            { type: 'paragraph', content: [{ type: 'text', text: 'New' }] },
          ],
        },
      ],
    );
    const edited = entries[0].file as DocumentFileV1;
    expect(edited.text.content.content![0]).toEqual(
      doc.text.content.content![0],
    );
    expect(edited.text.plainText).toBe('Keep\nNew');
    expect(validateNativeWorkspace(entries)).toEqual([]);
  });
  it('creates and saves every content type together, then confirms the same transaction', async () => {
    const root = await workspace();
    const operations: AuthoringOperation[] = [
      'document',
      'whiteboard',
      'mind',
      'workflow',
      'architecture',
      'uml-class',
      'uml-sequence',
    ].map((kind, i) => ({
      type: 'file.create',
      kind: kind as never,
      id: 'file-' + i,
      title: kind,
      path: `${kind}${kind === 'document' ? '.verd-doc.json' : '.verd'}`,
    }));
    const plan = await prepareAuthoringBatch(
      await readNativeSnapshot(root),
      operations,
    );
    expect(plan.diagnostics).toEqual([]);
    expect((await applyPreparedBatch(root, plan)).outcome).toBe('applied');
    expect((await applyPreparedBatch(root, plan)).transactionId).toBe(
      plan.transactionId,
    );
    const saved = await readNativeSnapshot(root);
    expect(saved.entries).toHaveLength(7);
    expect(validateNativeWorkspace(saved.entries)).toEqual([]);
  });
  it('rejects a stale cross-file snapshot and edited prepared contents', async () => {
    const root = await workspace(),
      snapshot = await readNativeSnapshot(root);
    const a = await prepareAuthoringBatch(snapshot, [
      {
        type: 'file.create',
        kind: 'document',
        title: 'A',
        path: 'A.verd-doc.json',
      },
    ]);
    const b = await prepareAuthoringBatch(snapshot, [
      {
        type: 'file.create',
        kind: 'document',
        title: 'B',
        path: 'B.verd-doc.json',
      },
    ]);
    await applyPreparedBatch(root, a);
    await expect(applyPreparedBatch(root, b)).rejects.toThrow(
      'VERSION_CONFLICT',
    );
    const edited = structuredClone(a);
    edited.files[0].path = 'different.verd-doc.json';
    await expect(applyPreparedBatch(root, edited)).rejects.toThrow(
      'INVALID_PLAN',
    );
    expect((await readNativeSnapshot(root)).entries).toHaveLength(1);
  });
  it('builds workflow ownership and ports and rejects edges into the start', async () => {
    const create: AuthoringOperation[] = [
      {
        type: 'file.create',
        kind: 'workflow',
        id: 'flow',
        title: 'Flow',
        path: 'flow.verd',
      },
      {
        type: 'node.upsert',
        fileId: 'flow',
        id: 'task',
        kind: 'workflow-task',
        label: 'Task',
      },
    ];
    const initial = runOperations([], create).entries;
    const file = initial[0].file;
    if (file.format !== 'verd-frame') throw new Error('Expected frame');
    const start = Object.values(file.cells).find(
      (c) => c.kind === 'workflow-start',
    )!;
    expect(() =>
      runOperations(initial, [
        {
          type: 'edge.upsert',
          fileId: 'flow',
          sourceId: 'task',
          targetId: start.id,
        },
      ]),
    ).toThrow();
    const linked = runOperations(initial, [
      {
        type: 'edge.upsert',
        fileId: 'flow',
        sourceId: start.id,
        targetId: 'task',
      },
    ]);
    expect(validateNativeWorkspace(linked.entries)).toEqual([]);
    const bad = structuredClone(linked.entries);
    const f = bad[0].file;
    if (f.format !== 'verd-frame') return;
    (f.cells[start.id] as { data: { memberIds: string[] } }).data.memberIds =
      [];
    expect(
      validateNativeWorkspace(bad).some(
        (d) => d.code === 'frame.invalid' && d.cellId === 'task',
      ),
    ).toBe(true);
  });
  it('supports supported missing-reference placeholders in the runtime profile only', () => {
    const { entries } = runOperations(
      [],
      [
        {
          type: 'file.create',
          kind: 'whiteboard',
          id: 'canvas',
          title: 'Canvas',
          path: 'canvas.verd',
        },
        {
          type: 'reference.upsert',
          fileId: 'canvas',
          targetId: 'missing',
          targetKind: 'document',
        },
      ],
    );
    expect(validateNativeWorkspace(entries, { profile: 'runtime' })).toEqual(
      [],
    );
    expect(
      validateNativeWorkspace(entries).some(
        (d) => d.code === 'reference.invalid',
      ),
    ).toBe(true);
    expect(describeAuthoring().cellKinds).toContain('workflow-start');
  });
});
