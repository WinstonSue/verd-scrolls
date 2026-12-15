#!/usr/bin/env node
import { createFsWorkspaceHost } from './node/workspace-host-fs';
import * as fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  patterns,
  patternRules,
  patternWorkspaceUrl,
  commonSkillPath,
} from '@sue/verd-board-agent-patterns/agent';
import {
  isWorkspaceFile,
  isFrameFileV2,
  cellOwnerIndex,
  storeAttachment,
  openWorkspaceSession,
  workspaceFileId,
  validateNativeWorkspace,
  WORKSPACE_RULES,
  type WorkspaceEditCredential,
  type WorkspaceEditLockRequest,
} from '@sue/verd-board-workspace';
import { canonicalRoot } from '@sue/verd-board-file-workspace';
import { describeAuthoring, prepareAuthoringBatch } from './authoring';
import { applyPreparedBatch } from './apply';
import { inspectComments } from './comment-context';
import {
  checkedAuthoringLease,
  editWorkspaceLease,
} from './node/authoring-lease';
import { readNativeSnapshot } from './node/workspace-lock';
import { initializePatternWorkspace } from './node/pattern-workspace';
import { discoverWorkspace } from './node/workspace-metadata';
import {
  readWorkspaceProjectContext,
  inspectWorkspaceAgent,
} from './node/workspace-project';
import { initializeWorkspaceProject } from './node/workspace-init';
import type { PreparedBatch } from './types';
import {
  deriveBoardTextPlainText,
  parseWorkspaceLink,
} from '@sue/board-common';

