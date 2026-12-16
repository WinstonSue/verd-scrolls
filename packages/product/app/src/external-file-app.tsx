import { DocumentMarkdownHost } from './documents/document-markdown';
import { Copy, Save } from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DocumentAssetContext,
  DocumentResourcesContext,
} from '@w-sue/board-react-text';
import {
  createWorkspaceLink,
  parseWorkspaceLink,
  type WorkspaceFileTarget,
} from '@w-sue/board-common';
import {
  DocumentPage,
  FrameAppMenu,
  InlineFileTitle,
  type InlineFileTitleController,
  VerdFrame,
  WorkspaceButton,
  WorkspaceDesignProvider,
  I18nProvider,
  useI18n,
  useWorkspaceMessage,
  PreviewMountProvider,
  VmDialog,
  type DocumentEditorController,
} from '@w-sue/verd-board-ui';
import {
  openWorkspaceSession,
  workspaceFileId,
  workspaceFileDisplayName,
  splitWorkspaceFileName,
  updateWorkspaceNavigation,
  type WorkspaceFile,
  type WorkspaceHost,
  type WorkspaceSession,
  type WorkspaceSessionSnapshot,
  type ExternalFileBinding,
  type LocalAgentClient,
  type LocalAgentHandoff,
  type LocalOptimizationScope,
} from '@w-sue/verd-board-workspace';
import {
  createCanvasSession,
  type CanvasSession,
} from './canvas/canvas-session';
import { createCanvasInstanceHost } from './canvas/canvas-instance-host';
import { WorkspaceAssetScope } from './documents/workspace-asset-scope';
import { createWorkspaceDocumentPreviewCache } from './documents/workspace-previews';
import {
  applyFileOptimization,
  prepareFileAgentTask,
  startFileOptimization,
  type FileAgentTarget,
} from './documents/file-agent';
import {
  AgentHandoffDialog,
  WorkspaceOptimizationDialog,
  knownAgentError,
  type OptimizationRun,
} from './documents/workspace-agent-dialog';

export type { ExternalFileBinding } from '@w-sue/verd-board-workspace';
export interface ExternalFileActions {
  rename?(stem: string): Promise<string>;
  onRenamed?(listener: (name: string) => void): () => void;
  warnings(): Promise<string[]>;
  readImage(href: string): Promise<Uint8Array>;
  openLink?(href: string): Promise<void>;
  resolve(
    action: 'load-disk' | 'keep-local' | 'save-copy',
    files: { file: WorkspaceFile; path: string }[],
  ): Promise<boolean>;
  setDefaults?(): Promise<void>;
}

/** Edits a physical Markdown document or VerdBoard canvas container. */
export function ExternalFileApp(props: ExternalFileAppProps) {
  return (
    <I18nProvider>
      <PreviewMountProvider>
        <DocumentMarkdownHost>
          <ExternalFileEditor {...props} />
        </DocumentMarkdownHost>
      </PreviewMountProvider>
    </I18nProvider>
  );
}

interface ExternalFileAppProps {
  host: WorkspaceHost;
  binding: ExternalFileBinding;
  actions: ExternalFileActions;
  openLink?(href: string): Promise<void>;
  registerFlush?(flush: () => Promise<void>): () => void;
  closeDialog?(): Promise<void>;
  embedded?: boolean;
  visible?: boolean;
  agent?: LocalAgentClient;
  registerEditor?(controls: ExternalFileEditorControls): () => void;
  onRename?(name: string): void;
}

export interface ExternalFileEditorControls {
  flushEditing(): Promise<void>;
  flushForClose(): Promise<void>;
  resume(): void;
}

