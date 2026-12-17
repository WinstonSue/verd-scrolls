import { useEffect, useRef, useState } from 'react';
import type { BoardTextNode } from '@w-sue/board-common';
import {
  agentLaunchLabel,
  aiOptimizeLabel,
  VmDialog,
  WorkspaceButton,
} from '@w-sue/verd-board-ui';
import {
  agentProviderLabel,
  workspaceFileId,
  type LocalAgentClient,
  type LocalAgentHandoff,
  type LocalAgentPreviewFile,
  type LocalAgentReview,
  type LocalAgentState,
  type LocalAgentTarget,
  type LocalAgentTask,
  type LocalOptimizationTarget,
  type WorkspaceFile,
  type WorkspaceHandle,
  type WorkspaceSession,
} from '@w-sue/verd-board-workspace';
import { ContentVersionPreview } from './version-preview';

export type AgentTarget =
  | {
      kind: 'file';
      fileId: string;
      text?: string;
      cellIds?: string[];
      commentIds?: string[];
      documentContent?: BoardTextNode;
    }
  | Exclude<LocalAgentTarget, { fileId: string }>;

export interface PreparedAgentTask {
  request: LocalAgentTask;
  focusPath?: string;
}

type Locale = 'zh' | 'en';
const text = (locale: Locale, zh: string, en: string) =>
  locale === 'zh' ? zh : en;

