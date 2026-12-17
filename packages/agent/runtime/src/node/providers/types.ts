import type {
  AgentProviderId,
  AgentProvidersSettings,
  AgentProvidersSettingsPatch,
  AgentProviderStatus,
  ByokAgentProviderId,
  LocalAgentHandoff,
} from '@w-sue/verd-board-workspace';

export const MAX_AGENT_RESULT_BYTES = 1024 * 1024;
export const DEFAULT_AGENT_TIMEOUT_MS = 300_000;

export const AGENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    operationsJson: { type: ['string', 'null'] },
  },
  required: ['answer', 'operationsJson'],
  additionalProperties: false,
};

export interface ReadOnlyToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ReadOnlyWorkspaceToolSet {
  readonly definitions: readonly ReadOnlyToolDefinition[];
  readonly maxSteps: number;
  call(name: string, args: Record<string, unknown>): Promise<string>;
}

export interface AgentExecutionRequest {
  mode: 'start' | 'optimize';
  root: string;
  prompt: string;
  systemPrompt?: string;
  schema: Record<string, unknown>;
  signal: AbortSignal;
  timeoutMs: number;
  readOnlyTools?: ReadOnlyWorkspaceToolSet;
}

export interface AgentExecutionResult {
  answer: string;
  operationsJson: string | null;
}

export interface AgentProvider {
  readonly id: AgentProviderId;
  probe(
    root?: string,
    signal?: AbortSignal,
    mode?: 'connection' | 'model',
  ): Promise<AgentProviderStatus>;
  /** Fast local readiness check (executable lookup / config validation) before workspace inspection. */
  preflight?(root: string, signal?: AbortSignal): Promise<void>;
  buildHandoff(
    root: string,
    prompt: string,
  ): LocalAgentHandoff | Promise<LocalAgentHandoff>;
  execute(request: AgentExecutionRequest): Promise<AgentExecutionResult>;
}

export interface SecretSummary {
  hasApiKey: boolean;
  apiKeyHint?: string;
}

export interface AgentSecretStore {
  get(provider: ByokAgentProviderId): Promise<string | undefined>;
  set(provider: ByokAgentProviderId, value: string): Promise<void>;
  delete(provider: ByokAgentProviderId): Promise<void>;
  describe(provider: ByokAgentProviderId): Promise<SecretSummary>;
}

export interface AgentSettingsStore {
  read(): Promise<AgentProvidersSettings>;
  write(patch: AgentProvidersSettingsPatch): Promise<AgentProvidersSettings>;
}

export function parseAgentOutputObject(
  value: unknown,
  errorCode: string,
): AgentExecutionResult {
  if (
    !value ||
    typeof value !== 'object' ||
    !('answer' in value) ||
    typeof (value as Record<string, unknown>)['answer'] !== 'string' ||
    !('operationsJson' in value)
  )
    throw new Error(errorCode);
  const record = value as Record<string, unknown>;
  let operationsJson: string | null;
  if (record['operationsJson'] === null) {
    operationsJson = null;
  } else if (typeof record['operationsJson'] === 'string') {
    operationsJson = record['operationsJson'];
  } else {
    throw new Error(errorCode);
  }
  return {
    answer: record['answer'] as string,
    operationsJson,
  };
}

export function extractJsonFromText(raw: string, errorCode: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error(errorCode);
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall back to fenced JSON block or outermost object slice.
  }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // Continue to brace scan.
    }
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      // Fall through to error.
    }
  }
  throw new Error(errorCode);
}
