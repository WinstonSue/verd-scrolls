import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { MAX_AGENT_RESULT_BYTES } from './types';

export async function findCliExecutable(
  binaryName: string,
  options: {
    root?: string;
    configured?: string;
    envVar?: string;
    notFoundCode: string;
  },
): Promise<string> {
  const configured =
    options.configured?.trim() ||
    (options.envVar ? process.env[options.envVar]?.trim() : undefined);
  const windowsNames =
    process.platform === 'win32'
      ? [`${binaryName}.exe`, `${binaryName}.cmd`, binaryName]
      : [binaryName];
  const candidates = configured
    ? [configured]
    : (process.env['PATH'] ?? '')
        .split(path.delimiter)
        .filter(path.isAbsolute)
        .flatMap((dir) => windowsNames.map((name) => path.join(dir, name)));

  const resolvedRoot = options.root
    ? await fs.realpath(options.root).catch(() => path.resolve(options.root!))
    : undefined;

  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate)) continue;
    if (
      process.platform === 'win32' &&
      !candidate.toLowerCase().endsWith('.exe') &&
      !candidate.toLowerCase().endsWith('.cmd')
    )
      continue;
    try {
      const resolved = await fs.realpath(candidate);
      if (!configured && resolvedRoot) {
        const inside = (file: string) => {
          const relative = path.relative(resolvedRoot, file);
          return (
            relative !== '..' &&
            !relative.startsWith('..' + path.sep) &&
            !path.isAbsolute(relative)
          );
        };
        if (inside(candidate) || inside(resolved)) continue;
      }
      if (!(await fs.stat(resolved)).isFile()) continue;
      await fs.access(resolved, constants.X_OK);
      return resolved;
    } catch {
      // Try next candidate.
    }
  }
  throw new Error(options.notFoundCode);
}

export function probeCliVersion(
  executable: string,
  args: string[],
  options: { cwd?: string; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        cwd: options.cwd,
        signal: options.signal,
        timeout: options.timeoutMs ?? 5000,
        windowsHide: true,
        maxBuffer: 16 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) reject(error);
        else resolve((stdout || stderr).trim());
      },
    );
  });
}

export interface SpawnCliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export function spawnCliProcess(
  executable: string,
  args: string[],
  options: {
    cwd: string;
    stdin?: string;
    env?: NodeJS.ProcessEnv;
    signal: AbortSignal;
    timeoutMs: number;
    timeoutCode: string;
    outputLimitCode: string;
    maxStdoutBytes?: number;
  },
): Promise<SpawnCliResult> {
  const maxStdout = options.maxStdoutBytes ?? 16 * MAX_AGENT_RESULT_BYTES;
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let failure: Error | undefined;
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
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
      () => terminate(new Error(options.timeoutCode)),
      options.timeoutMs,
    );
    deadline.unref();
    options.signal.addEventListener('abort', abort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutBytes += Buffer.byteLength(chunk, 'utf8');
      if (stdoutBytes > maxStdout) {
        terminate(new Error(options.outputLimitCode));
        return;
      }
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 16 * 1024)
        stderr = (stderr + chunk).slice(0, 16 * 1024);
    });
    child.stdin.on('error', () => {});
    child.once('error', (error) => {
      failure ??= error;
    });
    child.once('close', (code) => {
      clearTimeout(deadline);
      clearTimeout(killTimer);
      options.signal.removeEventListener('abort', abort);
      if (failure) reject(failure);
      else resolve({ code, stdout, stderr });
    });
    if (options.stdin !== undefined) child.stdin.end(options.stdin);
    else child.stdin.end();
  });
}

export function shellQuote(value: string): string {
  if (/^[a-zA-Z0-9_./:-]+$/.test(value)) return value;
  return "'" + value.replace(/'/g, "'\\''") + "'";
}
