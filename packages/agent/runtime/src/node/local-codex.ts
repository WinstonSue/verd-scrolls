import {
  createLocalAgentRunner,
  type LocalAgentRunnerOptions,
} from './local-agent-runner';
export { codexHandoffUrl } from './providers/codex-cli';

/**
 * Backward-compatible facade preserving the original Codex runner entry point.
 * Prefer `createLocalAgentRunner` for multi-provider configuration.
 */
export function createLocalCodexRunner(
  options: {
    executable?: () => string | undefined;
  } & Pick<LocalAgentRunnerOptions, 'settingsStore' | 'secretStore'> = {},
) {
  return createLocalAgentRunner(options);
}
