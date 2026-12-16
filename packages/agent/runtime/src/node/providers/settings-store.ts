import * as fs from 'node:fs/promises';
import {
  BYOK_AGENT_PROVIDER_IDS,
  CLI_AGENT_PROVIDER_IDS,
  defaultAgentProvidersSettings,
  isAgentProviderId,
  normalizeAgentProvidersSettings,
  type AgentProvidersSettings,
  type AgentProvidersSettingsPatch,
  type ByokAgentProviderId,
} from '@w-sue/verd-board-workspace';
import type { AgentSecretStore, AgentSettingsStore } from './types';

export interface GlobalConfigAgentSettingsStoreOptions {
  readGlobalConfig(): Promise<Record<string, unknown>>;
  writeGlobalConfig(next: Record<string, unknown>): Promise<void>;
  secretStore: AgentSecretStore;
  /** Optional legacy `<userData>/codex-executable.json` path migrated on read. */
  legacyCodexExecutablePath?: () => string;
  /** Optional fallback executable override (e.g. `VERDBOARD_CODEX_PATH` or legacy callback). */
  legacyCodexExecutable?: () => string | undefined;
}

const GLOBAL_CONFIG_KEY = 'agentProviders';

async function readLegacyCodexExecutable(
  filePath?: string,
): Promise<string | undefined> {
  if (!filePath) return undefined;
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
    if (
      parsed &&
      typeof parsed === 'object' &&
      'executable' in parsed &&
      typeof (parsed as { executable?: unknown }).executable === 'string'
    ) {
      const value = (parsed as { executable: string }).executable.trim();
      return value || undefined;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function createGlobalConfigAgentSettingsStore(
  options: GlobalConfigAgentSettingsStoreOptions,
): AgentSettingsStore {
  async function attachSecretSummaries(
    settings: AgentProvidersSettings,
  ): Promise<AgentProvidersSettings> {
    const result: AgentProvidersSettings = structuredClone(settings);
    for (const provider of BYOK_AGENT_PROVIDER_IDS) {
      const summary = await options.secretStore.describe(provider);
      const envVar = result[provider].apiKeyEnvVar;
      const envPresent = Boolean(envVar && process.env[envVar]?.trim());
      result[provider] = {
        ...result[provider],
        hasApiKey: summary.hasApiKey || envPresent,
        ...(summary.apiKeyHint
          ? { apiKeyHint: summary.apiKeyHint }
          : envPresent && envVar
            ? { apiKeyHint: `env:${envVar}` }
            : {}),
      };
    }
    return result;
  }

  function stripReadOnlyFields(
    settings: AgentProvidersSettings,
  ): AgentProvidersSettings {
    const persisted = structuredClone(settings);
    for (const provider of BYOK_AGENT_PROVIDER_IDS) {
      delete persisted[provider].hasApiKey;
      delete persisted[provider].apiKeyHint;
    }
    return persisted;
  }

  return {
    async read() {
      const config = await options.readGlobalConfig();
      const raw = config[GLOBAL_CONFIG_KEY];
      const settings = normalizeAgentProvidersSettings(raw);
      if (!settings.codex.executablePath) {
        const legacy =
          options.legacyCodexExecutable?.() ??
          (await readLegacyCodexExecutable(
            options.legacyCodexExecutablePath?.(),
          ));
        if (legacy) {
          settings.codex = { ...settings.codex, executablePath: legacy };
          if (!raw) settings.activeProvider = 'codex';
        }
      }
      return attachSecretSummaries(settings);
    },

    async write(patch: AgentProvidersSettingsPatch) {
      const config = await options.readGlobalConfig();
      const current = normalizeAgentProvidersSettings(
        config[GLOBAL_CONFIG_KEY],
      );
      const next = structuredClone(current);
      if (patch.activeProvider !== undefined) {
        if (!isAgentProviderId(patch.activeProvider))
          throw new Error('INVALID_AGENT_PROVIDER');
        next.activeProvider = patch.activeProvider;
      }
      if (patch.providers) {
        for (const provider of CLI_AGENT_PROVIDER_IDS) {
          const update = patch.providers[provider];
          if (!update) continue;
          if (provider === 't3-code') {
            next[provider] = normalizeAgentProvidersSettings({
              't3-code': {
                ...next[provider],
                ...update,
                projects: { ...next[provider].projects, ...update.projects },
              },
            })['t3-code'];
            continue;
          }
          next[provider] = {
            ...next[provider],
            ...(update.executablePath !== undefined
              ? { executablePath: update.executablePath.trim() || undefined }
              : {}),
            ...(update.model !== undefined
              ? { model: update.model.trim() || undefined }
              : {}),
          };
        }
        for (const provider of BYOK_AGENT_PROVIDER_IDS) {
          const update = patch.providers[provider];
          if (!update) continue;
          if (update.apiKey === null) {
            await options.secretStore.delete(provider);
          } else if (typeof update.apiKey === 'string') {
            if (update.apiKey.trim())
              await options.secretStore.set(provider, update.apiKey);
            else await options.secretStore.delete(provider);
          }
          const { apiKey: _ignored, ...rest } = update;
          void _ignored;
          next[provider] = normalizeAgentProvidersSettings({
            ...defaultAgentProvidersSettings(),
            [provider]: {
              ...next[provider],
              ...rest,
            },
          })[provider];
        }
      }
      const persisted = stripReadOnlyFields(next);
      await options.writeGlobalConfig({
        ...config,
        [GLOBAL_CONFIG_KEY]: persisted,
      });
      return attachSecretSummaries(persisted);
    },
  };
}

export function createMemoryAgentSettingsStore(
  initial: Partial<AgentProvidersSettings> = {},
  secretStore?: AgentSecretStore,
): AgentSettingsStore {
  let state: Record<string, unknown> = {
    [GLOBAL_CONFIG_KEY]: normalizeAgentProvidersSettings(initial),
  };
  const fallbackSecrets: AgentSecretStore = secretStore ?? {
    async get() {
      return undefined;
    },
    async set() {},
    async delete() {},
    async describe() {
      return { hasApiKey: false };
    },
  };
  return createGlobalConfigAgentSettingsStore({
    readGlobalConfig: async () => structuredClone(state),
    writeGlobalConfig: async (next) => {
      state = structuredClone(next);
    },
    secretStore: fallbackSecrets,
  });
}

export async function resolveByokApiKey(
  provider: ByokAgentProviderId,
  config: { apiKeyEnvVar?: string },
  secretStore: AgentSecretStore,
): Promise<string | undefined> {
  const stored = await secretStore.get(provider);
  if (stored?.trim()) return stored.trim();
  const envName = config.apiKeyEnvVar?.trim();
  if (envName) {
    const envVal = process.env[envName]?.trim();
    if (envVal) return envVal;
  }
  return undefined;
}
