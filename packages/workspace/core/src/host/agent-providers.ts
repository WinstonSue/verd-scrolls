export const CLI_AGENT_PROVIDER_IDS = [
  't3-code',
  'codex',
  'claude',
  'gemini',
  'deepseek-harness',
  'opencode',
] as const;

export const BYOK_AGENT_PROVIDER_IDS = [
  'openai-compatible',
  'anthropic-compatible',
] as const;

export const AGENT_PROVIDER_IDS = [
  ...CLI_AGENT_PROVIDER_IDS,
  ...BYOK_AGENT_PROVIDER_IDS,
] as const;

export type CliAgentProviderId = (typeof CLI_AGENT_PROVIDER_IDS)[number];
export type ByokAgentProviderId = (typeof BYOK_AGENT_PROVIDER_IDS)[number];
export type AgentProviderId = (typeof AGENT_PROVIDER_IDS)[number];

export interface CliProviderConfig {
  provider?: string;
  projects?: Record<string, string>;
  executablePath?: string;
  model?: string;
}

export interface ByokProviderConfig {
  baseUrl: string;
  model: string;
  apiKeyEnvVar?: string;
  maxToolSteps?: number;
  timeoutMs?: number;
  /** Read-only summary computed by host; raw secrets are never serialized here. */
  hasApiKey?: boolean;
  apiKeyHint?: string;
}

export interface AgentProvidersSettings {
  version: 1;
  activeProvider: AgentProviderId;
  't3-code': CliProviderConfig;
  codex: CliProviderConfig;
  claude: CliProviderConfig;
  gemini: CliProviderConfig;
  'deepseek-harness': CliProviderConfig;
  opencode: CliProviderConfig;
  'openai-compatible': ByokProviderConfig;
  'anthropic-compatible': ByokProviderConfig;
}

export type ByokProviderPatch = Partial<
  Omit<ByokProviderConfig, 'hasApiKey' | 'apiKeyHint'>
> & {
  /** Write-only: non-empty string saves secret, null clears secret, undefined keeps existing. */
  apiKey?: string | null;
};

export interface AgentProvidersSettingsPatch {
  activeProvider?: AgentProviderId;
  providers?: Partial<
    {
      [K in CliAgentProviderId]: Partial<CliProviderConfig>;
    } & {
      [K in ByokAgentProviderId]: ByokProviderPatch;
    }
  >;
}

export interface AgentProviderStatus {
  provider: AgentProviderId;
  available: boolean;
  configured: boolean;
  version?: string;
  executablePath?: string;
  model?: string;
  handoffMode: 'deeplink' | 'cli-command' | 'in-app';
  message?: string;
  code?: string;
}

export interface McpSetupInfo {
  command: string;
  args: string[];
  workspaceRoot?: string;
  ready: boolean;
  snippets: {
    claudeCode: string;
    codexCli: string;
    cursor: string;
    geminiCli: string;
    openCode: string;
  };
}

export const AGENT_PROVIDER_LABELS: Record<
  AgentProviderId,
  { zh: string; en: string }
> = {
  't3-code': { zh: 'T3 Code', en: 'T3 Code' },
  codex: { zh: 'Codex CLI', en: 'Codex CLI' },
  claude: { zh: 'Claude Code', en: 'Claude Code' },
  gemini: { zh: 'Gemini CLI', en: 'Gemini CLI' },
  'deepseek-harness': { zh: 'DeepSeek Harness', en: 'DeepSeek Harness' },
  opencode: { zh: 'OpenCode', en: 'OpenCode' },
  'openai-compatible': {
    zh: 'OpenAI 兼容 API',
    en: 'OpenAI-compatible API',
  },
  'anthropic-compatible': {
    zh: 'Anthropic 兼容 API',
    en: 'Anthropic-compatible API',
  },
};

export function agentProviderLabel(
  provider: AgentProviderId,
  locale: 'zh' | 'en' = 'zh',
) {
  return AGENT_PROVIDER_LABELS[provider][locale];
}

