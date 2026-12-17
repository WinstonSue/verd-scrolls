export const agentPreferencesKey = 'verdboard.agent-settings';

export const agentNames = {
  't3-code': 'T3 Code',
  codex: 'Codex CLI',
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  'deepseek-harness': 'DeepSeek Harness',
  opencode: 'OpenCode',
  'openai-compatible': 'OpenAI-compatible API',
  'anthropic-compatible': 'Anthropic-compatible API',
} as const;

export type AgentId = keyof typeof agentNames;

export const agentProviderDisplayName = (
  id: AgentId,
  locale: 'zh' | 'en' = 'zh',
) => {
  if (id === 'openai-compatible')
    return locale === 'zh' ? 'OpenAI 兼容 API' : 'OpenAI-compatible API';
  if (id === 'anthropic-compatible')
    return locale === 'zh' ? 'Anthropic 兼容 API' : 'Anthropic-compatible API';
  return agentNames[id];
};

export function readDefaultAgent(): AgentId {
  try {
    const stored = JSON.parse(
      localStorage.getItem(agentPreferencesKey) ?? 'null',
    );
    const id: unknown = stored?.defaultAgent;
    if (typeof id === 'string' && Object.hasOwn(agentNames, id))
      return id as AgentId;
  } catch {
    // Missing storage or invalid preferences use the built-in default.
  }
  return 't3-code';
}

export function setDefaultAgent(defaultAgent: AgentId) {
  try {
    localStorage.setItem(agentPreferencesKey, JSON.stringify({ defaultAgent }));
  } catch {
    // The built-in default is still available when storage is unavailable.
  }
}

export const agentLaunchLabel = (locale: 'zh' | 'en') =>
  locale === 'zh' ? '发起 Agent' : 'Start Agent';

export const aiOptimizeLabel = (locale: 'zh' | 'en') =>
  locale === 'zh' ? 'AI 优化' : 'AI Optimize';
