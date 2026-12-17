import { useCallback, useEffect, useState } from 'react';
import {
  SettingsRow,
  SettingsSection,
} from '../shared/components/settings-layout';
import {
  agentProviderDisplayName,
  readDefaultAgent,
  setDefaultAgent,
  type AgentId,
} from '../shared/preferences/agent-preferences';
import { SettingsSelect } from '../shared/settings-select';
import {
  WorkspaceAlert,
  WorkspaceButton,
  WorkspaceInput,
  WorkspaceTag,
} from '../shared/workspace-design';

type CliAgentId =
  't3-code' | 'codex' | 'claude' | 'gemini' | 'deepseek-harness' | 'opencode';
type ByokAgentId = 'openai-compatible' | 'anthropic-compatible';

const ALL_PROVIDERS: readonly AgentId[] = [
  't3-code',
  'codex',
  'claude',
  'gemini',
  'deepseek-harness',
  'opencode',
  'openai-compatible',
  'anthropic-compatible',
];

const isCliProvider = (id: AgentId): id is CliAgentId =>
  id === 't3-code' ||
  id === 'codex' ||
  id === 'claude' ||
  id === 'gemini' ||
  id === 'deepseek-harness' ||
  id === 'opencode';

export interface AgentCliConfigView {
  provider?: string;
  projects?: Record<string, string>;
  executablePath?: string;
  model?: string;
}

export interface AgentByokConfigView {
  baseUrl: string;
  model: string;
  apiKeyEnvVar?: string;
  maxToolSteps?: number;
  timeoutMs?: number;
  hasApiKey?: boolean;
  apiKeyHint?: string;
}

export interface AgentProvidersSettingsView {
  version: 1;
  activeProvider: AgentId;
  't3-code': AgentCliConfigView;
  codex: AgentCliConfigView;
  claude: AgentCliConfigView;
  gemini: AgentCliConfigView;
  'deepseek-harness': AgentCliConfigView;
  opencode: AgentCliConfigView;
  'openai-compatible': AgentByokConfigView;
  'anthropic-compatible': AgentByokConfigView;
}

export interface AgentProvidersSettingsPatchView {
  activeProvider?: AgentId;
  providers?: Partial<
    Record<CliAgentId, Partial<AgentCliConfigView>> &
      Record<
        ByokAgentId,
        Partial<Omit<AgentByokConfigView, 'hasApiKey' | 'apiKeyHint'>> & {
          apiKey?: string | null;
        }
      >
  >;
}

export interface AgentProviderStatusView {
  provider: AgentId;
  available: boolean;
  configured: boolean;
  version?: string;
  executablePath?: string;
  model?: string;
  handoffMode: 'deeplink' | 'cli-command' | 'in-app';
  message?: string;
  code?: string;
}