export function knownAgentError(locale: Locale, message: string) {
  const messages: Record<string, [string, string]> = {
    T3_PROJECT_MISSING: [
      '请在 T3 Code 中添加当前工作区，或在 Agent 设置中指定项目。',
      'Add this workspace in T3 Code or specify a project in Agent settings.',
    ],
    T3_INPUT_REQUIRED: [
      '请在 T3 Code 线程中回答问题。当前预览已停止。',
      'Answer the question in T3 Code. This preview has stopped.',
    ],
    T3_TIMEOUT: [
      '等待超时，请在 T3 Code 中检查线程状态。',
      'Timed out. Check the thread in T3 Code.',
    ],
    T3_RUN_FAILED: [
      '请检查 T3 Code 项目、Provider 和模型配置。',
      'Check the T3 Code project, provider and model.',
    ],
    T3_UNAVAILABLE: [
      '请启动 T3 Code 并检查项目连接。',
      'Start T3 Code and check the project connection.',
    ],
    T3_INVALID_OUTPUT: [
      'T3 Code 未返回有效的结构化结果。',
      'T3 Code returned invalid structured output.',
    ],
    T3_INVALID_CONFIG: [
      '请检查 T3 Code 配置。',
      'Check your T3 Code settings.',
    ],
    VERSION_CONFLICT: [
      '原内容已变化。请重新发起优化。',
      'The original content changed. Start optimization again.',
    ],
    EDIT_LEASE_REQUIRED: [
      '请先获取工作区编辑锁。',
      'Acquire the workspace edit lock first.',
    ],
    EDIT_LEASE_BUSY: [
      '另一个 Agent 正在处理此工作区。',
      'Another Agent is working in this workspace.',
    ],
    EDIT_LEASE_STALE: [
      '编辑权已失效，请重新读取内容并发起任务。',
      'Editing access expired. Read the current content and start a new task.',
    ],
    EDIT_PREPARE_TIMEOUT: [
      '有窗口未完成保存，请检查输入和保存状态后重试。',
      'A window did not finish saving. Check editing and save status before retrying.',
    ],
    EDIT_UI_UNAVAILABLE: [
      '有窗口连接中断，请在应用中确认收回编辑权后重试。',
      'A window is disconnected. Take over editing in the app before retrying.',
    ],
    EDIT_UI_BLOCKED: [
      '当前输入或保存未完成，请完成后重新发起。',
      'Finish the current input or save before starting again.',
    ],
    WORKSPACE_EDIT_LOCKED: [
      '工作区正由 Agent 编辑，可继续查看或收回编辑权。',
      'An Agent is editing the workspace. Continue reading or take over editing.',
    ],
    COMMENT_SCOPE_VIOLATION: [
      '建议超出了所选评论的处理范围，请重新生成。',
      'The proposal exceeded the selected comments. Generate it again.',
    ],
    AGENT_TOOLS_REQUIRED: [
      '请先在设置中启用或修复 Agent 编写工具。',
      'Enable or repair Agent authoring tools in settings.',
    ],
    CODEX_NOT_FOUND: [
      '找不到 Codex CLI。请确认本机安装或选择可执行文件。',
      'Codex CLI was not found. Install it locally or select its executable.',
    ],
    CODEX_AUTH_REQUIRED: [
      '请先在本机终端登录 Codex。',
      'Sign in to Codex in your local terminal.',
    ],
    CODEX_UNSUPPORTED: [
      '当前 CLI 版本不支持 AI 优化。',
      'This CLI version does not support AI optimization.',
    ],
    CODEX_TIMEOUT: [
      '任务超过运行时间限制。',
      'The task reached its time limit.',
    ],
    CODEX_FAILED: [
      'Codex 运行失败。请检查本机 CLI。',
      'Codex failed. Check the local CLI.',
    ],
    CODEX_INVALID_EVENTS: [
      '无法读取 Codex 的任务状态。',
      'VerdBoard could not read the task status.',
    ],
    CODEX_INVALID_RESULT: [
      'Codex 返回的答复格式有误。可重新执行。',
      'Codex returned an invalid response. You can run the task again.',
    ],
    CODEX_INVALID_OPERATIONS: [
      'Codex 返回的修改建议格式有误。可重新生成。',
      'Codex returned an invalid proposal. You can generate it again.',
    ],
    CODEX_OUTPUT_LIMIT: [
      'Codex 输出过长。可缩小任务范围后重试。',
      'The Codex output was too large. Try a smaller task.',
    ],
    AGENT_CLI_NOT_FOUND: [
      '找不到所选 Agent CLI。请在设置中确认本机安装或选择可执行文件。',
      'The selected Agent CLI was not found. Install it locally or select its executable in settings.',
    ],
    DSH_INVALID_PROFILE: [
      '无法读取 DeepSeek Harness 桌面端模型配置，请检查默认模型。',
      'Check the default model in DeepSeek Harness Desktop.',
    ],
    AGENT_CLI_UNSUPPORTED: [
      '当前 Agent CLI 版本不支持所需的非交互参数，请升级后重试。',
      'This Agent CLI version does not support the required non-interactive flags.',
    ],
    AGENT_AUTH_REQUIRED: [
      'Agent 认证未完成。请在设置中填写 API Key 或在终端完成 CLI 登录。',
      'Agent authentication is required. Configure an API key in settings or sign in via CLI.',
    ],
    AGENT_RATE_LIMITED: [
      '模型接口触发频率限制，请稍后重试。',
      'The model API rate limit was reached. Try again later.',
    ],
    AGENT_TIMEOUT: [
      '任务超过运行时间限制。',
      'The task reached its time limit.',
    ],
    AGENT_EXECUTION_FAILED: [
      'Agent CLI 运行失败，请检查本机 CLI 与设置。',
      'Agent CLI execution failed. Check the local CLI and settings.',
    ],
    AGENT_API_ERROR: [
      '模型 API 调用失败，请检查 Base URL、模型名与网络连通性。',
      'Model API request failed. Check the Base URL, model name, and connectivity.',
    ],
    AGENT_INVALID_BASE_URL: [
      'API Base URL 无效，请填写有效的 http(s) 地址。',
      'Invalid API Base URL. Provide a valid http(s) URL.',
    ],
    AGENT_MODEL_REQUIRED: [
      '请先在 Agent 设置中填写模型名称。',
      'Specify a model name in Agent settings first.',
    ],
    AGENT_INVALID_RESULT: [
      'Agent 返回的答复格式有误，可重新执行。',
      'The Agent returned an invalid response format. You can retry.',
    ],
    AGENT_INVALID_OPERATIONS: [
      'Agent 返回的修改建议格式有误，可重新生成。',
      'The Agent returned an invalid proposal format. You can generate it again.',
    ],
    AGENT_OUTPUT_LIMIT: [
      'Agent 输出过长，请缩小任务范围后重试。',
      'The Agent output exceeded the size limit. Try a smaller scope.',
    ],
    AGENT_SECRET_ENCRYPTION_UNAVAILABLE: [
      '当前系统无法使用安全加密存储，请改用环境变量配置 API Key。',
      'OS credential encryption is unavailable. Configure the API key via environment variable instead.',
    ],
    AGENT_SECRET_DECRYPTION_UNAVAILABLE: [
      '无法解密已保存的 API Key，请重新保存或改用环境变量。',
      'Saved API key could not be decrypted. Re-enter it or use an environment variable.',
    ],
    OPTIMIZATION_EMPTY_SCOPE: [
      '当前范围没有可优化的内容。',
      'There is no optimizable content in this scope.',
    ],
    TARGET_CHANGED: [
      '原内容已变化。请重新发起优化。',
      'The original content changed. Start optimization again.',
    ],
    TARGET_UNAVAILABLE: [
      '所选文件或文件夹已不可用。请重新选择。',
      'The selected file or folder is unavailable. Select it again.',
    ],
    WORKSPACE_CHANGED: ['当前工作区已切换。', 'The active workspace changed.'],
    SAVE_FAILED: [
      '工作区还有未保存的修改。',
      'The workspace has unsaved changes.',
    ],
    SAVE_UNCONFIRMED: [
      '保存结果待确认。请重试保存。',
      'The save is unconfirmed. Retry saving.',
    ],
    WORKSPACE_AGENT_BUSY: [
      '此工作区还有任务在运行。',
      'A task is still running in this workspace.',
    ],
    INVALID_TASK: [
      '请输入任务，或缩短任务内容。',
      'Enter a task or shorten the prompt.',
    ],
    INVALID_TARGET: [
      '选区过大。请缩小或移除选区。',
      'The selection is too large. Reduce or remove it.',
    ],
  };
  for (const [code, [zh, en]] of Object.entries(messages))
    if (message.includes(code)) return text(locale, zh, en);
  return message;
}