export function isCliAgentProviderId(
  value: unknown,
): value is CliAgentProviderId {
  return (
    typeof value === 'string' &&
    (CLI_AGENT_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export function isByokAgentProviderId(
  value: unknown,
): value is ByokAgentProviderId {
  return (
    typeof value === 'string' &&
    (BYOK_AGENT_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export function isAgentProviderId(value: unknown): value is AgentProviderId {
  return isCliAgentProviderId(value) || isByokAgentProviderId(value);
}

export function defaultAgentProvidersSettings(): AgentProvidersSettings {
  return {
    version: 1,
    activeProvider: 't3-code',
    't3-code': {},
    codex: {},
    claude: {},
    gemini: {},
    'deepseek-harness': {},
    opencode: {},
    'openai-compatible': {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1',
      apiKeyEnvVar: 'OPENAI_API_KEY',
      maxToolSteps: 8,
    },
    'anthropic-compatible': {
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4-20250514',
      apiKeyEnvVar: 'ANTHROPIC_API_KEY',
      maxToolSteps: 8,
    },
  };
}

const optionalTrimmed = (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
};

const optionalPositiveInt = (value: unknown, min: number, max: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.trunc(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
};

const normalizeCliConfig = (value: unknown): CliProviderConfig => {
  if (!value || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const executablePath = optionalTrimmed(record['executablePath']);
  const model = optionalTrimmed(record['model']);
  return {
    ...(executablePath ? { executablePath } : {}),
    ...(model ? { model } : {}),
  };
};

function normalizeT3Config(value: unknown): CliProviderConfig {
  const record = value as Record<string, unknown> | null;
  const provider = optionalTrimmed(record?.['provider']);
  const projects = record?.['projects'];
  return {
    ...normalizeCliConfig(value),
    ...(provider ? { provider } : {}),
    ...(projects && typeof projects === 'object' && !Array.isArray(projects)
      ? {
          projects: Object.fromEntries(
            Object.entries(projects).flatMap(([key, id]) =>
              typeof id === 'string' && id.trim() ? [[key, id.trim()]] : [],
            ),
          ),
        }
      : {}),
  };
}

const normalizeByokConfig = (
  value: unknown,
  fallback: ByokProviderConfig,
): ByokProviderConfig => {
  const record =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const baseUrl = optionalTrimmed(record['baseUrl']) ?? fallback.baseUrl;
  const model = optionalTrimmed(record['model']) ?? fallback.model;
  const apiKeyEnvVar =
    record['apiKeyEnvVar'] === ''
      ? undefined
      : (optionalTrimmed(record['apiKeyEnvVar']) ?? fallback.apiKeyEnvVar);
  const maxToolSteps =
    optionalPositiveInt(record['maxToolSteps'], 1, 20) ?? fallback.maxToolSteps;
  const timeoutMs = optionalPositiveInt(record['timeoutMs'], 5_000, 300_000);
  return {
    baseUrl,
    model,
    ...(apiKeyEnvVar ? { apiKeyEnvVar } : {}),
    ...(maxToolSteps ? { maxToolSteps } : {}),
    ...(timeoutMs ? { timeoutMs } : {}),
  };
};

export function normalizeAgentProvidersSettings(
  value: unknown,
): AgentProvidersSettings {
  const defaults = defaultAgentProvidersSettings();
  if (!value || typeof value !== 'object') return defaults;
  const record = value as Record<string, unknown>;
  return {
    version: 1,
    activeProvider: isAgentProviderId(record['activeProvider'])
      ? record['activeProvider']
      : defaults.activeProvider,
    't3-code': normalizeT3Config(record['t3-code']),
    codex: normalizeCliConfig(record['codex']),
    claude: normalizeCliConfig(record['claude']),
    gemini: normalizeCliConfig(record['gemini']),
    'deepseek-harness': normalizeCliConfig(record['deepseek-harness']),
    opencode: normalizeCliConfig(record['opencode']),
    'openai-compatible': normalizeByokConfig(
      record['openai-compatible'],
      defaults['openai-compatible'],
    ),
    'anthropic-compatible': normalizeByokConfig(
      record['anthropic-compatible'],
      defaults['anthropic-compatible'],
    ),
  };
}