function ExternalFileSurface({
  children,
  dialog,
  busy,
  onClose,
}: {
  children: ReactNode;
  dialog: boolean;
  busy: boolean;
  onClose(): void;
}) {
  const { language } = useI18n();
  return (
    <WorkspaceDesignProvider>
      {dialog ? (
        <VmDialog
          className="quick-document-dialog"
          title={language === 'en' ? 'New document' : '新建文档'}
          closeLabel={language === 'en' ? 'Close' : '关闭'}
          busy={busy}
          onClose={onClose}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.key !== 'Escape' ||
              !(event.target instanceof Element) ||
              event.target.closest('dialog, [role="dialog"]') !==
                event.currentTarget
            )
              return;
            // ProseMirror prevents Escape even after its tools decline it.
            if (
              event.defaultPrevented &&
              !event.target.closest('[contenteditable="true"]')
            )
              return;
            event.preventDefault();
            if (!busy) onClose();
          }}
        >
          {children}
        </VmDialog>
      ) : (
        children
      )}
    </WorkspaceDesignProvider>
  );
}

function ExternalFileEditor({
  host,
  binding,
  actions,
  openLink: openExternalLink,
  registerFlush,
  closeDialog,
  embedded = false,
  visible = true,
  agent,
  registerEditor,
  onRename,
}: ExternalFileAppProps) {
  const { language } = useI18n();
  const locale = language === 'en' ? 'en' : 'zh';
  const [displayName, setDisplayName] = useState(binding.displayName);
  const [message, messageHolder] = useWorkspaceMessage();
  useEffect(() => actions.onRenamed?.(setDisplayName), [actions]);
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const liveEditor = useRef({ visible, session });
  liveEditor.current = { visible, session };
  const [state, setState] = useState<WorkspaceSessionSnapshot | null>(null);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [activeId, setActiveId] = useState(binding.rootFileId);
  const [navigation, setNavigation] = useState<{
    requestId: number;
    target: WorkspaceFileTarget;
  }>();
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<LocalAgentHandoff>();
  const handoffPending = useRef(false);
  const [optimization, setOptimization] = useState<OptimizationRun>();
  const busyOperation = useRef(false);
  const [restore, setRestore] = useState<{
    revision: number;
    selection?: import('@w-sue/verd-board-ui').DocumentSelection;
  }>();
  const canvasSession = useRef<CanvasSession | null>(null);
  const fileTitle = useRef<InlineFileTitleController>(null);
  const fileMenu = useRef<HTMLButtonElement>(null);
  const documentController = useRef<DocumentEditorController | null>(null);
  const canvasController = useRef<
    import('@w-sue/verd-board-ui').FrameCanvasController | null
  >(null);
  const dialogFocused = useRef(false);
  const inDialog = !!closeDialog;
  const onDocumentReady = useCallback(
    (controller: DocumentEditorController | null) => {
      documentController.current = controller;
      if (
        !(inDialog || embedded) ||
        !controller ||
        dialogFocused.current ||
        !liveEditor.current.visible
      )
        return;
      requestAnimationFrame(() => {
        if (
          documentController.current !== controller ||
          dialogFocused.current ||
          !liveEditor.current.visible
        )
          return;
        dialogFocused.current = true;
        controller.focus('start');
      });
    },
    [inDialog, embedded],
  );
  useEffect(() => {
    if (visible) onDocumentReady(documentController.current);
  }, [onDocumentReady, visible]);
  const flushEditors = useCallback(async () => {
    const text = await documentController.current?.flushEditing();
    if (text && text.status !== 'completed' && text.status !== 'noop')
      throw new Error('文档编辑尚未提交，请重试');
    const canvas = await canvasController.current?.flushEditing();
    if (canvas?.status === 'rejected')
      throw new Error(canvas.message || '画布编辑尚未提交，请重试');
  }, []);
  const flushEditing = useCallback(async () => {
    await fileTitle.current?.flush();
    await flushEditors();
  }, [flushEditors]);
  const pendingCloseFlush = useRef<
    | {
        session: WorkspaceSession;
        promise: Promise<void>;
      }
    | undefined
  >(undefined);
  const flushForClose = useCallback(
    (value: WorkspaceSession) => {
      if (pendingCloseFlush.current?.session === value)
        return pendingCloseFlush.current.promise;
      const promise = (async () => {
        try {
          await flushEditing();
          value.freeze();
          if (!(await value.flush()))
            throw new Error('文件仍有未保存的修改或冲突');
        } catch (cause) {
          value.unfreeze();
          throw cause;
        }
      })().finally(() => {
        if (pendingCloseFlush.current?.promise === promise)
          pendingCloseFlush.current = undefined;
      });
      pendingCloseFlush.current = { session: value, promise };
      return promise;
    },
    [flushEditing],
  );
  useLayoutEffect(
    () =>
      registerEditor?.({
        flushEditing,
        async flushForClose() {
          if (busyOperation.current)
            throw new Error('编辑器正在处理另一项操作，请稍后重试');
          if (session) await flushForClose(session);
        },
        resume: () => session?.unfreeze(),
      }),
    [flushEditing, flushForClose, registerEditor, session],
  );
  useEffect(() => {
    let cancelled = false;
    let opened: WorkspaceSession | undefined;
    let unsubscribe: (() => void) | undefined;
    let shutdown: (() => void) | undefined;
    setSession(null);
    setState(null);
    void openWorkspaceSession(host, binding.handle).then(
      (value) => {
        opened = value;
        if (cancelled) {
          value.dispose();
          return;
        }
        canvasSession.current = createCanvasSession({ session: value });
        const update = () => {
          const next = value.getState();
          setActiveId((id) =>
            next.files.has(id) || next.documents.has(id)
              ? id
              : (next.files.keys().next().value ??
                next.documents.keys().next().value ??
                binding.rootFileId),
          );
          setState(next);
          void actions
            .warnings()
            .then(setWarnings, (cause) => setError(String(cause)));
        };
        unsubscribe = value.subscribe(update);
        shutdown = host.onShutdown?.(
          () => flushForClose(value),
          () => value.unfreeze(),
        );
        const initial = value.getState();
        const savedId = initial.session.activeTabId;
        setActiveId(
          savedId &&
            (initial.files.has(savedId) || initial.documents.has(savedId))
            ? savedId
            : binding.rootFileId,
        );
        setSession(value);
        update();
      },
      (cause) => {
        if (!cancelled) setError(String(cause));
      },
    );
    return () => {
      cancelled = true;
      unsubscribe?.();
      shutdown?.();
      canvasSession.current?.dispose();
      canvasSession.current = null;
      opened?.dispose();
    };
  }, [host, binding, actions, revision, flushForClose]);
  useEffect(() => {
    if (!session || host.onShutdown) return;
    const flush = async () => {
      await flushEditing();
      if (!(await session.flush()))
        throw new Error('文件仍有未保存的修改或冲突');
    };
    const release = registerFlush?.(flush);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const snapshot = session.getState();
      if (
        snapshot.dirty ||
        snapshot.saveStatus === 'saving' ||
        snapshot.saveStatus === 'error'
      ) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    const pageHide = () => void flush().catch(() => {});
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', pageHide);
    return () => {
      release?.();
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', pageHide);
    };
  }, [session, host, registerFlush, flushEditing]);
  useEffect(() => {
    if (
      !session ||
      !state ||
      state.mutationsPaused ||
      state.session.activeTabId === activeId ||
      (!state.files.has(activeId) && !state.documents.has(activeId))
    )
      return;
    session.setSessionState(
      updateWorkspaceNavigation(state.session, {
        tabs: [{ fileId: activeId }],
        activeTabId: activeId,
        activeView: 'file',
      }),
    );
  }, [session, state, activeId]);
  const chooseFile = (fileId: string) => {
    if (!session) return;
    session.setSessionState(
      updateWorkspaceNavigation(session.getState().session, {
        tabs: [{ fileId }],
        activeTabId: fileId,
        activeView: 'file',
      }),
    );
    setActiveId(fileId);
  };
  const instanceHost = useMemo(
    () =>
      session
        ? createCanvasInstanceHost(session, () => canvasSession.current)
        : undefined,
    [session],
  );
  const history = useMemo(
    () => ({
      canUndo: () => session?.getState().canUndo ?? false,
      canRedo: () => session?.getState().canRedo ?? false,
      busy: () => busy,
      undo: async () => {
        const result = await session?.undo();
        if (result?.restored?.fileId) setActiveId(result.restored.fileId);
        if (result?.restored?.selection)
          setRestore({
            revision: Date.now(),
            selection: result.restored
              .selection as import('@w-sue/verd-board-ui').DocumentSelection,
          });
      },
      redo: async () => {
        const result = await session?.redo();
        if (result?.restored?.fileId) setActiveId(result.restored.fileId);
        if (result?.restored?.selection)
          setRestore({
            revision: Date.now(),
            selection: result.restored
              .selection as import('@w-sue/verd-board-ui').DocumentSelection,
          });
      },
    }),
    [session, busy],
  );
  const imageUrls = useMemo(
    () => new Map<string, Promise<string>>(),
    [binding],
  );
  useEffect(
    () => () => {
      for (const value of imageUrls.values())
        void value.then(URL.revokeObjectURL, () => {});
    },
    [imageUrls],
  );
  const resolveImage = useCallback(
    async (src: string) => {
      if (/^(data:|blob:)/i.test(src)) return src;
      if (/^https?:/i.test(src)) return src;
      let result = imageUrls.get(src);
      if (!result) {
        result = actions.readImage(src).then((content) => {
          const ext = src.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
          const mime =
            ext === 'svg'
              ? 'image/svg+xml'
              : ext === 'jpg'
                ? 'image/jpeg'
                : `image/${ext}`;
          return URL.createObjectURL(
            new Blob([content as BlobPart], { type: mime }),
          );
        });
        imageUrls.set(src, result);
      }
      return result;
    },
    [imageUrls, actions],
  );
  const previews = useMemo(createWorkspaceDocumentPreviewCache, [session]);
  const previewScroll = useMemo(
    () => new Map<string, { top: number; left: number }>(),
    [session],
  );

  const run = async (task: () => Promise<unknown>) => {
    if (busyOperation.current) return;
    busyOperation.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(String(cause));
    } finally {
      busyOperation.current = false;
      setBusy(false);
    }
  };
  const openLink = (href: string) =>
    run(async () => {
      const target = parseWorkspaceLink(href, activeId);
      if (target) {
        if (target.kind === 'folder')
          throw new Error('独立文件不包含工作区文件夹');
        if (
          !state?.files.has(target.fileId) &&
          !state?.documents.has(target.fileId)
        )
          throw new Error('目标不在当前文件内');
        await flushEditing();
        chooseFile(target.fileId);
        setNavigation({ requestId: Date.now(), target });
      } else await (openExternalLink ?? actions.openLink)?.(href);
    });
  const resolve = (action: 'load-disk' | 'keep-local' | 'save-copy') =>
    run(async () => {
      if (!session) return;
      await flushEditing();
      session.freeze();
      const current = session.getState();
      const local = [
        ...current.files.values(),
        ...current.documents.values(),
      ].map(({ file, path }) => ({ file, path }));
      try {
        if (await actions.resolve(action, local)) {
          if (action !== 'save-copy') setRevision((r) => r + 1);
        }
      } finally {
        session.unfreeze();
      }
    });
  const save = () =>
    run(async () => {
      if (!session) return;
      await flushEditing();
      if (!(await session.flush()))
        throw new Error('保存失败，请处理文件冲突后重试');
    });
  const dismissDialog = () => {
    if (!closeDialog) return;
    void run(async () => {
      try {
        if (session) await flushForClose(session);
        await closeDialog();
      } catch (cause) {
        session?.unfreeze();
        throw cause;
      }
    });
  };
  const saveShortcut = useRef<(copy: boolean) => void>(() => {});
  saveShortcut.current = (copy) => {
    if (!busy) void (copy ? resolve('save-copy') : save());
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        !liveEditor.current.visible ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.key.toLowerCase() !== 's'
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.isComposing) saveShortcut.current(event.shiftKey);
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, []);
  const assertAgentEditor = () => {
    if (
      !session ||
      liveEditor.current.session !== session ||
      !liveEditor.current.visible
    )
      throw new Error('WORKSPACE_CHANGED');
    const current = session.getState();
    if (current.readonly || current.mutationsPaused || busyOperation.current)
      throw new Error('SAVE_FAILED');
    return session;
  };
  const prepareAgent = async (task: string, target: FileAgentTarget) => {
    const owner = assertAgentEditor();
    await flushEditing();
    if (!(await owner.flush())) throw new Error('SAVE_FAILED');
    await owner.syncFromHost();
    assertAgentEditor();
    return prepareFileAgentTask(owner.getState(), task, target);
  };
  const startAgent = async (fileId?: string, selection?: string[]) => {
    if (!agent || handoffPending.current) return;
    handoffPending.current = true;
    setHandoff(undefined);
    try {
      const frame = canvasController.current?.getActiveController();
      const document = documentController.current;
      const text = !fileId ? document?.getSelectedText?.() : undefined;
      const cellIds =
        selection ?? (!fileId ? frame?.runtime.selection.ids : undefined);
      const { request } = await prepareAgent(
        locale === 'zh'
          ? '基于以下 VerdBoard 上下文处理我接下来描述的任务。'
          : 'Use the following VerdBoard context for the task I describe next.',
        {
          kind: 'file',
          fileId: fileId ?? frame?.getActionContext().fileId ?? activeId,
          text: text || undefined,
          cellIds: cellIds?.length ? [...cellIds] : undefined,
          documentContent: text ? document?.getDocument().content : undefined,
        },
      );
      const result = await agent.request(binding.handle, {
        type: 'handoff',
        task: request,
      });
      assertAgentEditor();
      if (!('prompt' in result)) throw new Error('WORKSPACE_CHANGED');
      if (result.mode === 'started') {
        void message.success(
          locale === 'zh'
            ? '已在 T3 Code 创建线程'
            : 'Thread started in T3 Code',
        );
        return;
      }
      if (result.url && agent.openHandoff) {
        try {
          await agent.openHandoff(result.url);
          return;
        } catch {
          // Preserve the generated context when the protocol handler fails.
        }
      }
      if (result.mode === 'clipboard') {
        try {
          if (!navigator.clipboard) throw new Error('Clipboard unavailable');
          await navigator.clipboard.writeText(result.prompt);
          void message.success(
            locale === 'zh' ? '已复制 Agent 上下文' : 'Agent context copied',
          );
          return;
        } catch {
          // Fall back to handoff dialog when clipboard is unavailable.
        }
      }
      setHandoff(result);
    } catch (cause) {
      if (liveEditor.current.visible)
        setError(knownAgentError(locale, String(cause)));
    } finally {
      handoffPending.current = false;
    }
  };
  const optimize = (fileId: string, scope: LocalOptimizationScope) => {
    if (
      !agent ||
      !session ||
      optimization?.session === session ||
      !visible ||
      busy ||
      state?.mutationsPaused
    )
      return;
    const document =
      scope.kind === 'document'
        ? documentController.current?.getDocument().content
        : undefined;
    if (scope.kind === 'document' && !document) return;
    setOptimization(
      startFileOptimization(
        {
          session,
          handle: binding.handle,
          client: agent,
          fileId,
          label: displayName,
        },
        scope,
        locale,
        prepareAgent,
        document,
      ),
    );
  };
  const canUseAgent =
    !!agent && visible && !busy && !state?.readonly && !state?.mutationsPaused;
  const saveState =
    state?.saveStatus === 'error'
      ? 'error'
      : state?.saveStatus === 'saving'
        ? 'saving'
        : state?.dirty
          ? 'dirty'
          : 'saved';
  const entry = state?.documents.get(activeId) ?? state?.files.get(activeId);
  const conflicted =
    state &&
    [...state.files.values(), ...state.documents.values()].some(
      (entry) => entry.conflicted,
    );
  const Container = embedded ? 'section' : 'main';
  return (
    <ExternalFileSurface dialog={inDialog} busy={busy} onClose={dismissDialog}>
      <Container
        className="external-file-app"
        data-testid="external-file-editor"
      >
        {messageHolder}
        {visible && handoff && (
          <AgentHandoffDialog
            locale={locale}
            handoff={handoff}
            onClose={() => setHandoff(undefined)}
          />
        )}
        {visible && optimization && optimization.session === session && (
          <WorkspaceOptimizationDialog
            run={optimization}
            locale={locale}
            onClose={() => setOptimization(undefined)}
            apply={async (target, file, retry) => {
              if (
                !session ||
                liveEditor.current.session !== session ||
                !liveEditor.current.visible
              )
                throw new Error('WORKSPACE_CHANGED');
              await applyFileOptimization(
                session,
                target,
                file,
                retry,
                locale,
                prepareAgent,
              );
            }}
          />
        )}
        <header className="external-file-app__header">
          <div className="external-file-app__identity">
            <InlineFileTitle
              ref={fileTitle}
              title={workspaceFileDisplayName(displayName)}
              extension={splitWorkspaceFileName(displayName).extension}
              locale={locale}
              disabled={busy || state?.mutationsPaused}
              onRename={
                session && actions.rename && !state?.readonly
                  ? async (stem) => {
                      await flushEditors();
                      session.freeze();
                      try {
                        if (!(await session.flush()))
                          throw new Error('文件仍有未保存的修改或冲突');
                        const name = await actions.rename!(stem);
                        setDisplayName(name);
                        onRename?.(name);
                      } finally {
                        session.unfreeze();
                      }
                    }
                  : undefined
              }
            />
            <span
              className="external-file-app__status"
              role="status"
              data-save-state={saveState}
            >
              {
                {
                  error: locale === 'zh' ? '保存失败' : 'Save failed',
                  saving: locale === 'zh' ? '正在保存…' : 'Saving…',
                  dirty: locale === 'zh' ? '尚未保存' : 'Unsaved',
                  saved: locale === 'zh' ? '已保存' : 'Saved',
                }[saveState]
              }
            </span>
          </div>
          <div className="external-file-app__actions">
            {embedded ? (
              visible && (
                <FrameAppMenu
                  testId="quick-file-more"
                  buttonRef={fileMenu}
                  items={[
                    {
                      id: 'save',
                      label: locale === 'zh' ? '保存' : 'Save',
                      icon: Save,
                      group: 'file',
                      disabled: !session || busy,
                      onSelect: save,
                    },
                    {
                      id: 'save-copy',
                      label: locale === 'zh' ? '另存副本' : 'Save a copy',
                      icon: Copy,
                      group: 'file',
                      disabled: !session || busy,
                      onSelect: () => resolve('save-copy'),
                    },
                  ]}
                />
              )
            ) : (
              <>
                <WorkspaceButton
                  type="button"
                  intent="primary"
                  disabled={!session || busy}
                  onClick={() => {
                    void save();
                  }}
                >
                  {locale === 'zh' ? '保存' : 'Save'}
                </WorkspaceButton>
                <WorkspaceButton
                  type="button"
                  intent="secondary"
                  disabled={busy}
                  onClick={() => void resolve('save-copy')}
                >
                  {locale === 'zh' ? '另存副本' : 'Save a copy'}
                </WorkspaceButton>
              </>
            )}
            {actions.setDefaults && (
              <WorkspaceButton
                type="button"
                intent="ghost"
                onClick={() => void run(() => actions.setDefaults!())}
              >
                {locale === 'zh' ? '设置默认打开方式' : 'Set default app'}
              </WorkspaceButton>
            )}
          </div>
        </header>
        {warnings.length > 0 && (
          <div
            className="external-file-app__notice external-file-app__notice--warning"
            role="status"
          >
            部分格式在保存为 Markdown 时会转换：{warnings.join('；')}
          </div>
        )}
        {error && (
          <div
            className="external-file-app__notice external-file-app__notice--error"
            role="alert"
          >
            {error}
          </div>
        )}
        {conflicted && (
          <div
            className="external-file-app__notice external-file-app__notice--conflict"
            role="alert"
          >
            <span className="external-file-app__notice-text">
              {locale === 'zh'
                ? '原文件已在其他程序中修改。'
                : 'The original file changed in another app.'}
            </span>
            <div className="external-file-app__notice-actions">
              <WorkspaceButton
                type="button"
                intent="secondary"
                disabled={busy}
                onClick={() => void resolve('load-disk')}
              >
                {locale === 'zh' ? '重新载入整个文件' : 'Reload entire file'}
              </WorkspaceButton>
              <WorkspaceButton
                type="button"
                intent="secondary"
                disabled={busy}
                onClick={() => void resolve('keep-local')}
              >
                {locale === 'zh' ? '保留当前内容' : 'Keep current content'}
              </WorkspaceButton>
              <WorkspaceButton
                type="button"
                intent="ghost"
                disabled={busy}
                onClick={() => void resolve('save-copy')}
              >
                {locale === 'zh' ? '另存副本' : 'Save a copy'}
              </WorkspaceButton>
            </div>
          </div>
        )}
        {state && state.files.size + state.documents.size > 1 && (
          <nav
            className="external-file-app__pages"
            aria-label={locale === 'zh' ? '文件内页面' : 'Pages in file'}
          >
            {[...state.files.values(), ...state.documents.values()].map(
              ({ file }) => {
                const pageId = workspaceFileId(file);
                const active = pageId === activeId;
                const label = workspaceFileDisplayName(
                  (file.format === 'verd-frame'
                    ? file.frame.name
                    : file.title) || pageId,
                );
                return (
                  <WorkspaceButton
                    type="button"
                    key={pageId}
                    intent={active ? 'secondary' : 'ghost'}
                    className="external-file-app__page"
                    title={label}
                    disabled={busy || state.mutationsPaused}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => chooseFile(pageId)}
                  >
                    <span>{label}</span>
                  </WorkspaceButton>
                );
              },
            )}
          </nav>
        )}
        {state && session && entry && (
          <WorkspaceAssetScope session={session}>
            <div className="external-file-app__content">
              {entry.file.format === 'verd-document' ? (
                <ExternalDocumentAssets
                  markdown={binding.kind === 'markdown'}
                  resolve={resolveImage}
                >
                  <DocumentPage
                    showSaveStatus={false}
                    value={entry.file.text}
                    title={entry.file.title}
                    locale={embedded || inDialog ? locale : 'zh'}
                    readonly={busy || state.mutationsPaused}
                    history={history}
                    restore={restore}
                    onReady={onDocumentReady}
                    onStartAgent={
                      canUseAgent ? () => void startAgent() : undefined
                    }
                    onOptimize={
                      canUseAgent
                        ? (range) =>
                            optimize(activeId, { kind: 'document', range })
                        : undefined
                    }
                    navigation={
                      navigation?.target.fileId === activeId
                        ? navigation
                        : undefined
                    }
                    onOpenLink={(href) => {
                      void openLink(href);
                    }}
                    onChange={(change) => {
                      const live = session
                        .getState()
                        .documents.get(activeId)?.file;
                      if (!live) return;
                      return session.apply({
                        type: 'file',
                        file: { ...live, text: change.value },
                        history: {
                          group: change.historyGroup,
                          selectionBefore: change.selectionBefore,
                          selectionAfter: change.selectionAfter,
                          name: change.source,
                        },
                      });
                    }}
                  />
                </ExternalDocumentAssets>
              ) : (
                <VerdFrame
                  showSaveStatus={false}
                  instanceHost={instanceHost}
                  suspended={!visible}
                  onStartAgent={
                    canUseAgent ? () => void startAgent() : undefined
                  }
                  onAgentSelection={
                    canUseAgent
                      ? (fileId, ids) => void startAgent(fileId, ids)
                      : undefined
                  }
                  onOptimizeNodes={
                    canUseAgent
                      ? (fileId, ids) =>
                          optimize(fileId, { kind: 'nodes', ids })
                      : undefined
                  }
                  onOptimizeLayout={
                    canUseAgent
                      ? (fileId, selection) =>
                          optimize(fileId, { kind: 'layout', selection })
                      : undefined
                  }
                  onExportNative={() => {
                    void resolve('save-copy');
                  }}
                  value={{ store: state.store }}
                  frameId={activeId}
                  readonly={busy || state.mutationsPaused}
                  history={history}
                  onReady={(value) => {
                    canvasController.current = value;
                  }}
                  onChange={(change) => {
                    void session
                      .apply({ type: 'store', store: change.snapshot.store })
                      .then((result) => {
                        if (!result.ok)
                          setError(
                            result.diagnostics.map((d) => d.message).join('; '),
                          );
                      });
                  }}
                  navigation={
                    navigation?.target.fileId === activeId
                      ? navigation
                      : undefined
                  }
                  linkHost={{
                    createLink: (target) =>
                      createWorkspaceLink({
                        kind: 'cell',
                        fileId: target.frameId,
                        cellId: target.cellId,
                      }),
                    openLink: (href) => {
                      void openLink(href);
                    },
                  }}
                  onOpenFrame={(fileId) => {
                    void openLink(
                      createWorkspaceLink({ kind: 'file', fileId }),
                    );
                  }}
                  documentReferences={previews({
                    snapshot: state,
                    locale: 'zh',
                    open: (fileId, anchor) => {
                      void openLink(
                        createWorkspaceLink(
                          anchor
                            ? { kind: 'heading', fileId, slug: anchor }
                            : { kind: 'file', fileId },
                        ),
                      );
                    },
                    openLink: (href) => {
                      void openLink(href);
                    },
                    scroll: previewScroll,
                    path: [activeId],
                    instance: 'external',
                    active: visible,
                    history,
                    edit: (id, change) => {
                      const live = session.getState().documents.get(id)?.file;
                      if (!live) return;
                      return session.apply({
                        type: 'file',
                        file: { ...live, text: change.value },
                      });
                    },
                  })}
                />
              )}
            </div>
          </WorkspaceAssetScope>
        )}
        {!entry && state && (
          <div role="alert">
            {state.diagnostics.map((d) => d.message).join('；') ||
              '文件内容无法编辑'}
          </div>
        )}
      </Container>
    </ExternalFileSurface>
  );
}

function ExternalDocumentAssets({
  markdown,
  resolve,
  children,
}: {
  markdown: boolean;
  resolve(source: string): Promise<string>;
  children: ReactNode;
}) {
  const inherited = useContext(DocumentAssetContext);
  const resources = useContext(DocumentResourcesContext);
  return (
    <DocumentAssetContext.Provider value={markdown ? resolve : inherited}>
      <DocumentResourcesContext.Provider
        value={markdown ? markdownResources : resources}
      >
        {children}
      </DocumentResourcesContext.Provider>
    </DocumentAssetContext.Provider>
  );
}

const markdownResources = {};
