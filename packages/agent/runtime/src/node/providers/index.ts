import { createDeepSeekHarnessProvider } from './deepseek-harness';
import { createT3CodeProvider } from './t3-code';
import type {
  AgentProviderId,
  AgentProvidersSettings,
} from '@w-sue/verd-board-workspace';
import { createAnthropicCompatibleProvider } from './anthropic-compatible';
import { createClaudeCliProvider } from './claude-cli';
import { createCodexCliProvider } from './codex-cli';
import { createGeminiCliProvider } from './gemini-cli';
import { createOpenAiCompatibleProvider } from './openai-compatible';
import { createOpenCodeCliProvider } from './opencode-cli';
import type { AgentProvider, AgentSecretStore } from './types';

export function createAgentProvider(
  providerId: AgentProviderId,
  settings: AgentProvidersSettings,
  secretStore: AgentSecretStore,
): AgentProvider {
  switch (providerId) {
    case 't3-code':
      return createT3CodeProvider(settings['t3-code']);
    case 'codex':
      return createCodexCliProvider(settings.codex);
    case 'claude':
      return createClaudeCliProvider(settings.claude);
    case 'gemini':
      return createGeminiCliProvider(settings.gemini);
    case 'deepseek-harness':
      return createDeepSeekHarnessProvider(settings['deepseek-harness']);
    case 'opencode':
      return createOpenCodeCliProvider(settings.opencode);
    case 'openai-compatible':
      return createOpenAiCompatibleProvider(
        settings['openai-compatible'],
        secretStore,
      );
    case 'anthropic-compatible':
      return createAnthropicCompatibleProvider(
        settings['anthropic-compatible'],
        secretStore,
      );
  }
}

export * from './types';
export * from './t3-code';
export * from './secret-store';
export * from './settings-store';
export * from './read-only-tools';
export * from './codex-cli';
export * from './claude-cli';
export * from './gemini-cli';
export * from './opencode-cli';
export * from './openai-compatible';
export * from './anthropic-compatible';

export * from './deepseek-harness';