export interface McpSetupInfoView {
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

export interface AgentSettingsHostClient {
  chooseExecutable?(provider?: CliAgentId): Promise<boolean>;
  readSettings?(): Promise<AgentProvidersSettingsView>;
  writeSettings?(
    patch: AgentProvidersSettingsPatchView,
  ): Promise<AgentProvidersSettingsView>;
  listProviderStatuses?(handle?: {
    key: string;
    name: string;
  }): Promise<AgentProviderStatusView[]>;
  testProvider?(
    provider: AgentId,
    handle?: { key: string; name: string },
  ): Promise<AgentProviderStatusView>;
  readMcpSetup?(handle?: {
    key: string;
    name: string;
  }): Promise<McpSetupInfoView>;
}

const OPENAI_PRESETS = [
  {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1',
    envVar: 'OPENAI_API_KEY',
  },
  {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-4',
    envVar: 'OPENROUTER_API_KEY',
  },
  {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    envVar: 'DEEPSEEK_API_KEY',
  },
  {
    label: 'Ollama (Local)',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:14b',
    envVar: '',
  },
] as const;

const ANTHROPIC_PRESETS = [
  {
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-20250514',
    envVar: 'ANTHROPIC_API_KEY',
  },
  {
    label: 'Anthropic Proxy',
    baseUrl: 'http://localhost:8080',
    model: 'claude-sonnet-4-20250514',
    envVar: 'ANTHROPIC_API_KEY',
  },
] as const;

type McpClientTab = keyof McpSetupInfoView['snippets'];
const MCP_CLIENT_TABS: readonly { id: McpClientTab; label: string }[] = [
  { id: 'claudeCode', label: 'Claude Code' },
  { id: 'codexCli', label: 'Codex CLI' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'geminiCli', label: 'Gemini CLI' },
  { id: 'openCode', label: 'OpenCode' },
];

export interface AgentProviderSettingsProps {
  locale: 'zh' | 'en';
  localAgent?: AgentSettingsHostClient;
  workspaceHandle?: { key: string; name: string };
}

export function AgentProviderSettings({
  locale,
  localAgent,
  workspaceHandle,
}: AgentProviderSettingsProps) {
  const zh = locale === 'zh';
  const [fallbackProvider, setFallbackProvider] = useState<AgentId>(() =>
    readDefaultAgent(),
  );
  const [settings, setSettings] = useState<AgentProvidersSettingsView | null>(
    null,
  );
  const [statuses, setStatuses] = useState<
    Partial<Record<AgentId, AgentProviderStatusView>>
  >({});
  const [mcpSetup, setMcpSetup] = useState<McpSetupInfoView | null>(null);
  const [mcpTab, setMcpTab] = useState<McpClientTab>('claudeCode');
  const [copiedMcp, setCopiedMcp] = useState(false);

  const [project, setProject] = useState('');
  const [t3Provider, setT3Provider] = useState('');
  const workspaceRoot = mcpSetup?.workspaceRoot;
  useEffect(() => {
    setProject(
      workspaceRoot
        ? (settings?.['t3-code']?.projects?.[workspaceRoot] ?? '')
        : '',
    );
  }, [settings, workspaceRoot]);
  const [cliPathDraft, setCliPathDraft] = useState('');
  const [cliModelDraft, setCliModelDraft] = useState('');
  const [byokBaseUrl, setByokBaseUrl] = useState('');
  const [byokModel, setByokModel] = useState('');
  const [byokApiKey, setByokApiKey] = useState('');
  const [byokEnvVar, setByokEnvVar] = useState('');
  const [byokMaxSteps, setByokMaxSteps] = useState('8');

  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const syncDrafts = useCallback(
    (next: AgentProvidersSettingsView, provider: AgentId) => {
      if (isCliProvider(provider)) {
        setT3Provider(next[provider].provider ?? '');
        setCliPathDraft(next[provider].executablePath ?? '');
        setCliModelDraft(next[provider].model ?? '');
      } else {
        setByokBaseUrl(next[provider].baseUrl ?? '');
        setByokModel(next[provider].model ?? '');
        setByokApiKey('');
        setByokEnvVar(next[provider].apiKeyEnvVar ?? '');
        setByokMaxSteps(String(next[provider].maxToolSteps ?? 8));
      }
    },
    [],
  );

  const loadHostData = useCallback(async () => {
    if (!localAgent?.readSettings) return;
    try {
      const loaded = await localAgent.readSettings();
      setSettings(loaded);
      setDefaultAgent(loaded.activeProvider);
      syncDrafts(loaded, loaded.activeProvider);
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
    if (localAgent.listProviderStatuses) {
      void localAgent
        .listProviderStatuses(workspaceHandle)
        .then((list) => {
          const map: Partial<Record<AgentId, AgentProviderStatusView>> = {};
          list.forEach((item) => {
            map[item.provider] = item;
          });
          setStatuses(map);
        })
        .catch(() => {});
    }
    if (localAgent.readMcpSetup) {
      void localAgent
        .readMcpSetup(workspaceHandle)
        .then(setMcpSetup)
        .catch(() => {});
    }
  }, [localAgent, workspaceHandle, syncDrafts]);

  useEffect(() => {
    void loadHostData();
  }, [loadHostData]);

  const activeProvider: AgentId = settings?.activeProvider ?? fallbackProvider;
  const activeStatus = statuses[activeProvider];
  const canConfigureHost = Boolean(
    localAgent?.readSettings && localAgent?.writeSettings,
  );

  const handleSelectProvider = async (nextProvider: AgentId) => {
    setFeedback(null);
    setFallbackProvider(nextProvider);
    setDefaultAgent(nextProvider);
    if (!localAgent?.writeSettings) return;
    setBusy(true);
    try {
      const updated = await localAgent.writeSettings({
        activeProvider: nextProvider,
      });
      setSettings(updated);
      syncDrafts(updated, nextProvider);
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProviderConfig = async () => {
    if (!localAgent?.writeSettings) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (
        activeProvider === 't3-code' &&
        t3Provider.trim() &&
        !cliModelDraft.trim()
      )
        throw new Error(
          zh
            ? '指定 Provider 时需要填写模型。'
            : 'A provider override requires a model.',
        );
      let patch: AgentProvidersSettingsPatchView;
      if (isCliProvider(activeProvider)) {
        patch = {
          providers: {
            [activeProvider]: {
              executablePath: cliPathDraft.trim(),
              model: cliModelDraft.trim(),
              ...(activeProvider === 't3-code'
                ? {
                    provider: t3Provider.trim(),
                    ...(workspaceRoot
                      ? {
                          projects: {
                            [workspaceRoot]: project.trim(),
                          },
                        }
                      : {}),
                  }
                : {}),
            },
          },
        };
      } else {
        const steps = Number.parseInt(byokMaxSteps, 10);
        patch = {
          providers: {
            [activeProvider]: {
              baseUrl: byokBaseUrl.trim(),
              model: byokModel.trim(),
              apiKeyEnvVar: byokEnvVar.trim(),
              ...(Number.isFinite(steps) ? { maxToolSteps: steps } : {}),
              ...(byokApiKey.trim() ? { apiKey: byokApiKey.trim() } : {}),
            },
          },
        };
      }
      const updated = await localAgent.writeSettings(patch);
      setSettings(updated);
      syncDrafts(updated, activeProvider);
      setFeedback({
        type: 'success',
        message: zh ? 'Provider 配置已保存。' : 'Provider configuration saved.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClearApiKey = async () => {
    if (!localAgent?.writeSettings || isCliProvider(activeProvider)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await localAgent.writeSettings({
        providers: {
          [activeProvider]: { apiKey: null },
        },
      });
      setSettings(updated);
      syncDrafts(updated, activeProvider);
      setFeedback({
        type: 'info',
        message: zh ? '已清除保存的 API Key。' : 'Saved API key cleared.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleChooseExecutable = async () => {
    if (!localAgent?.chooseExecutable || !isCliProvider(activeProvider)) return;
    setBusy(true);
    setFeedback(null);
    try {
      const picked = await localAgent.chooseExecutable(activeProvider);
      if (picked && localAgent.readSettings) {
        const updated = await localAgent.readSettings();
        setSettings(updated);
        syncDrafts(updated, activeProvider);
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const harness = activeProvider === 'deepseek-harness';
  const testsModel = harness || activeProvider === 't3-code';
  const handleTestConnection = async () => {
    if (!localAgent?.testProvider) return;
    setTesting(true);
    setFeedback(null);
    try {
      const status = testsModel
        ? await localAgent.testProvider(activeProvider, workspaceHandle)
        : await localAgent.testProvider(activeProvider);
      const connectionErrors: Record<string, string> = {
        DSH_INVALID_PROFILE: zh
          ? '无法读取 Harness 桌面端模型配置，请检查桌面端默认模型或在此指定官方模型。'
          : 'Check the Harness desktop default model or specify an official model here.',
        AGENT_AUTH_REQUIRED: zh
          ? '请在 DeepSeek Harness 中检查当前模型对应的凭据，或为 dsh 设置该服务所需的环境变量。'
          : 'Check credentials for the selected Harness model or set its provider environment variable for dsh.',
        AGENT_CLI_NOT_FOUND: harness
          ? zh
            ? '请安装 DeepSeek Harness 或选择 dsh 可执行文件。'
            : 'Install DeepSeek Harness or select dsh.'
          : zh
            ? '找不到 t3，请安装 T3 Code CLI 或选择可执行文件。'
            : 'Install the T3 Code CLI or choose the t3 executable.',
        T3_PROJECT_MISSING: zh
          ? '请先在 T3 Code 中添加当前目录，或指定已有项目。'
          : 'Add the current folder to T3 Code or enter an existing project.',
        T3_UNAVAILABLE: zh
          ? '无法连接，请确认 T3 Code 正在运行。'
          : 'Check that T3 Code is running.',
        T3_INVALID_CONFIG: zh
          ? '请检查项目、Provider 和模型。'
          : 'Check the project, provider and model.',
        AGENT_MODEL_REQUIRED: zh
          ? '请填写模型并保存，或清空 Provider 和模型并在 T3 项目中设置默认模型。'
          : 'Save a model or clear both overrides and set a default model in T3.',
        T3_RUN_FAILED: zh
          ? '模型测试失败，请检查 Provider、模型和登录状态。'
          : 'Check the provider, model and sign-in status.',
        T3_TIMEOUT: zh
          ? '模型测试超时，请在 T3 中查看会话。'
          : 'Model test timed out. Check the thread in T3.',
        T3_INPUT_REQUIRED: zh
          ? '请在 T3 中处理待确认请求。'
          : 'Respond to the pending request in T3.',
        T3_INVALID_OUTPUT: zh
          ? '模型未返回有效的结构化结果。'
          : 'The model returned invalid structured output.',
      };
      setStatuses((prev) => ({ ...prev, [activeProvider]: status }));
      setFeedback(
        status.available
          ? {
              type: 'success',
              message: testsModel
                ? zh
                  ? '模型测试通过'
                  : 'Model test passed'
                : zh
                  ? `连接正常${status.version ? `（${status.version}）` : ''}`
                  : `Connected${status.version ? ` (${status.version})` : ''}`,
            }
          : {
              type: 'error',
              message:
                (testsModel
                  ? connectionErrors[status.code ?? '']
                  : undefined) ??
                status.message ??
                status.code ??
                (zh ? '连接失败' : 'Connection failed'),
            },
      );
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleCopyMcpSnippet = async () => {
    if (!mcpSetup) return;
    const text = mcpSetup.snippets[mcpTab];
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 2000);
    } catch {
      // Clipboard may be restricted in headless contexts.
    }
  };

  const providerOptions = ALL_PROVIDERS.map((id) => ({
    value: id,
    label: agentProviderDisplayName(id, locale),
  }));

  const currentByokConfig = !isCliProvider(activeProvider)
    ? settings?.[activeProvider]
    : undefined;

  return (
    <div
      className="agent-provider-settings"
      data-testid="agent-provider-settings"
    >
      <SettingsSection
        title={zh ? '默认 Agent Provider' : 'Default Agent Provider'}
      >
        <div className="settings-form-row" data-setting-key="defaultAgent">
          <span className="agent-provider-label-row">
            <span>{zh ? '默认 Provider' : 'Default provider'}</span>
            {activeStatus && (
              <WorkspaceTag
                color={
                  activeStatus.available && !testsModel ? 'success' : undefined
                }
                data-testid="agent-provider-status-tag"
              >
                {activeStatus.available
                  ? harness
                    ? zh
                      ? '已找到 dsh'
                      : 'dsh detected'
                    : activeProvider === 't3-code'
                      ? zh
                        ? '项目可连接'
                        : 'Project reachable'
                      : zh
                        ? '已就绪'
                        : 'Ready'
                  : zh
                    ? '未就绪'
                    : 'Unavailable'}
              </WorkspaceTag>
            )}
          </span>
          <SettingsSelect
            aria-label={zh ? '默认 Agent' : 'Default Agent'}
            data-testid="settings-default-agent"
            value={activeProvider}
            options={providerOptions}
            onChange={(value) => void handleSelectProvider(value as AgentId)}
          />
        </div>

        {!canConfigureHost && (
          <WorkspaceAlert
            type="info"
            title={
              zh
                ? '当前为纯浏览器模式。本地 CLI 与 BYOK API 执行需要在桌面应用或本地 Service 模式下使用，浏览器中发起 Agent 将自动复制上下文 Prompt。'
                : 'Browser-only mode. Local CLI and BYOK API execution require VerdBoard Desktop or local Service mode; browser handoff copies the context prompt.'
            }
          />
        )}

        {canConfigureHost && isCliProvider(activeProvider) && (
          <div className="agent-provider-form" data-testid="agent-cli-form">
            <SettingsRow label={zh ? '可执行文件路径' : 'Executable path'}>
              <div className="agent-provider-inline-control">
                <WorkspaceInput
                  data-testid="agent-cli-executable"
                  value={cliPathDraft}
                  placeholder={
                    harness
                      ? zh
                        ? '自动查找 dsh 或 macOS 应用内置版本'
                        : 'Find dsh on PATH or in the macOS app'
                      : zh
                        ? `留空自动从 PATH 查找 ${activeProvider}`
                        : `Leave blank to resolve ${activeProvider} from PATH`
                  }
                  onChange={(event) => setCliPathDraft(event.target.value)}
                />
                {localAgent?.chooseExecutable && (
                  <WorkspaceButton
                    type="button"
                    disabled={busy}
                    data-testid="agent-cli-choose"
                    onClick={() => void handleChooseExecutable()}
                  >
                    {zh ? '选择文件' : 'Browse'}
                  </WorkspaceButton>
                )}
              </div>
            </SettingsRow>
            {harness && (
              <p>
                {zh
                  ? '应用内任务以只读模式运行。模型留空时自动使用 Harness 桌面端默认模型，未设置时沿用 headless 配置。手动指定模型时使用 DeepSeek 官方服务。外部交接使用 dsh web。测试模型会按已保存配置发送一次请求，可能产生费用。'
                  : 'In-app tasks run in read-only mode. Leave the model blank to follow Harness Desktop, falling back to headless defaults. Enter a model to use the official DeepSeek service. Handoffs use dsh web. Testing the saved model sends one potentially billable request.'}
              </p>
            )}
            {activeProvider === 't3-code' && (
              <>
                <SettingsRow
                  label={
                    zh
                      ? '当前工作区的 T3 项目'
                      : 'T3 project for this workspace'
                  }
                >
                  <WorkspaceInput
                    data-testid="agent-t3-project"
                    disabled={!workspaceRoot}
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    placeholder={
                      zh
                        ? '自动匹配，可填写项目 ID 或绝对路径'
                        : 'Auto-match, project ID or absolute path'
                    }
                  />
                </SettingsRow>
                <SettingsRow label="T3 Provider">
                  <WorkspaceInput
                    data-testid="agent-t3-provider"
                    value={t3Provider}
                    onChange={(e) => setT3Provider(e.target.value)}
                    placeholder={
                      zh
                        ? '项目默认值，指定时需同时填写模型'
                        : 'Project default, requires model if set'
                    }
                  />
                </SettingsRow>
                <p>
                  {zh
                    ? '测试模型会用已保存的配置在 T3 项目中创建会话并发送一次测试请求，可能产生费用。任务遵循项目权限，停止等待不会终止会话。'
                    : 'Testing the saved model creates a T3 thread and sends one request. Charges may apply. T3 project permissions apply. Stopping the wait does not stop the thread.'}
                </p>
              </>
            )}
            <SettingsRow
              label={zh ? '默认模型（可选）' : 'Default model (optional)'}
            >
              <WorkspaceInput
                data-testid="agent-cli-model"
                value={cliModelDraft}
                placeholder={
                  zh ? '留空使用 CLI 默认模型' : 'Leave blank for CLI default'
                }
                onChange={(event) => setCliModelDraft(event.target.value)}
              />
            </SettingsRow>
            <div className="agent-provider-actions">
              <WorkspaceButton
                intent="primary"
                type="button"
                disabled={busy}
                data-testid="agent-provider-save"
                onClick={() => void handleSaveProviderConfig()}
              >
                {zh ? '保存配置' : 'Save configuration'}
              </WorkspaceButton>
              {localAgent?.testProvider && (
                <WorkspaceButton
                  type="button"
                  disabled={busy || testing}
                  data-testid="agent-provider-test"
                  onClick={() => void handleTestConnection()}
                >
                  {testing
                    ? zh
                      ? '检测中…'
                      : 'Testing…'
                    : testsModel
                      ? zh
                        ? '测试模型'
                        : 'Test model'
                      : zh
                        ? '测试连接'
                        : 'Test connection'}
                </WorkspaceButton>
              )}
            </div>
          </div>
        )}

        {canConfigureHost && !isCliProvider(activeProvider) && (
          <div className="agent-provider-form" data-testid="agent-byok-form">
            <div className="agent-provider-presets">
              <span className="agent-provider-preset-label">
                {zh ? '快捷预设：' : 'Presets:'}
              </span>
              {(activeProvider === 'openai-compatible'
                ? OPENAI_PRESETS
                : ANTHROPIC_PRESETS
              ).map((preset) => (
                <WorkspaceButton
                  key={preset.label}
                  size="small"
                  type="button"
                  onClick={() => {
                    setByokBaseUrl(preset.baseUrl);
                    setByokModel(preset.model);
                    setByokEnvVar(preset.envVar);
                  }}
                >
                  {preset.label}
                </WorkspaceButton>
              ))}
            </div>
            <SettingsRow label="Base URL">
              <WorkspaceInput
                data-testid="agent-byok-base-url"
                value={byokBaseUrl}
                placeholder="https://api.openai.com/v1"
                onChange={(event) => setByokBaseUrl(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow label={zh ? '模型名称' : 'Model'}>
              <WorkspaceInput
                data-testid="agent-byok-model"
                value={byokModel}
                placeholder="gpt-4.1"
                onChange={(event) => setByokModel(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow label="API Key">
              <div className="agent-provider-inline-control">
                <WorkspaceInput
                  type="password"
                  autoComplete="off"
                  data-testid="agent-byok-api-key"
                  value={byokApiKey}
                  placeholder={
                    currentByokConfig?.hasApiKey
                      ? zh
                        ? `已保存（${currentByokConfig.apiKeyHint ?? '****'}），输入新密钥以覆盖`
                        : `Saved (${currentByokConfig.apiKeyHint ?? '****'}); enter new key to replace`
                      : zh
                        ? '输入 API Key（仅加密保存于本机）'
                        : 'Enter API key (stored securely on this device)'
                  }
                  onChange={(event) => setByokApiKey(event.target.value)}
                />
                {currentByokConfig?.hasApiKey && (
                  <WorkspaceButton
                    type="button"
                    disabled={busy}
                    data-testid="agent-byok-clear-key"
                    onClick={() => void handleClearApiKey()}
                  >
                    {zh ? '清除密钥' : 'Clear key'}
                  </WorkspaceButton>
                )}
              </div>
            </SettingsRow>
            <SettingsRow
              label={
                zh ? '环境变量回退（可选）' : 'Env var fallback (optional)'
              }
            >
              <WorkspaceInput
                data-testid="agent-byok-env-var"
                value={byokEnvVar}
                placeholder={
                  activeProvider === 'openai-compatible'
                    ? 'OPENAI_API_KEY'
                    : 'ANTHROPIC_API_KEY'
                }
                onChange={(event) => setByokEnvVar(event.target.value)}
              />
            </SettingsRow>
            <SettingsRow
              label={zh ? '最大只读工具步数' : 'Max read-only tool steps'}
            >
              <WorkspaceInput
                type="number"
                min={1}
                max={20}
                data-testid="agent-byok-max-steps"
                value={byokMaxSteps}
                onChange={(event) => setByokMaxSteps(event.target.value)}
              />
            </SettingsRow>
            <div className="agent-provider-actions">
              <WorkspaceButton
                intent="primary"
                type="button"
                disabled={busy}
                data-testid="agent-provider-save"
                onClick={() => void handleSaveProviderConfig()}
              >
                {zh ? '保存配置' : 'Save configuration'}
              </WorkspaceButton>
              {localAgent?.testProvider && (
                <WorkspaceButton
                  type="button"
                  disabled={busy || testing}
                  data-testid="agent-provider-test"
                  onClick={() => void handleTestConnection()}
                >
                  {testing
                    ? zh
                      ? '检测中…'
                      : 'Testing…'
                    : zh
                      ? '测试连接'
                      : 'Test connection'}
                </WorkspaceButton>
              )}
            </div>
          </div>
        )}

        {feedback && (
          <div
            className="agent-provider-feedback"
            data-testid="agent-provider-feedback"
          >
            <WorkspaceAlert type={feedback.type} title={feedback.message} />
          </div>
        )}
      </SettingsSection>

      {mcpSetup && (
        <SettingsSection
          title={
            zh ? '原生 MCP Server（verd mcp）' : 'Native MCP Server (verd mcp)'
          }
        >
          <div className="agent-mcp-setup" data-testid="agent-mcp-setup">
            <div className="agent-mcp-header">
              <p>
                {zh
                  ? '将 VerdBoard 的 context / inspect / edit-lock / plan / validate / preview / apply / comment 暴露为标准 MCP Tools，供外部 Coding Agent 直接调用。'
                  : 'Expose VerdBoard context, inspect, edit-lock, plan, validate, preview, apply, and comment as standard MCP Tools for external Coding Agents.'}
              </p>
              <WorkspaceTag color={mcpSetup.ready ? 'success' : undefined}>
                {mcpSetup.ready
                  ? zh
                    ? '已绑定工作区内置 verd'
                    : 'Workspace verd ready'
                  : zh
                    ? '使用 npx 回退入口'
                    : 'npx fallback'}
              </WorkspaceTag>
            </div>
            <div className="agent-mcp-tabs" role="tablist">
              {MCP_CLIENT_TABS.map((tab) => (
                <WorkspaceButton
                  key={tab.id}
                  size="small"
                  intent={mcpTab === tab.id ? 'primary' : 'secondary'}
                  role="tab"
                  aria-selected={mcpTab === tab.id}
                  data-testid={`agent-mcp-tab-${tab.id}`}
                  onClick={() => {
                    setMcpTab(tab.id);
                    setCopiedMcp(false);
                  }}
                >
                  {tab.label}
                </WorkspaceButton>
              ))}
            </div>
            <pre className="agent-mcp-snippet" data-testid="agent-mcp-snippet">
              {mcpSetup.snippets[mcpTab]}
            </pre>
            <div className="agent-provider-actions">
              <WorkspaceButton
                type="button"
                data-testid="agent-mcp-copy"
                onClick={() => void handleCopyMcpSnippet()}
              >
                {copiedMcp
                  ? zh
                    ? '已复制配置'
                    : 'Snippet copied'
                  : zh
                    ? '复制配置片段'
                    : 'Copy configuration'}
              </WorkspaceButton>
            </div>
          </div>
        </SettingsSection>
      )}
    </div>
  );
}