// Preview snapshots are untrusted model output. Keep workspace links and use
// placeholders for remote media, including references inside canvas documents.
export function previewFiles(entries: LocalAgentPreviewFile[]) {
  const encoder = new TextEncoder();
  return entries.map(({ path, file }) => ({
    path,
    content: encoder.encode(
      JSON.stringify(file, (key, value) => {
        if (typeof value === 'string') {
          if (key === 'href' && !value.startsWith('verd://')) return undefined;
          if (
            ['src', 'url', 'poster'].includes(key) &&
            !value.startsWith('verd-asset:')
          )
            return undefined;
        }
        return value;
      }),
    ),
  }));
}

export function AgentHandoffDialog({
  locale,
  handoff,
  onClose,
}: {
  locale: Locale;
  handoff: LocalAgentHandoff;
  onClose(): void;
}) {
  const t = (zh: string, en: string) => text(locale, zh, en);
  const [copied, setCopied] = useState<'prompt' | 'command' | null>(null);
  const [showPrompt, setShowPrompt] = useState(!handoff.url);
  const providerName = handoff.provider
    ? agentProviderLabel(handoff.provider, locale)
    : 'Codex';
  return (
    <VmDialog
      title={agentLaunchLabel(locale)}
      closeLabel={t('关闭', 'Close')}
      className="workspace-agent-dialog"
      data-testid="workspace-agent-handoff"
      onClose={onClose}
      footer={
        <>
          {handoff.url && (
            <a href={handoff.url}>
              {t(`打开 ${providerName}`, `Open ${providerName}`)}
            </a>
          )}
          {handoff.command && (
            <WorkspaceButton
              onClick={() => {
                if (navigator.clipboard)
                  void navigator.clipboard
                    .writeText(handoff.command!)
                    .then(() => setCopied('command'));
              }}
            >
              {t('复制启动命令', 'Copy launch command')}
            </WorkspaceButton>
          )}
          <WorkspaceButton
            onClick={() => {
              if (navigator.clipboard)
                void navigator.clipboard.writeText(handoff.prompt).then(
                  () => setCopied('prompt'),
                  () => setShowPrompt(true),
                );
              else setShowPrompt(true);
            }}
          >
            {t('复制上下文', 'Copy context')}
          </WorkspaceButton>
        </>
      }
    >
      {handoff.command && (
        <textarea
          className="vm-input"
          aria-label={t('终端启动命令', 'Terminal launch command')}
          rows={2}
          readOnly
          value={handoff.command}
        />
      )}
      {showPrompt && (
        <textarea
          className="vm-input"
          aria-label={t('上下文', 'Context')}
          rows={6}
          readOnly
          value={handoff.prompt}
        />
      )}
      <p role="status">
        {copied === 'prompt'
          ? t('上下文已复制。', 'Context copied.')
          : copied === 'command'
            ? t('启动命令已复制。', 'Launch command copied.')
            : handoff.mode === 'cli-command'
              ? t(
                  `在终端启动 ${providerName}，再粘贴下方上下文继续任务。`,
                  `Launch ${providerName} in your terminal and paste the context below.`,
                )
              : handoff.mode === 'in-app'
                ? t(
                    `当前默认 Provider 为 ${providerName}，可直接在应用内使用「AI 优化」或「按注释修改」，也可复制下方上下文。`,
                    `Active provider is ${providerName}. Run AI Optimize or Comment tasks directly in-app, or copy the context below.`,
                  )
                : t(
                    `在 ${providerName} 中补充任务并发送。`,
                    `Add your instructions in ${providerName} and send.`,
                  )}
      </p>
    </VmDialog>
  );
}

