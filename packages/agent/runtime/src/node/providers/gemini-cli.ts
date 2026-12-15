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

export function createGeminiCliProvider(
  config: CliProviderConfig,
): AgentProvider {
  const resolveExecutable = (root?: string) =>
    findCliExecutable('gemini', {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_GEMINI_PATH',
      notFoundCode: 'AGENT_CLI_NOT_FOUND',
    });

  return {
    id: 'gemini',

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
          provider: 'gemini',
          available: true,
          configured: true,
          executablePath: executable,
          version: version.split(/\r?\n/)[0]?.trim() || 'gemini',
          model: config.model,
          handoffMode: 'cli-command',
        };
      } catch (error) {
        const code =
          error instanceof Error ? error.message : 'AGENT_CLI_NOT_FOUND';
        return {
          provider: 'gemini',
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
      const bin = config.executablePath?.trim() || 'gemini';
      const modelArgs = config.model ? ` -m ${shellQuote(config.model)}` : '';
      return {
        provider: 'gemini',
        mode: 'cli-command',
        prompt,
        cwd: root,
        command: `cd ${shellQuote(root)} && ${shellQuote(bin)}${modelArgs}`,
      };
    },

    async execute(request: AgentExecutionRequest) {
      const executable = await resolveExecutable(request.root);
      const args = [
        '--output-format',
        'json',
        ...(config.model ? ['-m', config.model] : []),
      ];
      const wrappedPrompt = [
        request.prompt,
        '',
        'IMPORTANT: Respond ONLY with a single raw JSON object conforming strictly to this schema (no markdown fences, no commentary):',
        JSON.stringify(request.schema),
      ].join('\n');
      const { code, stdout, stderr } = await spawnCliProcess(executable, args, {
        cwd: request.root,
        stdin: wrappedPrompt,
        signal: request.signal,
        timeoutMs: request.timeoutMs,
        timeoutCode: 'AGENT_TIMEOUT',
        outputLimitCode: 'AGENT_OUTPUT_LIMIT',
      });
      const diagnostics = `${stderr}\n${stdout}`.slice(0, 4096);
      if (code !== 0) {
        if (
          /not logged in|unauthorized|authentication|api key|GEMINI_API_KEY|401/i.test(
            diagnostics,
          )
        )
          throw new Error('AGENT_AUTH_REQUIRED');
        if (/unknown option|unknown argument|unrecognized/i.test(diagnostics))
          throw new Error('AGENT_CLI_UNSUPPORTED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      const envelope = extractJsonFromText(stdout, 'AGENT_INVALID_RESULT') as
        | {
            error?: { message?: string } | string;
            response?: unknown;
            answer?: unknown;
            operationsJson?: unknown;
          }
        | undefined;
      if (envelope?.error) {
        const message =
          typeof envelope.error === 'string'
            ? envelope.error
            : (envelope.error.message ?? '');
        if (/auth|login|api key|unauthorized/i.test(message))
          throw new Error('AGENT_AUTH_REQUIRED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      const payload =
        typeof envelope?.response === 'string'
          ? extractJsonFromText(envelope.response, 'AGENT_INVALID_RESULT')
          : envelope?.response && typeof envelope.response === 'object'
            ? envelope.response
            : envelope;
      return parseAgentOutputObject(payload, 'AGENT_INVALID_RESULT');
    },
  };
}
