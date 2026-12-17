import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CliProviderConfig } from '@w-sue/verd-board-workspace';
import {
  findCliExecutable,
  probeCliVersion,
  shellQuote,
  spawnCliProcess,
} from './cli-utils';
import {
  AGENT_OUTPUT_SCHEMA,
  extractJsonFromText,
  parseAgentOutputObject,
  type AgentProvider,
  type AgentExecutionRequest,
} from './types';

export function createDeepSeekHarnessProvider(
  config: CliProviderConfig,
): AgentProvider {
  const id = 'deepseek-harness';
  async function resolve(root?: string) {
    const opts = {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_DSH_PATH',
      notFoundCode: 'AGENT_CLI_NOT_FOUND',
    };
    try {
      return await findCliExecutable('dsh', opts);
    } catch (error) {
      if (
        process.platform !== 'darwin' ||
        config.executablePath ||
        process.env['VERDBOARD_DSH_PATH']
      )
        throw error;
      return findCliExecutable('dsh', {
        ...opts,
        configured:
          '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh',
      });
    }
  }
  async function execute(request: AgentExecutionRequest) {
    const bin = await resolve(request.root);
    const args = ['headless'];
    const dir = config.model
      ? await fs.mkdtemp(path.join(os.tmpdir(), 'verd-dsh-'))
      : undefined;
    try {
      if (dir) {
        const patch = path.join(dir, 'model.yml');
        await fs.writeFile(
          patch,
          JSON.stringify([
            {
              id: 'agent-default-model',
              config: { provider: 'deepseek-official', model: config.model },
            },
          ]),
          { mode: 0o600 },
        );
        args.push('--patch', patch);
      }
      args.push(
        '--permission-mode',
        'read-only',
        '--approval-policy',
        'never',
        '-',
      );
      const result = await spawnCliProcess(bin, args, {
        cwd: request.root,
        stdin: [
          request.systemPrompt,
          request.prompt,
          'Do not use tools or edit files. Return only a JSON object matching this schema:',
          JSON.stringify(request.schema),
        ]
          .filter(Boolean)
          .join('\n'),
        signal: request.signal,
        timeoutMs: request.timeoutMs,
        timeoutCode: 'AGENT_TIMEOUT',
        outputLimitCode: 'AGENT_OUTPUT_LIMIT',
      });
      if (result.code !== 0) {
        if (
          /MISSING_CREDENTIAL|no API key|unauthorized|\b401\b/i.test(
            result.stderr,
          )
        )
          throw new Error('AGENT_AUTH_REQUIRED');
        if (
          /unknown option|unknown profile|unknown permission/i.test(
            result.stderr,
          )
        )
          throw new Error('AGENT_CLI_UNSUPPORTED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      return parseAgentOutputObject(
        extractJsonFromText(result.stdout, 'AGENT_INVALID_RESULT'),
        'AGENT_INVALID_RESULT',
      );
    } finally {
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return {
    id,
    execute,
    async preflight(root) {
      await resolve(root);
    },
    async probe(root, signal, mode) {
      const base = {
        provider: id,
        handoffMode: 'cli-command',
        model: config.model,
      } as const;
      try {
        const executablePath = await resolve(root);
        const version = await probeCliVersion(executablePath, ['--version'], {
          cwd: root,
          signal,
        }).catch(() => {
          throw new Error('AGENT_CLI_UNSUPPORTED');
        });
        if (mode === 'model') {
          const scratch = await fs.mkdtemp(
            path.join(os.tmpdir(), 'verd-dsh-check-'),
          );
          try {
            await execute({
              root: scratch,
              mode: 'start',
              prompt:
                'Connection test. Return answer OK and operationsJson null.',
              schema: AGENT_OUTPUT_SCHEMA,
              signal: signal ?? new AbortController().signal,
              timeoutMs: 60000,
            });
          } finally {
            await fs.rm(scratch, { recursive: true, force: true });
          }
        }
        return {
          ...base,
          available: true,
          configured: true,
          executablePath,
          version,
        };
      } catch (error) {
        const code =
          error instanceof Error ? error.message : 'AGENT_EXECUTION_FAILED';
        return {
          ...base,
          available: false,
          configured: !!config.executablePath,
          code,
          message: code,
        };
      }
    },
    async buildHandoff(root, prompt) {
      const bin = await resolve(root);
      return {
        provider: id,
        mode: 'cli-command',
        prompt,
        cwd: root,
        command: 'cd ' + shellQuote(root) + ' && ' + shellQuote(bin) + ' web',
      };
    },
  };
}
