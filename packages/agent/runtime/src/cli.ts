#!/usr/bin/env node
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
} from '@w-sue/verd-board-agent-patterns/agent';
import {
  isWorkspaceFile,
  WORKSPACE_RULES,
  type WorkspaceEditCredential,
  type WorkspaceEditLockRequest,
} from '@w-sue/verd-board-workspace';
import { describeAuthoring, prepareAuthoringBatch } from './authoring';
import { applyPreparedBatch } from './apply';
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
import {
  applyPlanOverlay,
  checkedOutputPath,
  commentOperation,
  importWorkspaceResource,
  inspectWorkspace,
  validateWorkspace,
} from './node/workspace-operations';
import type { PreparedBatch } from './types';
import type { CommentAnchor, CommentStatus } from '@w-sue/board-common';

async function readJson(input: string) {
  if (input !== '-') return JSON.parse(await fs.readFile(input, 'utf8'));
  let source = '';
  for await (const chunk of process.stdin) source += chunk;
  return JSON.parse(source);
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
    comment: [
      'file',
      'cell',
      'comment',
      'anchor',
      'body',
      'status',
      'id',
      'lease',
    ],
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
          'comment list --file FILE_ID [--cell CELL_ID]',
          'comment create --file FILE_ID --anchor JSON --body TEXT --lease CREDENTIAL.json',
          'comment reply --file FILE_ID --comment ID --body TEXT --lease CREDENTIAL.json',
          'comment set-status --file FILE_ID --comment ID --status open|resolved --lease CREDENTIAL.json',
          'mcp [--workspace PATH]',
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
      ? await checkedOutputPath(root, option('out'))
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
      'comment',
    ].includes(command)
  )
    throw new Error('Unknown command: ' + command);
  const root = await discoverWorkspace(process.cwd(), workspace);
  if (command === 'resource-import') {
    return {
      result: await importWorkspaceResource(root, {
        inputPath: option('input'),
        mime: flags.get('mime'),
        credential: await credential(),
      }),
    };
  }
  if (command === 'comment') {
    const action = positional[0] ?? 'list';
    const fileId = option('file');
    if (action === 'list') {
      return {
        result: await commentOperation(root, {
          action: 'list',
          fileId,
          cellId: flags.get('cell'),
        }),
      };
    }
    if (action === 'create') {
      const anchor = JSON.parse(option('anchor')) as CommentAnchor;
      const result = await commentOperation(root, {
        action: 'create',
        fileId,
        id: flags.get('id'),
        anchor,
        body: option('body'),
        credential: await credential(),
      });
      return {
        result,
        exitCode: result.applied ? 0 : 1,
      };
    }
    if (action === 'reply') {
      const result = await commentOperation(root, {
        action: 'reply',
        fileId,
        commentId: option('comment'),
        body: option('body'),
        credential: await credential(),
      });
      return {
        result,
        exitCode: result.applied ? 0 : 1,
      };
    }
    if (action === 'set-status' || action === 'set_status') {
      const status = option('status') as CommentStatus;
      if (status !== 'open' && status !== 'resolved')
        throw new Error('Invalid comment status: ' + status);
      const result = await commentOperation(root, {
        action: 'set_status',
        fileId,
        commentId: option('comment'),
        status,
        credential: await credential(),
      });
      return {
        result,
        exitCode: result.applied ? 0 : 1,
      };
    }
    throw new Error('Unknown comment action: ' + action);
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
    return await inspectWorkspace(root, positional[0], { snapshot });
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
      const output = await checkedOutputPath(root, option('out'));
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
  const plan = flags.has('plan')
    ? ((await readJson(option('plan'))) as PreparedBatch)
    : undefined;
  if (command === 'validate') {
    const profile = (flags.get('profile') ?? 'authoring') as
      'authoring' | 'runtime';
    return await validateWorkspace(root, { plan, profile, snapshot });
  }
  const entries = applyPlanOverlay(snapshot, plan);
  const { previewAuthoring } = await import('./preview');
  if (!positional[0]) throw new Error('Missing preview file ID');
  const previewOutput = await checkedOutputPath(root, option('out'));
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
  const cliArgs = process.argv.slice(2);
  if (cliArgs[0] === 'mcp') {
    import('./mcp/server')
      .then(({ runMcpStdioServer }) => runMcpStdioServer(cliArgs.slice(1)))
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`[verd-mcp] fatal: ${message}\n`);
        process.exitCode = 2;
      });
  } else {
    runCli(cliArgs).then(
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
}
