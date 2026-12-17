import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CliProviderConfig } from '@w-sue/verd-board-workspace';
import {
  findCliExecutable,
  probeCliVersion,
  spawnCliProcess,
} from './cli-utils';
import {
  AGENT_OUTPUT_SCHEMA,
  parseAgentOutputObject,
  type AgentProvider,
  type AgentExecutionRequest,
} from './types';

export function createT3CodeProvider(config: CliProviderConfig): AgentProvider {
  async function executable(root?: string) {
    const options = {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_T3_PATH',
      notFoundCode: 'AGENT_CLI_NOT_FOUND',
    };
    try {
      return await findCliExecutable('t3', options);
    } catch (error) {
      if (
        config.executablePath ||
        process.env['VERDBOARD_T3_PATH'] ||
        process.platform === 'win32'
      )
        throw error;
      return findCliExecutable('t3', {
        ...options,
        configured: path.join(os.homedir(), '.local', 'bin', 't3'),
      });
    }
  }
  function project(root: string) {
    if (config.provider && !config.model)
      throw new Error('AGENT_MODEL_REQUIRED');
    const target = config.projects?.[root] || root;
    if (
      [target, config.provider, config.model].some(
        (v) => v?.startsWith('-') || v?.includes('\0'),
      )
    )
      throw new Error('T3_INVALID_CONFIG');
    return target;
  }
  async function check(root: string, signal: AbortSignal) {
    const bin = await executable(root);
    const result = await spawnCliProcess(
      bin,
      ['thread', 'list', '--project', project(root), '--json'],
      {
        cwd: root,
        signal,
        timeoutMs: 10000,
        timeoutCode: 'T3_UNAVAILABLE',
        outputLimitCode: 'T3_UNAVAILABLE',
      },
    );
    if (result.code !== 0)
      throw new Error(
        /no t3 code project matches/i.test(result.stderr + result.stdout)
          ? 'T3_PROJECT_MISSING'
          : 'T3_UNAVAILABLE',
      );
    return bin;
  }
  async function start(
    root: string,
    prompt: string,
    request?: AgentExecutionRequest,
    testing = false,
  ) {
    const signal = request?.signal ?? new AbortController().signal;
    const bin = request ? await executable(root) : await check(root, signal);
    const target = project(root);
    const dir = request
      ? await fs.mkdtemp(path.join(os.tmpdir(), 'verd-t3-'))
      : undefined;
    try {
      const args = [
        'thread',
        'start',
        '--json',
        '--title',
        testing
          ? 'VerdBoard model test'
          : request
            ? 'VerdBoard review'
            : 'VerdBoard',
      ];
      if (config.provider) args.push('--provider', config.provider);
      if (config.model) args.push('--model', config.model);
      if (dir && request) {
        const file = path.join(dir, 'schema.json');
        await fs.writeFile(file, JSON.stringify(request.schema), {
          mode: 0o600,
        });
        args.push('--wait', '--output-schema', file);
      }
      const result = await spawnCliProcess(bin, [...args, target, '-'], {
        cwd: root,
        stdin: prompt,
        signal,
        timeoutMs: request?.timeoutMs ?? 30000,
        timeoutCode: 'T3_TIMEOUT',
        outputLimitCode: 'AGENT_OUTPUT_TOO_LARGE',
      });
      if (
        result.code !== 0 &&
        /project has no default model/i.test(result.stderr + result.stdout)
      )
        throw new Error('AGENT_MODEL_REQUIRED');
      if (result.code === 2) throw new Error('T3_INPUT_REQUIRED');
      if (result.code !== 0) throw new Error('T3_RUN_FAILED');
      if (!request) {
        // A completed handoff must not be resent if the desktop app is unavailable.
        if (path.isAbsolute(target)) {
          await probeCliVersion(bin, ['app', target], {
            cwd: root,
            signal,
          }).catch(() => undefined);
        }
        return;
      }
      let data: unknown;
      try {
        data = JSON.parse(result.stdout);
      } catch {
        throw new Error('T3_INVALID_OUTPUT');
      }
      return parseAgentOutputObject(
        data && typeof data === 'object' && 'output' in data
          ? data.output
          : undefined,
        'T3_INVALID_OUTPUT',
      );
    } finally {
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return {
    id: 't3-code',
    async probe(root, signal, mode) {
      const base = {
        provider: 't3-code' as const,
        handoffMode: 'in-app' as const,
        model: config.model,
      };
      try {
        if (!root) throw new Error('T3_PROJECT_MISSING');
        const bin = await check(root, signal ?? new AbortController().signal);
        if (mode === 'model') {
          const prompt =
            'Connection test. Do not use tools or modify files. Return answer OK and operationsJson null.';
          await start(
            root,
            prompt,
            {
              root,
              mode: 'start',
              prompt,
              schema: AGENT_OUTPUT_SCHEMA,
              signal: signal ?? new AbortController().signal,
              timeoutMs: 60000,
            },
            true,
          );
        }
        const version = await probeCliVersion(bin, ['--version'], {
          cwd: root,
          signal,
        });
        return {
          ...base,
          available: true,
          configured: true,
          version,
          executablePath: bin,
        };
      } catch (error) {
        const code = error instanceof Error ? error.message : 'T3_UNAVAILABLE';
        return {
          ...base,
          available: false,
          configured: !!config.executablePath,
          code,
          message: code,
        };
      }
    },
    async preflight(root, signal) {
      await check(root, signal ?? new AbortController().signal);
    },
    async buildHandoff(root, prompt) {
      await start(root, prompt);
      return { provider: 't3-code', mode: 'started', prompt };
    },
    async execute(request) {
      const result = await start(
        request.root,
        [request.systemPrompt, request.prompt].filter(Boolean).join('\n\n'),
        request,
      );
      if (!result) throw new Error('T3_INVALID_OUTPUT');
      return result;
    },
  };
}