async function readJson(input: string) {
  if (input !== '-') return JSON.parse(await fs.readFile(input, 'utf8'));
  let source = '';
  for await (const chunk of process.stdin) source += chunk;
  return JSON.parse(source);
}
async function checkedOutput(root: string, output: string) {
  const [workspaceRoot, destination] = await Promise.all([
    canonicalRoot(root),
    canonicalRoot(path.resolve(output)),
  ]);
  const relative = path.relative(workspaceRoot, destination);
  if (
    !relative ||
    (!relative.startsWith('..' + path.sep) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  )
    throw new Error(
      'INVALID_OUTPUT: write plans, credentials and previews outside the workspace',
    );
  return destination;
}
export async function runCli(
  args: string[],
): Promise<{ result: unknown; exitCode?: number }> {
  const requestedCommand = args.shift() ?? 'help';
  const command = ['--help', '-h'].includes(requestedCommand)
    ? 'help'
    : requestedCommand;
  const flags = new Map<string, string>();
  const positional: string[] = [];
  while (args.length) {
    const arg = args.shift()!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (flags.has(key)) throw new Error('Repeated option: ' + key);
      flags.set(
        key,
        ['json', 'install-browser', 'repair'].includes(key)
          ? 'true'
          : args[0] && !args[0].startsWith('--')
            ? args.shift()!
            : 'true',
      );
    } else positional.push(arg);
  }
  const option = (name: string, fallback?: string) => {
    const value = flags.get(name) ?? fallback;
    if (!value || value === 'true') throw new Error('Missing --' + name);
    return value;
  };
  const workspace = flags.has('workspace') ? option('workspace') : undefined;
  const extras: Record<string, string[]> = {
    patterns: ['dest', 'lease'],
    plan: ['input', 'out', 'lease'],
    'resource-import': ['input', 'mime', 'lease'],
    validate: ['plan', 'profile'],
    preview: ['plan', 'out', 'install-browser'],
    apply: ['plan', 'lease'],
    init: ['shared', 'name', 'lease'],
    doctor: ['repair', 'shared', 'lease'],
    'edit-lock': ['owner', 'label', 'lease', 'out'],
  };
  const allowed = new Set(['workspace', 'json', ...(extras[command] ?? [])]);
  for (const key of flags.keys())
    if (!allowed.has(key)) throw new Error('Unknown option: --' + key);
  const credential = async (): Promise<WorkspaceEditCredential> => {
    const value = await readJson(option('lease'));
    const result = value.credential ?? value;
    if (
      !result ||
      typeof result.leaseId !== 'string' ||
      typeof result.token !== 'string' ||
      !Number.isSafeInteger(result.fence) ||
      result.fence < 0
    )
      throw new Error(
        'EDIT_LEASE_REQUIRED: --lease must name the credential JSON returned by edit-lock acquire',
      );
    return {
      leaseId: result.leaseId,
      token: result.token,
      fence: result.fence,
    };
  };
  if (command === 'help')
    return {
      result: {
        commands: [
          'describe',
          'resource-import --input FILE [--mime MIME]',
          'context',
          'init [--name NAME] [--shared RESOURCE_DIR]',
          'doctor [--repair] [--shared RESOURCE_DIR]',
          'rules',
          'patterns [id]',
          'patterns workspace --dest PATH',
          'inspect [fileId|path|nodeLink]',
          'plan --input OPS.json [--out PLAN.json]',
          'validate [--plan PLAN.json]',
          'preview FILE_ID --out IMAGE.png [--plan PLAN.json]',
          'preview --install-browser',
          'apply --plan PLAN.json',
          'skill',
          'edit-lock acquire --owner ID [--label TEXT] [--out CREDENTIAL.json]',
          'edit-lock renew|release --lease CREDENTIAL.json',
          'edit-lock status',
        ],
        common: '--workspace PATH --json',
      },
    };
  if (command === 'skill')
    return {
      result: {
        path: fileURLToPath(new URL(commonSkillPath, patternWorkspaceUrl)),
      },
    };
  if (command === 'describe') return { result: describeAuthoring() };
  if (command === 'edit-lock') {
    const root = workspace
      ? path.resolve(workspace)
      : await discoverWorkspace(process.cwd());
    const action = positional[0] ?? 'status';
    const request: WorkspaceEditLockRequest | undefined =
      action === 'acquire'
        ? {
            type: 'acquire' as const,
            ownerId: option('owner'),
            label: flags.get('label'),
          }
        : action === 'status'
          ? { type: 'status' as const }
          : action === 'renew' || action === 'release'
            ? { type: action, credential: await credential() }
            : undefined;
    if (!request) throw new Error('Unknown edit-lock action');
    const output = flags.has('out')
      ? await checkedOutput(root, option('out'))
      : undefined;
    if (
      output &&
      (await fs.lstat(output).then(
        () => true,
        (error) => {
          if (error.code === 'ENOENT') return false;
          throw error;
        },
      ))
    )
      throw new Error('TARGET_EXISTS: choose a new credential output file');
    const result = await editWorkspaceLease(root, request);
    if (output) {
      try {
        await fs.writeFile(output, JSON.stringify(result, null, 2) + '\n', {
          mode: 0o600,
          flag: 'wx',
        });
      } catch (error) {
        if (request.type === 'acquire' && result.credential)
          await editWorkspaceLease(root, {
            type: 'release',
            credential: result.credential,
          }).catch(() => {});
        throw error;
      }
    }
    return {
      result: output ? { state: result.state, credentialFile: output } : result,
    };
  }
  if (command === 'rules')
    return { result: { runtime: WORKSPACE_RULES, design: patternRules } };
  if (command === 'patterns') {
    if (positional[0] === 'workspace') {
      const target = path.resolve(option('dest'));
      const lease = await credential();
      await checkedAuthoringLease(target, lease);
      return {
        result: await initializePatternWorkspace(target, {
          editCredential: lease,
        }),
      };
    }
    const result = positional[0]
      ? patterns.find((p) => p.id === positional[0])
      : patterns;
    if (!result) throw new Error('Unknown pattern');
    return { result };
  }
  if (command === 'preview' && flags.has('install-browser')) {
    const require = createRequire(import.meta.url);
    const result = spawnSync(
      process.execPath,
      [require.resolve('playwright/cli'), 'install', 'chromium'],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) throw new Error('Browser installation failed');
    return { result: { installed: 'chromium' } };
  }
  if (command === 'init' || (command === 'doctor' && flags.has('repair'))) {
    const root =
      command === 'init'
        ? path.resolve(workspace ?? process.cwd())
        : await discoverWorkspace(process.cwd(), workspace);
    const context = await initializeWorkspaceProject(root, {
      name: flags.has('name') ? option('name') : undefined,
      resources: flags.has('shared')
        ? option('shared')
        : process.env['VERD_AGENT_RESOURCES'],
      editCredential: await credential(),
    });
    return { result: context, exitCode: context.agent.ready ? 0 : 1 };
  }
  if (command === 'doctor') {
    const root = await discoverWorkspace(process.cwd(), workspace);
    const diagnostic = await inspectWorkspaceAgent(root);
    return {
      result: { root, ...diagnostic },
      exitCode: diagnostic.ready ? 0 : 1,
    };
  }
  if (
    ![
      'context',
      'inspect',
      'plan',
      'validate',
      'preview',
      'apply',
      'resource-import',
    ].includes(command)
  )
    throw new Error('Unknown command: ' + command);
  const root = await discoverWorkspace(process.cwd(), workspace);
  if (command === 'resource-import') {
    const source = path.resolve(option('input'));
    const name = path.basename(source);
    const extension = path.extname(name).toLowerCase();
    const mime =
      flags.get('mime') ||
      (
        {
          '.pdf': 'application/pdf',
          '.mp3': 'audio/mpeg',
          '.mp4': 'video/mp4',
          '.webm': 'video/webm',
          '.wav': 'audio/wav',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
        } as Record<string, string>
      )[extension] ||
      'application/octet-stream';
    const limit =
      (/^image\//.test(mime) ? 10 : /^(audio|video)\//.test(mime) ? 100 : 50) *
      1024 *
      1024;
    if ((await fs.stat(source)).size > limit)
      throw new Error('Attachment exceeds size limit');
    const lease = await credential();
    await checkedAuthoringLease(root, lease);
    const host = createFsWorkspaceHost({
      defaultRoot: () => root,
      editActor: 'agent',
      editLease: () => lease,
    });
    const handle = await host.openWorkspace({ path: root });
    if (!handle) throw new Error('Workspace could not be opened');
    const session = await openWorkspaceSession(host, handle);
    try {
      return {
        result: await storeAttachment(
          session,
          new File([await fs.readFile(source)], name, { type: mime }),
        ),
      };
    } finally {
      await host.closeWorkspace(handle);
    }
  }
  if (command === 'context')
    return { result: await readWorkspaceProjectContext(root) };
  if (command === 'apply')
    return {
      result: await applyPreparedBatch(
        root,
        (await readJson(option('plan'))) as PreparedBatch,
        flags.has('lease') ? await credential() : undefined,
      ),
    };
  if (!['inspect', 'plan', 'validate', 'preview'].includes(command))
    throw new Error('Unknown command: ' + command);
  const snapshot = await readNativeSnapshot(root);
  if (command === 'inspect') {
    const link = positional[0] ? parseWorkspaceLink(positional[0]) : null;
    if (link?.kind === 'cell') {
      const frames = snapshot.entries.flatMap((entry) =>
        isFrameFileV2(entry.file) ? [{ ...entry, file: entry.file }] : [],
      );
      const owner = cellOwnerIndex(frames.map((entry) => entry.file)).get(
        link.cellId,
      );
      const matching = frames.filter((entry) => entry.file.frame.id === owner);
      if (!owner || matching.length !== 1) {
        const ambiguous = owner === null || matching.length > 1;
        return {
          exitCode: 2,
          result: {
            code: ambiguous ? 'ambiguous-cell' : 'missing-cell',
            cellId: link.cellId,
            error: ambiguous
              ? 'The node identity is ambiguous'
              : 'The node does not exist',
          },
        };
      }
      const entry = matching[0];
      const isRoot = entry.file.frame.id === link.cellId;
      return {
        result: {
          fileId: owner,
          path: entry.path,
          fileVersion: entry.version,
          pointer: isRoot
            ? '/frame'
            : '/cells/' + link.cellId.replace(/~/g, '~0').replace(/\//g, '~1'),
          node: isRoot ? entry.file.frame : entry.file.cells[link.cellId],
          ...(entry.file.comments?.length
            ? { comments: inspectComments(entry.file, link.cellId) }
            : {}),
        },
      };
    }
    const query = link?.kind === 'file' ? link.fileId : positional[0];
    const entries = query
      ? snapshot.entries.filter(
          (e) =>
            (isWorkspaceFile(e.file) && workspaceFileId(e.file) === query) ||
            e.path === query,
        )
      : snapshot.entries;
    if (query && !entries.length) throw new Error('Unknown file');
    return {
      result: {
        root: snapshot.root,
        version: snapshot.version,
        entries: entries.map((e) => {
          if (!isWorkspaceFile(e.file))
            return { path: e.path, version: e.version, invalid: true };
          const file = e.file;
          const comments =
            file.format !== 'verd-markdown' ? file.comments : undefined;
          const metadata = {
            path: e.path,
            version: e.version,
            fileId: workspaceFileId(file),
            format: file.format,
            title: file.format === 'verd-frame' ? file.frame.name : file.title,
            ...(comments?.length
              ? {
                  openCommentCount: comments.filter(
                    (thread) => thread.status === 'open',
                  ).length,
                }
              : {}),
          };
          return query
            ? {
                ...metadata,
                file,
                ...(comments?.length && file.format !== 'verd-markdown'
                  ? { comments: inspectComments(file) }
                  : {}),
                ...(file.format !== 'verd-frame'
                  ? {
                      blocks: file.text.content.content?.map((b, index) => ({
                        index,
                        type: b.type,
                        ...(typeof b.attrs?.blockId === 'string'
                          ? { blockId: b.attrs.blockId }
                          : {}),
                        text: deriveBoardTextPlainText(b).slice(0, 200),
                      })),
                    }
                  : {}),
              }
            : metadata;
        }),
        diagnostics: [
          ...snapshot.diagnostics,
          ...validateNativeWorkspace(snapshot.entries, {
            folderIds: snapshot.folderIds,
          }),
        ],
      },
    };
  }
  if (command === 'plan') {
    if (flags.has('lease'))
      await checkedAuthoringLease(root, await credential());
    const input = await readJson(option('input'));
    const result = await prepareAuthoringBatch(
      snapshot,
      Array.isArray(input) ? input : input.operations,
    );
    if (flags.has('out')) {
      const output = await checkedOutput(root, option('out'));
      await fs.writeFile(output, JSON.stringify(result, null, 2) + '\n');
    }
    return {
      result: flags.has('out')
        ? {
            planFile: path.resolve(option('out')),
            transactionId: result.transactionId,
            workspaceVersion: result.workspaceVersion,
            changes: result.changes,
            idMap: result.idMap,
            diagnostics: result.diagnostics,
          }
        : result,
      exitCode: result.diagnostics.some((d) => d.severity === 'error') ? 1 : 0,
    };
  }
  let entries = snapshot.entries;
  if (flags.has('plan')) {
    const plan = (await readJson(option('plan'))) as PreparedBatch;
    if (
      plan.workspaceVersion !== snapshot.version ||
      (plan.resourceId ?? null) !== (snapshot.resourceId ?? null)
    )
      throw new Error(
        'VERSION_CONFLICT: workspace or shared tool/specification version changed; prepare again',
      );
    const removed = new Set([
      ...plan.removeIds,
      ...plan.files.map((e) => workspaceFileId(e.file)),
    ]);
    entries = [
      ...entries.filter(
        (e) =>
          !isWorkspaceFile(e.file) || !removed.has(workspaceFileId(e.file)),
      ),
      ...plan.files.map((e) => ({ ...e, source: '', version: '' })),
    ];
  }
  if (command === 'validate') {
    const profile = flags.get('profile') ?? 'authoring';
    if (profile !== 'runtime' && profile !== 'authoring')
      throw new Error('Unknown validation profile');
    const diagnostics = [
      ...snapshot.diagnostics,
      ...validateNativeWorkspace(entries, {
        profile,
        folderIds: snapshot.folderIds,
      }),
    ];
    return {
      result: {
        valid: !diagnostics.some((d) => d.severity === 'error'),
        diagnostics,
      },
      exitCode: diagnostics.some((d) => d.severity === 'error') ? 1 : 0,
    };
  }
  const { previewAuthoring } = await import('./preview');
  if (!positional[0]) throw new Error('Missing preview file ID');
  const previewOutput = await checkedOutput(root, option('out'));
  return {
    result: await previewAuthoring(
      entries
        .filter((e) => isWorkspaceFile(e.file))
        .map((e) => e.file as never),
      positional[0],
      previewOutput,
      { workspaceRoot: root },
    ),
  };
}
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCli(process.argv.slice(2)).then(
    ({ result, exitCode }) => {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.exitCode = exitCode ?? 0;
    },
    (error) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(JSON.stringify({ error: message }) + '\n');
      process.exitCode = message.startsWith('VERSION_CONFLICT')
        ? 3
        : message.startsWith('VALIDATION_FAILED')
          ? 1
          : 2;
    },
  );
}
