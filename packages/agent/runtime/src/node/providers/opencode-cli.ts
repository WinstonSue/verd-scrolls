import type {
  AgentProviderStatus,
  CliProviderConfig,
  LocalAgentHandoff,
} from '@w-sue/verd-board-workspace';
import {
  findCliExecutable,
  probeCliVersion,
  shellQuote,
  spawnCliProcess,
} from './cli-utils';
import {
  extractJsonFromText,
  parseAgentOutputObject,
  type AgentExecutionRequest,
  type AgentProvider,
} from './types';

function extractOpenCodeText(stdout: string): string {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  for (const line of lines) {
    try {
      const event = JSON.parse(line) as {
        type?: string;
        text?: string;
        content?: string;
        part?: { type?: string; text?: string };
        answer?: unknown;
        operationsJson?: unknown;
      };
      if (typeof event.answer === 'string' && 'operationsJson' in event) {
        return line;
      }
      if (event.part?.type === 'text' && typeof event.part.text === 'string') {
        chunks.push(event.part.text);
      } else if (event.type === 'text' && typeof event.text === 'string') {
        chunks.push(event.text);
      } else if (typeof event.content === 'string') {
        chunks.push(event.content);
      }
    } catch {
      // Non-JSON line ignored until fallback.
    }
  }
  return chunks.length ? chunks.join('') : stdout;
}

export function createOpenCodeCliProvider(
  config: CliProviderConfig,
): AgentProvider {
  const resolveExecutable = (root?: string) =>
    findCliExecutable('opencode', {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_OPENCODE_PATH',
      notFoundCode: 'AGENT_CLI_NOT_FOUND',
    });

  return {
    id: 'opencode',

    async preflight(root: string) {
      await resolveExecutable(root);
    },

    async probe(
      root?: string,
      signal?: AbortSignal,
    ): Promise<AgentProviderStatus> {
      try {
        const executable = await resolveExecutable(root);
        const version = await probeCliVersion(executable, ['--version'], {
          cwd: root,
          signal,
        });
        return {
          provider: 'opencode',
          available: true,
          configured: true,
          executablePath: executable,
          version: version.split(/\r?\n/)[0]?.trim() || 'opencode',
          model: config.model,
          handoffMode: 'cli-command',
        };
      } catch (error) {
        const code =
          error instanceof Error ? error.message : 'AGENT_CLI_NOT_FOUND';
        return {
          provider: 'opencode',
          available: false,
          configured: Boolean(config.executablePath),
          executablePath: config.executablePath,
          model: config.model,
          handoffMode: 'cli-command',
          code,
          message: code,
        };
      }
    },

    buildHandoff(root: string, prompt: string): LocalAgentHandoff {
      const bin = config.executablePath?.trim() || 'opencode';
      const modelArgs = config.model ? ` -m ${shellQuote(config.model)}` : '';
      return {
        provider: 'opencode',
        mode: 'cli-command',
        prompt,
        cwd: root,
        command: `cd ${shellQuote(root)} && ${shellQuote(bin)}${modelArgs}`,
      };
    },

    async execute(request: AgentExecutionRequest) {
      const executable = await resolveExecutable(request.root);
      const args = [
        'run',
        '--format',
        'json',
        ...(config.model ? ['-m', config.model] : []),
      ];
      const wrappedPrompt = [
        request.prompt,
        '',
        'IMPORTANT: Respond ONLY with a single raw JSON object conforming strictly to this schema (no markdown fences, no commentary):',
        JSON.stringify(request.schema),
      ].join('\n');
      // Enforce strictly read-only permissions inside OpenCode subprocesses.
      const readOnlyConfig = JSON.stringify({
        permission: {
          edit: 'deny',
          write: 'deny',
          bash: 'deny',
        },
      });
      const { code, stdout, stderr } = await spawnCliProcess(executable, args, {
        cwd: request.root,
        stdin: wrappedPrompt,
        env: {
          ...process.env,
          OPENCODE_CONFIG_CONTENT: readOnlyConfig,
        },
        signal: request.signal,
        timeoutMs: request.timeoutMs,
        timeoutCode: 'AGENT_TIMEOUT',
        outputLimitCode: 'AGENT_OUTPUT_LIMIT',
      });
      const diagnostics = `${stderr}\n${stdout}`.slice(0, 4096);
      if (code !== 0) {
        if (
          /not logged in|unauthorized|authentication|api key|401/i.test(
            diagnostics,
          )
        )
          throw new Error('AGENT_AUTH_REQUIRED');
        if (/unknown option|unknown flag|unrecognized/i.test(diagnostics))
          throw new Error('AGENT_CLI_UNSUPPORTED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      const text = extractOpenCodeText(stdout);
      const parsed = extractJsonFromText(text, 'AGENT_INVALID_RESULT');
      return parseAgentOutputObject(parsed, 'AGENT_INVALID_RESULT');
    },
  };
}