export interface OptimizationRun {
  id: string;
  fileId: string;
  label: string;
  session: WorkspaceSession;
  handle: WorkspaceHandle;
  client: LocalAgentClient;
  started: Promise<{ target: LocalOptimizationTarget; state: LocalAgentState }>;
}

export function WorkspaceOptimizationDialog({
  run,
  locale,
  onClose,
  onSettings,
  apply,
}: {
  run: OptimizationRun;
  locale: Locale;
  onClose(): void;
  onSettings?(): void;
  apply(
    target: LocalOptimizationTarget,
    file: WorkspaceFile,
    retry: boolean,
  ): Promise<void>;
}) {
  const t = (zh: string, en: string) => text(locale, zh, en);
  const [state, setState] = useState<LocalAgentState>({ state: 'running' });
  const [review, setReview] = useState<LocalAgentReview>();
  const [busy, setBusy] = useState(false);
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const [error, setError] = useState('');
  const [disconnected, setDisconnected] = useState(false);
  const pending = useRef(false);
  const { id, fileId, client, session, handle } = run;

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const resolve = async (next: LocalAgentState) => {
      if (!live) return;
      setState(next);
      setDisconnected(false);
      if (next.state === 'running') {
        timer = setTimeout(() => void poll(), 500);
      } else if (next.state === 'review') {
        try {
          const result = await client.request(handle, {
            type: 'review',
            requestId: id,
            fileId,
          });
          if (live && 'before' in result) setReview(result);
          else if (live) setState({ state: 'missing' });
        } catch (cause) {
          if (live) setState({ state: 'failed', message: String(cause) });
        }
      }
    };
    const poll = async () => {
      try {
        const result = await client.request(handle, {
          type: 'status',
          requestId: id,
        });
        if (live && 'state' in result) await resolve(result);
      } catch {
        if (!live) return;
        setDisconnected(true);
        timer = setTimeout(() => void poll(), 1500);
      }
    };
    void run.started.then(
      ({ state: next }) => resolve(next),
      (cause: unknown) => {
        if (live) setState({ state: 'failed', message: String(cause) });
      },
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [run, id, fileId, client, handle]);

  const perform = async (action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(knownAgentError(locale, String(cause)));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const cancel = () =>
    perform(async () => {
      if (state.state === 'unconfirmed') throw new Error('SAVE_UNCONFIRMED');
      if (
        !saveUnconfirmed &&
        (state.state === 'running' || state.state === 'review')
      ) {
        const started = await run.started.catch(() => undefined);
        if (started) {
          const result = await client.request(handle, {
            type: 'cancel',
            requestId: id,
          });
          if ('state' in result && result.state === 'unconfirmed') {
            setState(result);
            throw new Error('SAVE_UNCONFIRMED');
          }
        }
      }
      if ('transactionId' in state)
        session.discardExternalEdit?.(state.transactionId);
      onClose();
    });
  const confirm = () =>
    perform(async () => {
      const { target } = await run.started;
      if (
        'applyMode' in state &&
        state.applyMode === 'agent' &&
        'transactionId' in state
      ) {
        if (!(await session.flush())) throw new Error('SAVE_FAILED');
        if (
          !review ||
          session.trackExternalEdit?.({
            transactionId: state.transactionId,
            label: aiOptimizeLabel(locale),
            before: review.before,
            after: review.after,
          }) === false
        )
          throw new Error('TARGET_CHANGED');
        const result = await client.request(handle, {
          type: 'apply',
          requestId: id,
          transactionId: state.transactionId,
        });
        if (!('state' in result)) throw new Error('INVALID_RESULT');
        setState(result);
        if (result.state === 'failed' || result.state === 'stale')
          session.discardExternalEdit?.(state.transactionId);
        if (result.state === 'applied') {
          await session.syncFromHost();
          onClose();
        }
        return;
      }
      const file = review?.after.find(
        (entry) => workspaceFileId(entry.file) === target.fileId,
      )?.file;
      if (!file) throw new Error('REVIEW_UNAVAILABLE');
      try {
        await apply(target, file, saveUnconfirmed);
      } catch (cause) {
        const message = String(cause);
        if (/TARGET_CHANGED|TARGET_UNAVAILABLE/.test(message)) {
          setState({ state: 'stale', message });
          return;
        }
        setSaveUnconfirmed(message.includes('SAVE_UNCONFIRMED'));
        throw cause;
      }
      onClose();
    });

  return (
    <VmDialog
      title={aiOptimizeLabel(locale)}
      closeLabel={t('关闭', 'Close')}
      className="workspace-agent-dialog"
      data-testid="workspace-ai-optimization"
      onClose={() => void cancel()}
      footer={
        <>
          {state.state === 'running' && (
            <WorkspaceButton disabled={busy} onClick={() => void cancel()}>
              {t('取消任务', 'Cancel task')}
            </WorkspaceButton>
          )}
          {(state.state === 'review' || state.state === 'unconfirmed') && (
            <>
              {!saveUnconfirmed && state.state !== 'unconfirmed' && (
                <WorkspaceButton disabled={busy} onClick={() => void cancel()}>
                  {t('放弃建议', 'Discard proposal')}
                </WorkspaceButton>
              )}
              <WorkspaceButton
                intent="primary"
                disabled={busy || !review}
                onClick={() => void confirm()}
              >
                {saveUnconfirmed || state.state === 'unconfirmed'
                  ? t('重试保存', 'Retry save')
                  : t('应用改动', 'Apply changes')}
              </WorkspaceButton>
            </>
          )}
          {(state.state === 'running' ||
            state.state === 'review' ||
            state.state === 'unconfirmed') &&
            session.getState().contentLocked &&
            session.takeOverEditing && (
              <WorkspaceButton
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    if (
                      !window.confirm(
                        t(
                          '收回编辑权并恢复已开始的提交？未应用的建议将失效。',
                          'Take over editing and recover any started transaction? Unapplied proposals will expire.',
                        ),
                      )
                    )
                      return;
                    await session.takeOverEditing!();
                    await client.request(handle, {
                      type: 'cancel',
                      requestId: id,
                    });
                    if ('transactionId' in state)
                      session.discardExternalEdit?.(state.transactionId);
                    onClose();
                  })
                }
              >
                {t('收回编辑权', 'Take over editing')}
              </WorkspaceButton>
            )}
        </>
      }
    >
      <p>{run.label}</p>
      {state.state === 'running' && (
        <p role="status">
          {disconnected
            ? t(
                '连接中断，正在查询原任务…',
                'Connection interrupted. Checking the original task…',
              )
            : t('正在优化…', 'Optimizing…')}
        </p>
      )}
      {state.state === 'answer' && (
        <p role="status">{t('没有建议改动。', 'No changes suggested.')}</p>
      )}
      {state.state === 'missing' && (
        <p role="alert">
          {t(
            '原任务已失效。请重新发起优化。',
            'The task expired. Start optimization again.',
          )}
        </p>
      )}
      {(state.state === 'failed' || state.state === 'stale') && (
        <p role="alert">{knownAgentError(locale, state.message)}</p>
      )}
      {state.state === 'failed' &&
        onSettings &&
        /DSH_INVALID_PROFILE|AGENT_TOOLS_REQUIRED|AGENT_CLI_NOT_FOUND|AGENT_AUTH_REQUIRED|AGENT_INVALID_BASE_URL|AGENT_MODEL_REQUIRED/.test(
          state.message,
        ) && (
          <WorkspaceButton onClick={onSettings}>
            {t('打开 Agent 设置', 'Open Agent settings')}
          </WorkspaceButton>
        )}
      {state.state === 'failed' &&
        /CODEX_NOT_FOUND|CODEX_UNSUPPORTED|AGENT_CLI_NOT_FOUND|AGENT_CLI_UNSUPPORTED/.test(
          state.message,
        ) &&
        client.chooseExecutable && (
          <WorkspaceButton
            onClick={() =>
              void perform(async () => {
                if (await client.chooseExecutable?.()) onClose();
              })
            }
          >
            {/CODEX_/.test(state.message)
              ? t('选择 Codex CLI', 'Choose Codex CLI')
              : t('选择 Agent CLI', 'Choose Agent CLI')}
          </WorkspaceButton>
        )}
      {error && <p role="alert">{error}</p>}
      {'answer' in state && state.answer && (
        <p className="workspace-agent-answer">{state.answer}</p>
      )}
      {(state.state === 'review' || state.state === 'unconfirmed') &&
        review && (
          <div className="workspace-agent-versions">
            {(['before', 'after'] as const).map((side) => (
              <section key={side}>
                <h3>
                  {side === 'before'
                    ? t('修改前', 'Before')
                    : t('修改后', 'After')}
                </h3>
                <ContentVersionPreview
                  session={session}
                  files={previewFiles(review[side])}
                  versionId={id + '-' + side}
                  fileId={fileId}
                  locale={locale}
                />
              </section>
            ))}
          </div>
        )}
    </VmDialog>
  );
}
