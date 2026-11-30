import { useEffect, useRef, useState } from 'react';
import type { BoardTextNode } from '@sue/board-common';
import {
  agentLaunchLabel,
  aiOptimizeLabel,
  VmDialog,
  WorkspaceButton,
} from '@sue/verd-board-ui';
import {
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
} from '@sue/verd-board-workspace';
import { ContentVersionPreview } from './version-preview';

export type AgentTarget =
  | {
      kind: 'file';
      fileId: string;
      text?: string;
      cellIds?: string[];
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
function previewFiles(entries: LocalAgentPreviewFile[]) {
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
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(!handoff.url);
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
            <a href={handoff.url}>{t('打开 Codex', 'Open Codex')}</a>
          )}
          <WorkspaceButton
            onClick={() => {
              if (navigator.clipboard)
                void navigator.clipboard.writeText(handoff.prompt).then(
                  () => setCopied(true),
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
        {copied
          ? t('上下文已复制。', 'Context copied.')
          : t(
              '在 Codex 中补充任务并发送。',
              'Add your instructions in Codex and send.',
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
      if (
        !saveUnconfirmed &&
        (state.state === 'running' || state.state === 'review')
      ) {
        const started = await run.started.catch(() => undefined);
        if (started)
          await client.request(handle, { type: 'cancel', requestId: id });
      }
      onClose();
    });
  const confirm = () =>
    perform(async () => {
      const { target } = await run.started;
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
          {state.state === 'review' && (
            <>
              {!saveUnconfirmed && (
                <WorkspaceButton disabled={busy} onClick={() => void cancel()}>
                  {t('放弃建议', 'Discard proposal')}
                </WorkspaceButton>
              )}
              <WorkspaceButton
                intent="primary"
                disabled={busy || !review}
                onClick={() => void confirm()}
              >
                {saveUnconfirmed
                  ? t('重试保存', 'Retry save')
                  : t('应用改动', 'Apply changes')}
              </WorkspaceButton>
            </>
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
        state.message.includes('AGENT_TOOLS_REQUIRED') && (
          <WorkspaceButton onClick={onSettings}>
            {t('打开 Agent 设置', 'Open Agent settings')}
          </WorkspaceButton>
        )}
      {state.state === 'failed' &&
        /CODEX_NOT_FOUND|CODEX_UNSUPPORTED/.test(state.message) &&
        client.chooseExecutable && (
          <WorkspaceButton
            onClick={() =>
              void perform(async () => {
                if (await client.chooseExecutable?.()) onClose();
              })
            }
          >
            {t('选择 Codex CLI', 'Choose Codex CLI')}
          </WorkspaceButton>
        )}
      {error && <p role="alert">{error}</p>}
      {'answer' in state && state.answer && (
        <p className="workspace-agent-answer">{state.answer}</p>
      )}
      {state.state === 'review' && review && (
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
