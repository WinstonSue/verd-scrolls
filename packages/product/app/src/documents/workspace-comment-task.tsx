import { useEffect, useRef, useState } from 'react';
import { VmDialog, WorkspaceButton } from '@w-sue/verd-board-ui';
import {
  workspaceFileId,
  type LocalAgentClient,
  type LocalAgentState,
  type LocalAgentReview,
  type WorkspaceHandle,
  type WorkspaceSession,
} from '@w-sue/verd-board-workspace';
import { ContentVersionPreview } from './version-preview';
import { knownAgentError, previewFiles } from './workspace-agent-dialog';

export interface CommentTaskRun {
  id: string;
  fileId: string;
  session: WorkspaceSession;
  handle: WorkspaceHandle;
  client: LocalAgentClient;
  started: Promise<LocalAgentState>;
}

export function WorkspaceCommentTaskDialog({
  run,
  locale,
  onClose,
}: {
  run: CommentTaskRun;
  locale: 'zh' | 'en';
  onClose(): void;
}) {
  const zh = locale === 'zh';
  const [state, setState] = useState<LocalAgentState>({ state: 'running' });
  const [review, setReview] = useState<LocalAgentReview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const receive = async (next: LocalAgentState) => {
      if (!live) return;
      setState(next);
      if (next.state === 'review') {
        const result = await run.client.request(run.handle, {
          type: 'review',
          requestId: run.id,
          fileId: run.fileId,
        });
        if (live && 'before' in result) setReview(result);
      }
      if (next.state === 'running' || next.state === 'applying')
        timer = setTimeout(() => void poll(), 1000);
    };
    const poll = async () => {
      try {
        const result = await run.client.request(run.handle, {
          type: 'status',
          requestId: run.id,
        });
        if ('state' in result) await receive(result);
      } catch (cause) {
        if (!live) return;
        setError(knownAgentError(locale, String(cause)));
        timer = setTimeout(() => void poll(), 1500);
      }
    };
    void run.started.then(receive).catch((cause: unknown) => {
      if (live) {
        setState({ state: 'failed', message: String(cause) });
        setError(knownAgentError(locale, String(cause)));
      }
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [run, locale]);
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
  const close = () =>
    void perform(async () => {
      if (state.state === 'unconfirmed') throw new Error('SAVE_UNCONFIRMED');
      await run.started.catch(() => undefined);
      const result = await run.client.request(run.handle, {
        type: 'cancel',
        requestId: run.id,
      });
      if ('state' in result && result.state === 'unconfirmed') {
        setState(result);
        throw new Error('SAVE_UNCONFIRMED');
      }
      if ('transactionId' in state)
        run.session.discardExternalEdit?.(state.transactionId);
      onClose();
    });
  const unhandled =
    'unhandledCommentIds' in state ? state.unhandledCommentIds : undefined;
  const confirm = () =>
    void perform(async () => {
      if (!('transactionId' in state)) return;
      if (!(await run.session.flush())) throw new Error('SAVE_FAILED');
      if (
        !review ||
        run.session.trackExternalEdit?.({
          transactionId: state.transactionId,
          label: zh ? '按评论修改' : 'Apply comments',
          before: review.before,
          after: review.after,
        }) === false
      )
        throw new Error('TARGET_CHANGED');
      const result = await run.client.request(run.handle, {
        type: 'apply',
        requestId: run.id,
        transactionId: state.transactionId,
      });
      if (!('state' in result)) throw new Error('INVALID_RESULT');
      setState(result);
      if (result.state === 'failed' || result.state === 'stale')
        run.session.discardExternalEdit?.(state.transactionId);
      if (result.state === 'applied') {
        await run.session.syncFromHost();
        onClose();
      }
    });
  const after = review?.after.find(
    ({ file }) => workspaceFileId(file) === run.fileId,
  )?.file;
  const before = review?.before.find(
    ({ file }) => workspaceFileId(file) === run.fileId,
  )?.file;
  const afterComments =
    after && after.format !== 'verd-markdown' ? after.comments : undefined;
  const beforeComments =
    before && before.format !== 'verd-markdown' ? before.comments : undefined;
  const replies =
    afterComments?.flatMap((thread) =>
      thread.messages
        .filter(
          (message) =>
            !beforeComments?.some((old) =>
              old.messages.some(({ id }) => id === message.id),
            ),
        )
        .map((message) => ({ label: thread.messages[0]?.body ?? '', message })),
    ) ?? [];
  return (
    <VmDialog
      title={zh ? '按评论修改' : 'Apply comments'}
      closeLabel={zh ? '关闭' : 'Close'}
      onClose={close}
      className="workspace-agent-dialog"
      data-testid="workspace-comment-task"
      footer={
        <>
          {(state.state === 'running' ||
            state.state === 'review' ||
            state.state === 'unconfirmed') &&
            run.session.takeOverEditing && (
              <WorkspaceButton
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    if (
                      !window.confirm(
                        zh
                          ? '收回编辑权并恢复已开始的提交？未应用的建议将失效。'
                          : 'Take over editing and recover any started transaction? Unapplied proposals will expire.',
                      )
                    )
                      return;
                    await run.session.takeOverEditing!();
                    await run.client.request(run.handle, {
                      type: 'cancel',
                      requestId: run.id,
                    });
                    if ('transactionId' in state)
                      run.session.discardExternalEdit?.(state.transactionId);
                    onClose();
                  })
                }
              >
                {zh ? '收回编辑权' : 'Take over editing'}
              </WorkspaceButton>
            )}
          <WorkspaceButton disabled={busy} onClick={close}>
            {zh ? '放弃并关闭' : 'Discard and close'}
          </WorkspaceButton>
          {(state.state === 'review' || state.state === 'unconfirmed') && (
            <WorkspaceButton
              intent="primary"
              disabled={busy || !review || !!unhandled?.length}
              onClick={confirm}
            >
              {state.state === 'unconfirmed'
                ? zh
                  ? '确认原次提交'
                  : 'Confirm original transaction'
                : zh
                  ? '应用改动'
                  : 'Apply changes'}
            </WorkspaceButton>
          )}
        </>
      }
    >
      {state.state === 'running' && (
        <p role="status">
          {zh
            ? 'Agent 正在处理，工作区已暂停人工编辑。'
            : 'Agent is working. Workspace editing is paused.'}
        </p>
      )}
      {'answer' in state && (
        <p className="workspace-agent-answer">{state.answer}</p>
      )}
      {'message' in state && (
        <p role="alert">{knownAgentError(locale, state.message)}</p>
      )}
      {!!unhandled?.length && (
        <p role="alert">
          {zh
            ? '以下评论缺少处理说明，不能应用：'
            : 'Missing processing notes; cannot apply: '}
          {unhandled
            .map(
              (id) =>
                beforeComments?.find((thread) => thread.id === id)?.messages[0]
                  ?.body ?? (zh ? '评论' : 'Comment'),
            )
            .join('\n')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {review && (
        <div className="workspace-agent-versions">
          {(['before', 'after'] as const).map((side) => (
            <section key={side}>
              <h3>
                {side === 'before'
                  ? zh
                    ? '修改前'
                    : 'Before'
                  : zh
                    ? '修改后'
                    : 'After'}
              </h3>
              <ContentVersionPreview
                session={run.session}
                files={previewFiles(review[side])}
                versionId={run.id + side}
                fileId={run.fileId}
                locale={locale}
              />
            </section>
          ))}
        </div>
      )}
      {replies.map(({ label, message }) => (
        <article key={message.id}>
          <strong>
            {zh ? 'Agent 处理说明' : 'Agent processing note'} · {label}
          </strong>
          <p>{message.body}</p>
          <small>
            {zh
              ? '保持未解决，应用后请检查内容。'
              : 'Remains open. Review the content after applying.'}
          </small>
        </article>
      ))}
    </VmDialog>
  );
}
