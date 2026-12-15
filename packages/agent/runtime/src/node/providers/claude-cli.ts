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

export function createClaudeCliProvider(
  config: CliProviderConfig,
): AgentProvider {
  const resolveExecutable = (root?: string) =>
    findCliExecutable('claude', {
      root,
      configured: config.executablePath,
      envVar: 'VERDBOARD_CLAUDE_PATH',
      notFoundCode: 'AGENT_CLI_NOT_FOUND',
    });

  return {
    id: 'claude',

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
          provider: 'claude',
          available: true,
          configured: true,
          executablePath: executable,
          version: version.split(/\r?\n/)[0]?.trim() || 'claude',
          model: config.model,
          handoffMode: 'cli-command',
        };
      } catch (error) {
        const code =
          error instanceof Error ? error.message : 'AGENT_CLI_NOT_FOUND';
        return {
          provider: 'claude',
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
      const bin = config.executablePath?.trim() || 'claude';
      const modelArgs = config.model
        ? ` --model ${shellQuote(config.model)}`
        : '';
      return {
        provider: 'claude',
        mode: 'cli-command',
        prompt,
        cwd: root,
        command: `cd ${shellQuote(root)} && ${shellQuote(bin)}${modelArgs}`,
      };
    },

    async execute(request: AgentExecutionRequest) {
      const executable = await resolveExecutable(request.root);
      const args = [
        '-p',
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(request.schema),
        '--no-session-persistence',
        '--permission-mode',
        'plan',
        '--tools',
        request.mode === 'start' ? 'Read,Glob,Grep' : '',
        ...(config.model ? ['--model', config.model] : []),
      ];
      const { code, stdout, stderr } = await spawnCliProcess(executable, args, {
        cwd: request.root,
        stdin: request.prompt,
        signal: request.signal,
        timeoutMs: request.timeoutMs,
        timeoutCode: 'AGENT_TIMEOUT',
        outputLimitCode: 'AGENT_OUTPUT_LIMIT',
      });
      const diagnostics = `${stderr}\n${stdout}`.slice(0, 4096);
      if (code !== 0) {
        if (
          /not logged in|unauthorized|authentication|api key|login required|401/i.test(
            diagnostics,
          )
        )
          throw new Error('AGENT_AUTH_REQUIRED');
        if (
          /unknown option|unrecognized option|invalid option/i.test(diagnostics)
        )
          throw new Error('AGENT_CLI_UNSUPPORTED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      const envelope = extractJsonFromText(stdout, 'AGENT_INVALID_RESULT') as
        | {
            is_error?: boolean;
            structured_output?: unknown;
            result?: unknown;
            answer?: unknown;
            operationsJson?: unknown;
          }
        | undefined;
      if (envelope?.is_error) {
        if (
          typeof envelope.result === 'string' &&
          /auth|login|api key|unauthorized/i.test(envelope.result)
        )
          throw new Error('AGENT_AUTH_REQUIRED');
        throw new Error('AGENT_EXECUTION_FAILED');
      }
      const payload =
        envelope?.structured_output !== undefined
          ? envelope.structured_output
          : typeof envelope?.result === 'string'
            ? extractJsonFromText(envelope.result, 'AGENT_INVALID_RESULT')
            : envelope;
      return parseAgentOutputObject(payload, 'AGENT_INVALID_RESULT');
    },
  };
}
