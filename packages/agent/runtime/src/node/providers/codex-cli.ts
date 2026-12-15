import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  AgentProviderStatus,
  CliProviderConfig,
  LocalAgentHandoff,
} from '@w-sue/verd-board-workspace';
import { findCliExecutable, probeCliVersion } from './cli-utils';
import {
  MAX_AGENT_RESULT_BYTES,
  parseAgentOutputObject,
  type AgentExecutionRequest,
  type AgentProvider,
} from './types';

export function codexHandoffUrl(
  root: string,
  prompt: string,
): string | undefined {
  const url = new URL('codex://threads/new');
  url.searchParams.set('path', root);
  url.searchParams.set('prompt', prompt);
  const href = url.href;
  return href.length <= 8000 ? href : undefined;
}

function parseJson(value: string, code: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(code);
  }
}

export function createCodexCliProvider(
  config: CliProviderConfig,
): AgentProvider {
  const resolveExecutable = (root?: string) =>
    findCliExecutable('codex', {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_CODEX_PATH',
      notFoundCode: 'CODEX_NOT_FOUND',
    });

  async function checkVersion(
    executable: string,
    cwd?: string,
    signal?: AbortSignal,
  ): Promise<string> {
    try {
      const stdout = await probeCliVersion(executable, ['--version'], {
        cwd,
        signal,
        timeoutMs: 3000,
      });
      const match = /^codex-cli \d+\.\d+\.\d+[^\r\n]*/m.exec(stdout);
      if (!match) throw new Error('CODEX_UNSUPPORTED');
      return match[0].trim();
    } catch (error) {
      if (error instanceof Error && error.message === 'CODEX_UNSUPPORTED')
        throw error;
      throw new Error('CODEX_UNSUPPORTED');
    }
  }

  return {
    id: 'codex',

    async preflight(root: string) {
      await resolveExecutable(root);
    },

    async probe(
      root?: string,
      signal?: AbortSignal,
    ): Promise<AgentProviderStatus> {
      try {
        const executable = await resolveExecutable(root);
        const version = await checkVersion(executable, root, signal);
        return {
          provider: 'codex',
          available: true,
          configured: true,
          executablePath: executable,
          version,
          model: config.model,
          handoffMode: 'deeplink',
        };
      } catch (error) {
        const code = error instanceof Error ? error.message : 'CODEX_NOT_FOUND';
        return {
          provider: 'codex',
          available: false,
          configured: Boolean(config.executablePath),
          executablePath: config.executablePath,
          model: config.model,
          handoffMode: 'deeplink',
          code,
          message: code,
        };
      }
    },

    buildHandoff(root: string, prompt: string): LocalAgentHandoff {
      return {
        provider: 'codex',
        mode: 'deeplink',
        prompt,
        url: codexHandoffUrl(root, prompt),
        cwd: root,
      };
    },

    async execute(request: AgentExecutionRequest) {
      const executable = await resolveExecutable(request.root);
      await checkVersion(executable, request.root, request.signal);
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'verd-codex-'));
      try {
        const schemaFile = path.join(dir, 'schema.json');
        const resultFile = path.join(dir, 'result.json');
        await fs.writeFile(schemaFile, JSON.stringify(request.schema), {
          mode: 0o600,
        });
        request.signal.throwIfAborted();
        const args = [
          'exec',
          '--json',
          '--ephemeral',
          '--ignore-user-config',
          '--ignore-rules',
          '--sandbox',
          'read-only',
          '--skip-git-repo-check',
          '-c',
          'approval_policy="never"',
          '-c',
          'project_root_markers=[]',
          '-c',
          'projects.' +
            JSON.stringify(request.root) +
            '.trust_level="untrusted"',
          '-c',
          'shell_environment_policy.inherit="core"',
          '-c',
          'web_search="disabled"',
          '--disable',
          'apps',
          '--disable',
          'hooks',
          '--disable',
          'plugins',
          '--disable',
          'browser_use',
          '--disable',
          'computer_use',
          ...(config.model ? ['-m', config.model] : []),
          '--output-schema',
          schemaFile,
          '--output-last-message',
          resultFile,
          '-',
        ];
        await new Promise<void>((resolve, reject) => {
          const child = spawn(executable, args, {
            cwd: request.root,
            shell: false,
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: ['pipe', 'pipe', 'pipe'],
          });
          let failure: Error | undefined;
          let buffered = '';
          let diagnostics = '';
          let totalOutput = 0;
          let completed = false;
          let failed = false;
          let killTimer: ReturnType<typeof setTimeout> | undefined;
          function terminate(error: Error) {
            if (failure) return;
            failure = error;
            const pid = child.pid;
            if (!pid) return;
            if (process.platform === 'win32') {
              const command = path.join(
                process.env['SystemRoot'] ?? 'C:\\Windows',
                'System32',
                'taskkill.exe',
              );
              execFile(command, ['/PID', String(pid), '/T', '/F'], () =>
                child.kill(),
              );
              return;
            }
            const killGroup = (sig: NodeJS.Signals) => {
              try {
                process.kill(-pid, sig);
              } catch {
                child.kill(sig);
              }
            };
            killGroup('SIGTERM');
            killTimer = setTimeout(() => killGroup('SIGKILL'), 1000);
            killTimer.unref();
          }
          const abort = () => terminate(new Error('CANCELLED'));
          const deadline = setTimeout(
            () => terminate(new Error('CODEX_TIMEOUT')),
            request.timeoutMs,
          );
          request.signal.addEventListener('abort', abort, { once: true });
          if (request.signal.aborted) abort();
          const consumeLine = (line: string) => {
            if (!line.trim()) return;
            try {
              const event = JSON.parse(line) as {
                type?: string;
                message?: string;
                error?: { message?: string };
              };
              completed ||= event.type === 'turn.completed';
              failed ||= event.type === 'turn.failed';
              if (event.type === 'error' || event.type === 'turn.failed')
                diagnostics = (
                  diagnostics +
                  ' ' +
                  (event.error?.message ?? event.message ?? '')
                ).slice(0, 4096);
            } catch {
              terminate(new Error('CODEX_INVALID_EVENTS'));
            }
          };
          child.stdout.setEncoding('utf8');
          child.stdout.on('data', (chunk: string) => {
            totalOutput += Buffer.byteLength(chunk);
            if (totalOutput > 16 * MAX_AGENT_RESULT_BYTES) {
              terminate(new Error('CODEX_OUTPUT_LIMIT'));
              return;
            }
            buffered += chunk;
            const lines = buffered.split('\n');
            buffered = lines.pop() ?? '';
            lines.forEach(consumeLine);
          });
          child.stderr.setEncoding('utf8');
          child.stderr.on('data', (chunk: string) => {
            if (diagnostics.length < 4096)
              diagnostics = (diagnostics + chunk).slice(0, 4096);
          });
          child.stdin.on('error', () => {});
          child.once('error', (error) => {
            failure ??= error;
          });
          child.once('close', (code) => {
            if (buffered && !failure) consumeLine(buffered);
            clearTimeout(deadline);
            clearTimeout(killTimer);
            request.signal.removeEventListener('abort', abort);
            if (failure) return reject(failure);
            if (code !== 0 || failed || !completed) {
              if (
                /not logged in|not authenticated|unauthorized|authentication required|401 Unauthorized/i.test(
                  diagnostics,
                )
              )
                return reject(new Error('CODEX_AUTH_REQUIRED'));
              if (
                /unexpected argument|unknown option|unrecognized feature/i.test(
                  diagnostics,
                )
              )
                return reject(new Error('CODEX_UNSUPPORTED'));
              return reject(new Error('CODEX_FAILED'));
            }
            resolve();
          });
          child.stdin.end(request.prompt);
        });
        if ((await fs.stat(resultFile)).size > MAX_AGENT_RESULT_BYTES)
          throw new Error('CODEX_OUTPUT_LIMIT');
        const parsed = parseJson(
          await fs.readFile(resultFile, 'utf8'),
          'CODEX_INVALID_RESULT',
        );
        return parseAgentOutputObject(parsed, 'CODEX_INVALID_RESULT');
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    },
  };
}
