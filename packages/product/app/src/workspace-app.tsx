import { DocumentMarkdownHost } from './documents/document-markdown';
import {
  withCommentAnchor,
  isBoardTextDocument,
  deriveBoardTextPlainText,
  type CommentAnchor,
  type CommentThread,
} from '@w-sue/board-common';
import type {
  CommentNavigation,
  CommentSurfaceProps,
} from '@w-sue/verd-board-ui';
import { resolveTextCommentAnchor } from '@w-sue/board-react-text/schema';
import {
  WorkspaceCommentTaskDialog,
  type CommentTaskRun,
} from './documents/workspace-comment-task';
import { VersionHistoryPanel } from './documents/version-history-panel';
import {
  ProductHome,
  ProductNav,
  ProductQuickFiles,
  ProductWorkspaceDialog,
  type ProductNavigationHost,
  type ProductPage,
  type WorkspaceFileOpenTarget,
} from './product-navigation';
import { useQuickFileTabs } from './quick-file-tabs';
import type { VersionScope } from '@w-sue/verd-board-workspace';
import { enterDocumentPresentation } from './documents/presentation-entry';
import { isWorkspaceContentPath } from '@w-sue/verd-board-workspace';
import { captureTrashMove } from './session/workspace-trash-feedback';
import { createWorkspaceSkillsModel } from './management/workspace-skills-model';
import { findFoldersById } from '@w-sue/verd-board-workspace';
import {
  WorkspaceManagementResize,
  WorkspaceManagementToggle,
  WorkspaceManagementViewport,
} from './management/workspace-management-slots';
import { WorkspaceSwitcher } from './management/workspace-switcher';
import { VersionSettingsPanel } from './documents/version-settings-panel';
import {
  DocumentRelativeAssetScope,
  WorkspaceAssetScope,
  storeWorkspaceMarkdownImage,
} from './documents/workspace-asset-scope';
import {
  OrdinaryResourceReader,
  ordinaryResourceMime,
} from './documents/ordinary-resources';
import { storeAttachment, inlineFileAssets } from '@w-sue/verd-board-workspace';
import { ContentTools } from './documents/content-tools';
import {
  createWorkspacePackage,
  parseWorkspacePackage,
  WORKSPACE_PACKAGE_MAX_JSON_BYTES,
  type WorkspaceResource,
} from '@w-sue/verd-board-workspace';
import { importMarkdownCollection } from './documents/portable-archive';
import { createKnowledgeIndexer } from './documents/knowledge-index';
import { KnowledgePanel } from './documents/knowledge-panel';
import {
  WorkspaceManagement,
  WorkspaceManagementSidebar,
  WorkspaceManagementMain,
  type WorkspaceSearchRequest,
} from './management/workspace-management';
import { readOrganization } from '@w-sue/verd-board-workspace';
import { searchRevision, type SearchHit } from './management/search';
import { useInteractionPreferences } from '@w-sue/verd-board-ui';
import {
  FrameAutoCalculationProvider,
  createFrameAutoCalculationSession,
} from '@w-sue/verd-board-ui';
import {
  WorkspaceContentBoundary,
  WorkspaceFileError,
} from './workspace-content-boundary';
import { WorkspaceDocumentPage } from './workspace-document-page';
import {
  applyFileOptimization,
  prepareFileAgentTask,
  startFileOptimization,
} from './documents/file-agent';
import {
  AgentHandoffDialog,
  WorkspaceOptimizationDialog,
  knownAgentError,
  type AgentTarget,
  type OptimizationRun,
  type PreparedAgentTask,
} from './documents/workspace-agent-dialog';
import {
  createNavigationFeedback,
  navigationPaintOpportunity,
  withNavigationFeedback,
  REPLACEABLE_NAVIGATION_ACTIONS,
  type NavigationIntent,
} from './workspace-navigation-feedback';
import { WorkspaceNavigationProgress } from './workspace-navigation-progress';
import { WorkspacePaneEntrance } from './workspace-pane-entrance';
import { createPageFilePersistence } from './documents/page-file-persistence';
import {
  ActionScope,
  useActionSource,
  type ActionScopeValue,
} from '@w-sue/board-react-actions';
import {
  createWorkspaceActionRegistry,
  type WorkspaceActionContext,
  workspaceActionCommandResult,
} from './session/workspace-actions';
import {
  createWorkspaceSurfaceActions,
  workspaceActionArgument,
} from './session/workspace-surface-actions';
import type { WorkspaceCommand } from '@w-sue/verd-board-workspace';
import {
  actionLabel,
  createRelativeWorkspaceLink,
  createWorkspaceLink,
  parseWorkspaceLink,
  parseExternalLink,
  resolveRelativeWorkspaceLink,
  type WorkspaceTarget,
  type ActionResult,
} from '@w-sue/board-common';
import type { FrameCanvasController } from '@w-sue/verd-board-ui';
import type { DocumentEditorController } from '@w-sue/verd-board-ui';
import {
  resolveWorkspaceTarget,
  type NavigationOrigin,
  type WorkspaceNavigationRequest,
} from '@w-sue/verd-board-workspace';
import { createArchitecturePlugin } from '@w-sue/board-architecture';
import { isNodeCell, isEdgeCell } from '@w-sue/board-core';
import type { FrameSnapshot } from '@w-sue/board-core';
import {
  createCellRegistry,
  createDocumentFrameCell,
  createDocumentReferenceCell,
  createFrameCell,
  createFrameReferenceCell,
  frameScene,
  indexCells,
  isDocumentFrameCell,
  isDocumentCell,
  isFrameCell,
  isFrameReferenceCell,
  type CellChange,
  type CellId,
  type CellRegistry,
} from '@w-sue/board-core';
import { createDrawPlugin } from '@w-sue/board-draw';
import {
  parseMarkdownToTextDocument,
  serializeTextDocumentToMarkdown,
} from '@w-sue/board-markdown-to-text';
import { createMindPlugin } from '@w-sue/board-mind';
import { createUmlPlugin } from '@w-sue/board-uml';
import { createWorkflowPlugin } from '@w-sue/board-workflow';
import type { FrameInstanceHost, FrameOpenSource } from '@w-sue/verd-board-ui';
import {
  requestPresentationFullscreen,
  exitPresentationFullscreen,
  ChartLibrary,
  FileTree,
  I18nProvider,
  PreviewMountProvider,
  WorkspaceButton,
  WorkspaceDesignProvider,
  WorkspaceLinkEditor,
  useWorkspaceDesignVariables,
  useWorkspaceMessage,
  useI18n,
  VerdFrame,
  FrameSaveStatus,
  DocumentSaveStatus,
  WorkspaceEmpty,
  VmDialog,
  SettingsCenter,
  WorkspaceTabBar,
  WorkspaceTabs,
  InlineFileTitle,
  type InlineFileTitleController,
  WorkspaceFileNavigation,
  bindWorkspaceAction,
  type WorkspaceReferenceLocationGroup,
  type DocumentEditorChange,
  type DocumentSaveState,
  type DocumentSelection,
} from '@w-sue/verd-board-ui';
import {
  LoaderCircle,
  TriangleAlert,
  Settings,
  ArrowLeft,
  LogOut,
} from 'lucide-react';
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createCanvasSession,
  refOccurrenceId,
  rootOccurrenceId,
} from './canvas/canvas-session';
import {
  createDocumentFile,
  createMarkdownDocumentFile,
  documentPathFor,
  isDocumentFileV1,
  isTextDocumentFile,
  markdownPathFor,
  serializeWorkspaceMarkdownFile,
  type DocumentFileV1,
  type WorkspaceTextDocumentFile,
} from '@w-sue/verd-board-workspace';
import {
  createWorkspaceDocumentPreviewCache,
  type PreviewOptions,
} from './documents/workspace-previews';
import { remapWorkspaceFiles } from '@w-sue/verd-board-workspace';
import {
  assessReferencePlace,
  createFrameFile,
  diagramKindOf,
  isRegularCanvas,
  partitionCellStore,
  referenceSourcesOf,
  sameFrameContent,
  type FrameFileV2,
} from '@w-sue/verd-board-workspace';
import type { WorkspaceSnapshot } from './frames/workspace-storage';
import { workspaceHostSupports } from '@w-sue/verd-board-workspace';
import type {
  OpenWorkspaceRequest,
  WorkspaceHandle,
  WorkspaceHost,
  WorkspaceHistoryEntry,
} from '@w-sue/verd-board-workspace';
import {
  buildReferenceLocations,
  referenceLocationKey,
  type ReferenceLocation,
} from './documents/reference-locations';
import {
  closeWorkspaceTabs,
  deleteWorkspaceTabGroup,
  pruneWorkspaceTabs,
  retainedWorkspaceTabs,
  updateWorkspaceNavigation,
  workspaceFileDirectories,
  workspaceTabGroups,
  type TabCloseScope,
} from '@w-sue/verd-board-workspace';
import {
  canvasDisplayName,
  workspaceFileDisplayName,
  splitWorkspaceFileName,
  documentDisplayName,
  openWorkspaceSession,
  type WorkspaceFileEntry,
  type WorkspaceSession,
  type WorkspaceTrashMeta,
  type WorkspaceSessionSnapshot,
  type LocalAgentClient,
  type LocalAgentHandoff,
  type LocalOptimizationScope,
  type LocalOptimizationTarget,
  type WorkspaceFile,
  serializeWorkspaceFile,
  type FileWriteOp,
  formatLocalAgentPrompt,
} from '@w-sue/verd-board-workspace';

type FilePresence = {
  blocked?: boolean;
  waiting?: boolean;
  ticket?: string;
  target?: string;
  shared?: boolean;
  offline?: boolean;
};
type PresenceAction =
  'poll' | 'request' | 'accept' | 'decline' | 'publish' | 'release';
export interface WorkspaceAppProps {
  filePresence?(
    handle: WorkspaceHandle,
    request: { path?: string; action: PresenceAction; ticket?: string },
  ): Promise<FilePresence>;
  host: WorkspaceHost;
  localAgent?: LocalAgentClient;
  workspace?: OpenWorkspaceRequest;
  registry?: CellRegistry;
  parseLegacy?(definition: string, filename: string): Promise<FrameSnapshot>;
  /**
   * Reads the pre-workspace storage record (flat manifest / legacy keys).
   * Consulted only when the opened workspace has no canvas files; its
   * snapshot is partitioned into `.verd` files via `import-files`.
   */
  importLegacy?(): Promise<WorkspaceSnapshot | null>;
  /** Renders the workspace read-only: canvas edits and file mutations off. */
  readonly?: boolean;
  onOpen?(handle: WorkspaceHandle): void;
  onSetDefaultFileApplications?(): Promise<void>;
  subscribeOpenFile?(
    listener: (target: WorkspaceFileOpenTarget) => Promise<void>,
  ): () => void;
  productNavigation?: ProductNavigationHost;
  /** Desktop directory picker and return-to-built-in actions. */
  saveRemoteDraft?(
    handle: WorkspaceHandle,
    writes: FileWriteOp[],
  ): Promise<void>;
  onSharing?(): void;
  allowWorkspaceSwitching?: boolean;
  /** Optional migration action for hosts with existing browser workspaces. */
  onMigrateBrowserData?(): void;
}

const sameFile = (left: FrameFileV2, right: FrameFileV2) =>
  left === right || JSON.stringify(left) === JSON.stringify(right);

const download = (name: string, blob: Blob) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const uuid = () =>
  globalThis.crypto?.randomUUID?.() ??
  `id-${Math.random().toString(36).slice(2)}`;

/**
 * React StrictMode mounts the open effect twice; both runs can observe an
 * empty workspace before either seeds it. Remember initialized workspace
 * handles for the page session so only the first run seeds a default board.
 */
const initializedWorkspaces = new Set<string>();

/**
 * Workspace-level shell: file tree + tabs + one VerdFrame per open canvas.
 * Open canvases stay mounted (hidden) so per-tab view state — camera,
 * selection, tool — survives tab switches without persistence.
 */
export function WorkspaceApp(props: WorkspaceAppProps) {
  return (
    <I18nProvider>
      <WorkspaceDesignProvider>
        <PreviewMountProvider>
          <DocumentMarkdownHost>
            <WorkspaceAppShell {...props} />
          </DocumentMarkdownHost>
        </PreviewMountProvider>
      </WorkspaceDesignProvider>
    </I18nProvider>
  );
}

function WorkspaceAppShell({
  host,
  localAgent: suppliedAgent,
  workspace,
  registry,
  parseLegacy,
  importLegacy,
  readonly: presentationReadonly = false,
  onOpen,
  onSetDefaultFileApplications,
  subscribeOpenFile,
  productNavigation,
  filePresence,
  onSharing,
  saveRemoteDraft,
  allowWorkspaceSwitching = false,
  onMigrateBrowserData,
}: WorkspaceAppProps) {
  const { language } = useI18n();
  const workspaceDesign = useWorkspaceDesignVariables();
  const { linkActivation } = useInteractionPreferences();
  const locale = language === 'en' ? 'en' : 'zh';
  const [productPage, setProductPage] = useState<ProductPage | 'loading'>(
    productNavigation ? 'loading' : 'workspace',
  );
  const enterQuickFiles = useRef<() => Promise<boolean>>(async () => false);
  const quickTabs = useQuickFileTabs(productNavigation?.quickFileTabs, {
    ready: productPage !== 'loading',
    visible: productPage === 'quick-create',
    locale,
    enter: () => enterQuickFiles.current(),
  });
  const flushQuickEditing = async () => {
    if (productPage === 'quick-create') await quickTabs.flushActive();
  };
  const [createProductWorkspace, setCreateProductWorkspace] = useState(false);
  const [productError, setProductError] = useState('');
  const productNavigationWrites = useRef(Promise.resolve());
  const revealProductPage = useCallback(
    (page: ProductPage) => {
      if (!productNavigation) return;
      setProductPage(page);
      setProductError('');
      productNavigationWrites.current = productNavigationWrites.current
        .then(async () => {
          for (let attempt = 0; attempt < 5; attempt++) {
            const config = await host.readGlobalConfig();
            if (config.value['productPage'] === page) return;
            if (
              (
                await host.writeGlobalConfig(
                  { ...config.value, productPage: page },
                  config.version,
                )
              ).applied
            )
              return;
          }
          throw new Error('Could not remember the current page');
        })
        .catch((cause) => setProductError(String(cause)));
    },
    [host, productNavigation],
  );
  useEffect(
    () =>
      productNavigation?.onCreateWorkspace?.(() =>
        setCreateProductWorkspace(true),
      ),
    [productNavigation],
  );
  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [remoteWorkspace, setRemoteWorkspace] = useState(false);
  const [presence, setPresence] = useState<FilePresence>({});
  const localAgent = remoteWorkspace ? undefined : suppliedAgent;
  const workspaceReadonly = session?.getState().readonly === true;
  const editPhase = session?.getState().editLease?.phase;
  const readonly =
    presentationReadonly ||
    workspaceReadonly ||
    !!presence.blocked ||
    !!presence.offline ||
    editPhase === 'active' ||
    editPhase === 'recovering';
  const [commentTask, setCommentTask] = useState<CommentTaskRun>();
  const [commentRequests, setCommentRequests] = useState(
    () => new Map<string, CommentNavigation & { session: WorkspaceSession }>(),
  );
  const [agentHandoff, setAgentHandoff] = useState<{
    session: WorkspaceSession;
    handoff: LocalAgentHandoff;
  }>();
  const handoffPending = useRef(false);
  const [optimization, setOptimization] = useState<OptimizationRun>();
  const settingsFlush = useRef<(() => Promise<boolean>) | null>(null);
  const registerSettingsFlush = useCallback(
    (flush: (() => Promise<boolean>) | null) => {
      settingsFlush.current = flush;
    },
    [],
  );
  const autoCalculationSession = useMemo(
    () =>
      createFrameAutoCalculationSession((frameId) => {
        for (const [fileId, entry] of session?.getState().files ?? []) {
          const file = entry.file;
          if (
            !isDocumentFileV1(file) &&
            (file.frame.id === frameId || isFrameCell(file.cells[frameId]))
          )
            return fileId;
        }
        return frameId;
      }),
    [session],
  );
  const workspaceActionContext = useRef<WorkspaceActionContext>({
    session,
    readonly,
    navigationReadonly: presentationReadonly,
  });
  workspaceActionContext.current = {
    session,
    readonly,
    navigationReadonly: presentationReadonly,
  };
  const navigationFeedback = useMemo(createNavigationFeedback, [session]);
  const navigationFeedbackRef = useRef(navigationFeedback);
  navigationFeedbackRef.current = navigationFeedback;
  const workspaceContent = useRef<HTMLDivElement>(null);
  const workspaceDialogs = useRef<
    Record<string, (args?: unknown) => void | Promise<unknown>>
  >({});
  const workspaceScope = useRef<ActionScopeValue | null>(null);
  const workspaceEditing = useRef<
    (options?: {
      fileId: string;
      includeTitle: boolean;
    }) => () => Promise<ActionResult>
  >(() => async () => ({ status: 'completed' }));
  const workspaceSurfaceState = useRef({
    allowWorkspaceSwitching: allowWorkspaceSwitching && !presentationReadonly,
    capabilities: host.capabilities,
    isDefaultWorkspace: false,
    workspaceHistory: undefined as ReadonlySet<string> | undefined,
    currentHistoryId: undefined as string | undefined,
    hasOrigin: false,
    returnSources: new Map<string, string>(),
  });
  const reportTrash = useRef<
    (owner: WorkspaceSession, entries: WorkspaceTrashMeta[]) => void
  >(() => {});
  const workspaceActions = useMemo(
    () =>
      withNavigationFeedback(
        createWorkspaceActionRegistry({
          getContext: () => ({
            ...workspaceActionContext.current,
            paused: switchingRef.current,
            flushEditing: workspaceEditing.current(),
          }),
          dialogs: createWorkspaceSurfaceActions({
            onTrashed: (owner, entries) => reportTrash.current(owner, entries),
            getState: () => workspaceSurfaceState.current,
            invoke: (id, args) =>
              workspaceDialogs.current[id]?.(args) as
                | void
                | import('@w-sue/board-common').ActionResult
                | Promise<void | import('@w-sue/board-common').ActionResult>,
          }).map((entry) =>
            REPLACEABLE_NAVIGATION_ACTIONS.has(entry.id)
              ? { ...entry, concurrency: 'queue' as const }
              : entry,
          ),
        }),
        navigationFeedback,
        (id, args): NavigationIntent | null => {
          const current = workspaceActionContext.current.session;
          if (!current) return null;
          const state = current.getState();
          const sourceFileId = state.session.activeTabId;
          let targetFileId: string | null | undefined;
          switch (id) {
            case 'workspace.tab.activate':
            case 'workspace.file.open':
              targetFileId = String(workspaceActionArgument(args, 'fileId'));
              if (
                targetFileId === sourceFileId &&
                !workspaceContent.current?.querySelector(
                  '.workspace-panes[hidden]',
                )
              ) {
                navigationFeedback.cancel();
                return null;
              }
              break;
            case 'workspace.group.switch': {
              const groupId = String(workspaceActionArgument(args, 'groupId'));
              if (groupId === state.session.activeGroupId) {
                navigationFeedback.cancel();
                return null;
              }
              targetFileId =
                workspaceTabGroups(state.session).find(
                  (group) => group.id === groupId,
                )?.activeTabId ?? null;
              break;
            }
            case 'workspace.file.return':
              targetFileId = workspaceSurfaceState.current.returnSources.get(
                String(workspaceActionArgument(args, 'fileId')),
              );
              break;
            case 'workspace.reference.locate':
              targetFileId = (
                workspaceActionArgument(args, 'location') as
                  ReferenceLocation | undefined
              )?.sourceFileId;
              break;
            case 'workspace.return':
              targetFileId = navigationOriginsRef.current.at(-1)?.fileId;
              break;
            case 'workspace.create-document':
            case 'workspace.directory.create-document':
            case 'workspace.create-canvas':
            case 'workspace.directory.create-canvas':
              break;
            case 'workspace.tab.close':
            case 'workspace.tab.close-left':
            case 'workspace.tab.close-right':
            case 'workspace.tab.close-others':
            case 'workspace.group.delete':
            case 'workspace.open-folder':
            case 'workspace.open-history':
            case 'workspace.open-builtin':
            case 'workspace.open-patterns':
            case 'workspace.library':
            case 'workspace.settings':
            case 'workspace.my':
              navigationFeedback.cancel();
              return null;
            default:
              return null;
          }
          return {
            session: current,
            sourceFileId,
            targetFileId,
            cold:
              targetFileId === undefined ||
              (targetFileId !== null &&
                !frameControllers.current.has(targetFileId) &&
                !documentControllers.current.has(targetFileId)),
          };
        },
        () =>
          workspaceActionContext.current.session?.getState().session
            .activeTabId ?? null,
      ),
    // A session identity defines this registry lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session],
  );
  useActionSource(workspaceActions);
  const workspaceActionName = (id: string) => {
    const action = workspaceActions
      .actions()
      .find((action) => action.id === id);
    return action ? actionLabel(action.label, locale) : id;
  };
  const workspaceActionState = (id: string, args?: unknown) =>
    workspaceActions.getActionState(id, args);
  const workspaceActionsRef = useRef(workspaceActions);
  workspaceActionsRef.current = workspaceActions;
  const actionsMounted = useRef(false);
  useEffect(() => {
    actionsMounted.current = true;
    return () => {
      actionsMounted.current = false;
      queueMicrotask(() => {
        if (
          !actionsMounted.current ||
          workspaceActionsRef.current !== workspaceActions
        )
          workspaceActions.dispose();
      });
    };
  }, [workspaceActions]);
  const applyWorkspaceAction = useCallback(
    async (command: WorkspaceCommand) => {
      if (workspaceActionContext.current.session !== session)
        return {
          ok: false as const,
          diagnostics: [{ message: 'stale-context' }],
        };
      const run = async () =>
        workspaceActionCommandResult(
          await workspaceActionsRef.current.executeAction(
            `workspace.${command.type}`,
            command,
          ),
        );
      if (!session) return run();
      const state = session.getState();
      const fileId =
        command.type === 'trash-file'
          ? (command.fileId ?? command.frameId)
          : undefined;
      const filePath = fileId
        ? (state.files.get(fileId)?.path ?? state.documents.get(fileId)?.path)
        : undefined;
      const paths =
        command.type === 'organize-entries'
          ? command.trashPaths
          : command.type === 'trash-directory'
            ? [command.path]
            : filePath
              ? [filePath]
              : undefined;
      return paths?.length
        ? captureTrashMove(session, paths, run, reportTrash.current)
        : run();
    },
    [session],
  );
  const documentPreviews = useMemo(createWorkspaceDocumentPreviewCache, [
    session,
  ]);
  const [snapshot, setSnapshot] = useState<WorkspaceSessionSnapshot | null>(
    null,
  );
  const openAutoCalculationFiles = useRef<{
    owner: typeof autoCalculationSession;
    ids: Set<string>;
  } | null>(null);
  const autoCalculationNavigation = snapshot?.session;
  useEffect(() => {
    if (!autoCalculationNavigation) return;
    const ids = new Set(
      (
        autoCalculationNavigation.groups?.flatMap((group) => group.tabs) ??
        autoCalculationNavigation.tabs
      ).map((tab) => tab.fileId),
    );
    const previous = openAutoCalculationFiles.current;
    if (previous?.owner === autoCalculationSession)
      for (const fileId of previous.ids)
        if (!ids.has(fileId)) autoCalculationSession.clearFile(fileId);
    openAutoCalculationFiles.current = { owner: autoCalculationSession, ids };
  }, [autoCalculationNavigation, autoCalculationSession]);
  const [error, setError] = useState<string | null>(null);
  const [message, messageHolder] = useWorkspaceMessage();
  const [notice, setNotice] = useState<{
    text: string;
  } | null>(null);
  const notify = useCallback(
    (text: string, tone: 'info' | 'error' = 'info') => {
      if (tone === 'error') setNotice({ text });
      else void message.info({ content: text, key: 'workspace-notice' });
    },
    [message],
  );
  const [trashNotice, setTrashNotice] = useState<{
    owner: WorkspaceSession;
    entries: WorkspaceTrashMeta[];
  } | null>(null);
  const [restoringTrash, setRestoringTrash] = useState(false);
  reportTrash.current = (owner, entries) => {
    if (owner === workspaceActionContext.current.session)
      setTrashNotice({ owner, entries });
  };
  useEffect(() => {
    setTrashNotice(null);
    setRestoringTrash(false);
  }, [session]);
  const undoTrashMove = async () => {
    if (
      !trashNotice ||
      trashNotice.owner !== workspaceActionContext.current.session ||
      restoringTrash ||
      readonly
    )
      return;
    const request = trashNotice;
    setRestoringTrash(true);
    try {
      const result = await applyWorkspaceAction({
        type: 'organize-entries',
        restores: request.entries.map(({ entryId, originalPath }) => ({
          entryId,
          toPath: originalPath,
        })),
      });
      if (request.owner !== workspaceActionContext.current.session) return;
      if (result.ok)
        setTrashNotice((current) => (current === request ? null : current));
      else
        notify(
          result.diagnostics.map(({ message }) => message).join('; '),
          'error',
        );
    } finally {
      if (request.owner === workspaceActionContext.current.session)
        setRestoringTrash(false);
    }
  };
  const [gitDialog, setGitDialog] = useState<{
    scope: VersionScope;
  } | null>(null);
  const [versionPurgeIds, setVersionPurgeIds] = useState<string[]>([]);
  const [gitBusy, setGitBusy] = useState(false);
  const gitTitle = locale === 'zh' ? '版本历史' : 'Version history';
  useEffect(() => {
    setGitDialog(null);
    setGitBusy(false);
  }, [session]);
  const [history, setHistory] = useState<WorkspaceHistoryEntry[]>([]);
  const [currentHistoryId, setCurrentHistoryId] = useState<string>();
  const historyRequests = useRef({ sequence: 0 });
  const refreshHistory = useCallback(async () => {
    const sequence = ++historyRequests.current.sequence;
    if (!allowWorkspaceSwitching || !host.listWorkspaceHistory) return;
    try {
      const entries = await host.listWorkspaceHistory();
      if (sequence === historyRequests.current.sequence) setHistory(entries);
    } catch (cause) {
      if (sequence === historyRequests.current.sequence)
        notify(String(cause), 'error');
    }
  }, [host, allowWorkspaceSwitching, notify]);
  useEffect(() => {
    const requests = historyRequests.current;
    setHistory([]);
    void refreshHistory();
    return () => {
      requests.sequence++;
    };
  }, [refreshHistory]);
  const [handleName, setHandleName] = useState('');
  const [isDefaultWorkspace, setIsDefaultWorkspace] = useState(false);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [navigationRequest, setNavigationRequest] =
    useState<WorkspaceNavigationRequest | null>(null);
  const [navigationOrigins, setNavigationOrigins] = useState<
    NavigationOrigin[]
  >([]);
  const navigationOriginsRef = useRef(navigationOrigins);
  navigationOriginsRef.current = navigationOrigins;
  const pendingOrigin = useRef<{
    requestId: number;
    origin: NavigationOrigin;
    targetFileId: string;
  } | null>(null);
  const navigationAbort = useRef<AbortController | null>(null);
  const navigationSequence = useRef(0);
  const navigationResultHandler = useRef<
    (
      id: number,
      result: {
        status: 'revealed' | 'unavailable' | 'cancelled';
        code?: string;
      },
    ) => void
  >(() => {});
  const onNavigationResult = useCallback(
    (
      id: number,
      result: {
        status: 'revealed' | 'unavailable' | 'cancelled';
        code?: string;
      },
    ) => {
      navigationFeedbackRef.current.navigationResult(id, result.status);
      navigationResultHandler.current(id, result);
    },
    [],
  );
  const pendingReturn = useRef<NavigationOrigin | null>(null);
  const restoringEmbeddedOrigin = useRef<NavigationOrigin | null>(null);
  const restoreOriginHandler = useRef<() => void>(() => {});
  const frameControllers = useRef(new Map<string, FrameCanvasController>());
  const documentControllers = useRef(
    new Map<string, DocumentEditorController>(),
  );
  const createdDocumentRef = useRef<CellId | null>(null);
  const frameReadyCallbacks = useRef(
    new Map<string, (controller: FrameCanvasController | null) => void>(),
  );
  const documentReadyCallbacks = useRef(
    new Map<string, (controller: DocumentEditorController | null) => void>(),
  );
  const titleControllers = useRef(new Map<string, InlineFileTitleController>());
  useEffect(() => {
    const stopInput = (event: Event) => {
      const state = session?.getState();
      if (!state?.contentLocked) return;
      if (
        'isComposing' in event &&
        event.isComposing &&
        state.editLease?.phase === 'preparing'
      )
        return;
      if (event.type === 'pointerdown' && state.editLease?.phase === 'active')
        return;
      if (
        event instanceof KeyboardEvent &&
        ([
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
          'PageUp',
          'PageDown',
          'Tab',
          'Escape',
        ].includes(event.key) ||
          ((event.metaKey || event.ctrlKey) &&
            ['c', 'a', 'f'].includes(event.key.toLowerCase())))
      )
        return;
      const element = event.target instanceof Element ? event.target : null;
      if (element?.closest('.find-bar')) return;
      if (element?.closest('[data-testid="workspace-edit-lock"]')) return;
      if (
        state.editLease?.phase !== 'active' &&
        state.editLease?.phase !== 'recovering'
      ) {
        if (
          event.type === 'keydown' ||
          (event.type === 'pointerdown' &&
            element?.closest(
              'button, [role="menuitem"], input, textarea, [contenteditable], svg[aria-label="Frame canvas"]',
            ))
        ) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      if (
        !element?.closest(
          '.workspace-content [contenteditable], .workspace-content input, .workspace-content textarea, .workspace-content svg[aria-label="Frame canvas"]',
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('beforeinput', stopInput, true);
    document.addEventListener('keydown', stopInput, true);
    document.addEventListener('pointerdown', stopInput, true);
    return () => {
      document.removeEventListener('beforeinput', stopInput, true);
      document.removeEventListener('keydown', stopInput, true);
      document.removeEventListener('pointerdown', stopInput, true);
    };
  }, [session]);
  workspaceEditing.current = (options) => {
    const capturedSession = workspaceActionContext.current.session;
    const sourceId =
      options?.fileId ?? capturedSession?.getState().session.activeTabId;
    const title =
      sourceId && options?.includeTitle !== false
        ? titleControllers.current.get(sourceId)
        : undefined;
    const frame = sourceId
      ? frameControllers.current.get(sourceId)?.getActiveController()
      : undefined;
    const text = sourceId
      ? documentControllers.current.get(sourceId)
      : undefined;
    return async () => {
      const frameResult = await frame?.flushEditing();
      if (frameResult?.status === 'rejected')
        return {
          status: 'rejected',
          code: 'editing-flush-failed',
          message: frameResult.message,
        };
      if (workspaceActionContext.current.session !== capturedSession)
        return { status: 'cancelled', code: 'stale-context' };
      const textResult = await text?.flushEditing();
      if (
        textResult &&
        textResult.status !== 'completed' &&
        textResult.status !== 'noop'
      )
        return textResult;
      if (workspaceActionContext.current.session !== capturedSession)
        return { status: 'cancelled', code: 'stale-context' };
      try {
        await title?.flush();
      } catch (cause) {
        return {
          status: 'rejected',
          code: 'rename-save-failed',
          message: cause instanceof Error ? cause.message : String(cause),
        };
      }
      if (workspaceActionContext.current.session !== capturedSession)
        return { status: 'cancelled', code: 'stale-context' };
      return { status: 'completed' };
    };
  };
  const frameReady = (fileId: string) => {
    let callback = frameReadyCallbacks.current.get(fileId);
    if (!callback) {
      callback = (controller) => {
        if (controller) {
          frameControllers.current.set(fileId, controller);
          navigationFeedbackRef.current.refresh();
          queueMicrotask(() => restoreOriginHandler.current());
        } else frameControllers.current.delete(fileId);
      };
      frameReadyCallbacks.current.set(fileId, callback);
    }
    return callback;
  };
  const documentReady = (fileId: string) => {
    let callback = documentReadyCallbacks.current.get(fileId);
    if (!callback) {
      callback = (controller) => {
        if (controller) {
          documentControllers.current.set(fileId, controller);
          navigationFeedbackRef.current.refresh();
          const isNewDocument = createdDocumentRef.current === fileId;
          if (isNewDocument) createdDocumentRef.current = null;
          queueMicrotask(() => {
            if (
              isNewDocument &&
              documentControllers.current.get(fileId) === controller &&
              workspaceActionContext.current.session?.getState().session
                .activeTabId === fileId
            )
              controller.focus('start');
            restoreOriginHandler.current();
          });
        } else documentControllers.current.delete(fileId);
      };
      documentReadyCallbacks.current.set(fileId, callback);
    }
    return callback;
  };
  const requestSequence = useRef(0);
  const switchingRef = useRef(false);
  const activeWorkspace = useRef<{
    handle: WorkspaceHandle;
    session: WorkspaceSession;
    unsubscribe(): void;
  } | null>(null);
  const presentationRoot = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useState(false);
  const presentationRequest = useRef(0);
  const presentationPending = useRef(false);
  const presentationFocus = useRef<HTMLElement | null>(null);
  const changePresentation = useCallback((active: boolean) => {
    presentationRequest.current++;
    presentationPending.current = false;
    if (active) {
      presentationFocus.current = document.activeElement as HTMLElement | null;
      if (presentationRoot.current)
        requestPresentationFullscreen(presentationRoot.current);
    } else {
      exitPresentationFullscreen(presentationRoot.current);
      requestAnimationFrame(() => {
        if (presentationFocus.current?.isConnected)
          presentationFocus.current.focus();
      });
    }
    setPresenting(active);
  }, []);
  useEffect(() => {
    if (!presenting) return;
    const root = presentationRoot.current;
    let entered = document.fullscreenElement === root;
    const changed = () => {
      if (document.fullscreenElement === root) entered = true;
      else if (entered) changePresentation(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        !root?.querySelector('.workspace-document-presentation')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      changePresentation(false);
    };
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('keydown', escape, true);
    };
  }, [presenting, changePresentation]);
  const presentationLease = useRef({ generation: 0 });
  useEffect(() => {
    if (!presenting) return;
    const owner = presentationLease.current;
    const lease = ++owner.generation;
    const root = presentationRoot.current;
    return () => {
      queueMicrotask(() => {
        if (owner.generation === lease) exitPresentationFullscreen(root);
      });
    };
  }, [presenting]);
  const [builtinInfo, setBuiltinInfo] = useState<
    import('@w-sue/verd-board-workspace').BuiltinWorkspaceUpdateInfo | null
  >(null);
  const [workspaceLocation, setWorkspaceLocation] = useState('');
  const handleKey = activeWorkspace.current?.handle.key;
  useEffect(() => {
    let alive = true;
    setBuiltinInfo(null);
    setWorkspaceLocation('');
    const handle = activeWorkspace.current?.handle;
    if (handle) {
      void host
        .readBuiltinUpdate?.(handle)
        .then((value) => {
          if (alive) setBuiltinInfo(value);
        })
        .catch(() => {});
      void host
        .readWorkspaceLocation?.(handle)
        .then((value) => {
          if (alive) setWorkspaceLocation(value);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [host, handleKey]);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const [menuFocusRequest, setMenuFocusRequest] = useState(0);
  const menuFocusHandled = useRef(0);
  useEffect(() => {
    if (switchingWorkspace || menuFocusRequest === menuFocusHandled.current)
      return;
    const frame = requestAnimationFrame(() => {
      const trigger = settingsButtonRef.current;
      if (
        trigger?.getAttribute('aria-expanded') !== 'true' &&
        !document.activeElement?.closest('dialog, [role="menu"]')
      )
        trigger?.focus();
      menuFocusHandled.current = menuFocusRequest;
    });
    return () => cancelAnimationFrame(frame);
  }, [switchingWorkspace, menuFocusRequest]);
  const myFocus = useRef<HTMLElement | null>(null);
  const openSettings = (target: string, opener?: HTMLElement) => {
    const active = document.activeElement;
    myFocus.current =
      opener ??
      (active instanceof HTMLElement && active !== document.body
        ? active
        : settingsButtonRef.current);
    setWorkspaceSettingsSection(target);
    setSettingsView(target.startsWith('personal.') ? 'my' : 'workspace');
  };
  const openMy = (opener?: HTMLElement) =>
    openSettings('personal.general', opener);
  const closeMy = () => {
    setSettingsView(null);
    requestAnimationFrame(() => {
      const target = myFocus.current?.isConnected
        ? myFocus.current
        : settingsButtonRef.current;
      target?.focus();
    });
  };
  const libraryOpen = snapshot?.session.activeView === 'library';
  const setLibraryOpen = (open: boolean) => {
    if (session)
      session.setSessionState({
        ...session.getState().session,
        activeView: open ? 'library' : 'file',
      });
  };
  const [workspaceSettingsSection, setWorkspaceSettingsSection] =
    useState<string>('workspace.project');
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const [ordinaryResource, setOrdinaryResource] = useState<{
    session: WorkspaceSession;
    path: string;
  } | null>(null);
  const openOrdinaryResource = useCallback(
    (path: string) => {
      const active = activeWorkspace.current;
      if (!active) return;
      const mime = ordinaryResourceMime(path);
      if (mime !== 'application/octet-stream') {
        setOrdinaryResource({ session: active.session, path });
        return;
      }
      void (async () => {
        if (
          host.openResourceExternal &&
          !active.session.getState().readonly &&
          !presentationReadonly
        )
          await host.openResourceExternal(active.handle, path);
        else {
          const raw = await active.session.readRawFile(path);
          if (activeWorkspace.current !== active) return;
          download(
            path.split('/').pop()!,
            new Blob([raw.content as BlobPart], { type: mime }),
          );
        }
      })().catch((error) => notify(String(error), 'error'));
    },
    [host, notify, presentationReadonly],
  );
  const [fileTreeReveal, setFileTreeReveal] = useState<{
    fileId: string;
    nonce: number;
  }>();
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryDiagram, setLibraryDiagram] = useState<
    | 'all'
    | 'canvas'
    | 'mind'
    | 'workflow'
    | 'architecture'
    | 'uml-class'
    | 'uml-sequence'
  >('all');
  const [libraryScroll, setLibraryScroll] = useState(0);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerDiagram, setPickerDiagram] =
    useState<typeof libraryDiagram>('all');
  const [pickerScroll, setPickerScroll] = useState(0);
  const [pickerMode, setPickerMode] = useState<'chart' | 'preview'>('chart');
  const [pickerFileId, setPickerFileId] = useState<string | null>(null);
  const [documentPickerFileId, setDocumentPickerFileId] = useState<
    string | null
  >(null);
  const [documentPickerEditable, setDocumentPickerEditable] = useState(false);
  const [embeddedEditRequest, setEmbeddedEditRequest] = useState<
    { instanceId: string; nonce: number } | undefined
  >();
  const embeddedRestoreRef = useRef(
    new Map<string, { revision: number; selection?: DocumentSelection }>(),
  );
  const assetResolverRef = useRef<
    import('@w-sue/board-react-text').DocumentAssetResolver
  >((source) => Promise.resolve(source));
  const referenceScrollRef = useRef(
    new Map<string, { top: number; left: number }>(),
  );
  const [placeTarget, setPlaceTarget] = useState<{
    fileId: string;
    targetId: string;
    kind?: 'document' | 'document-frame';
    newDocument?: boolean;
  } | null>(null);
  const entryOrigins = useRef(new Map<string, NavigationOrigin>());
  const [, setSourceRev] = useState(0);
  const [folderReveal, setFolderReveal] = useState<{
    folderId: string;
    nonce: number;
  }>();
  const knowledgeIndexer = useMemo(createKnowledgeIndexer, [session]);
  const pathByFileId = useMemo(
    () =>
      new Map<string, string>([
        ...[...(snapshot?.files.entries() ?? [])].map(
          ([id, entry]) => [id, entry.path] as const,
        ),
        ...[...(snapshot?.documents.entries() ?? [])].map(
          ([id, entry]) => [id, entry.path] as const,
        ),
      ]),
    [snapshot?.files, snapshot?.documents],
  );
  const knowledge = useMemo(
    () =>
      knowledgeIndexer(
        [
          ...[...(snapshot?.files.values() ?? [])].map((entry) => entry.file),
          ...[...(snapshot?.documents.values() ?? [])].map(
            (entry) => entry.file,
          ),
        ],
        snapshot?.entries,
        pathByFileId,
      ),
    [
      knowledgeIndexer,
      snapshot?.files,
      snapshot?.documents,
      snapshot?.entries,
      pathByFileId,
    ],
  );
  const documentLinkChoices = useMemo(
    () =>
      knowledge.targets.flatMap((choice) =>
        choice.target.kind === 'file'
          ? [
              {
                ...choice,
                path: pathByFileId.get(choice.target.fileId),
              },
            ]
          : [],
      ),
    [knowledge.targets, pathByFileId],
  );
  const markdownLinkChoicesFor = useCallback(
    (sourcePath: string) =>
      knowledge.targets.flatMap((choice) => {
        if (choice.target.kind === 'folder' || choice.target.kind === 'cell')
          return [];
        const targetPath = pathByFileId.get(choice.target.fileId);
        if (!targetPath) return [];
        if (choice.target.kind === 'file') {
          return [
            {
              ...choice,
              href: createRelativeWorkspaceLink(sourcePath, targetPath),
              path: targetPath,
            },
          ];
        }
        if (
          choice.target.kind === 'heading' &&
          !choice.target.slug.startsWith('block:')
        ) {
          return [
            {
              ...choice,
              href: createRelativeWorkspaceLink(
                sourcePath,
                targetPath,
                choice.target.slug,
              ),
              path: targetPath,
            },
          ];
        }
        return [];
      }),
    [knowledge.targets, pathByFileId],
  );
  const [contentToolsRequest, setContentToolsRequest] = useState<{
    fileId: string;
    nonce: number;
    tab: string;
  }>();
  const [knowledgePreview, setKnowledgePreview] = useState<{
    fileId: string;
    href: string;
    nonce: number;
  }>();
  const referenceLocations = useMemo(
    () =>
      buildReferenceLocations([
        ...[...(snapshot?.files.values() ?? [])].map((entry) => entry.file),
        ...[...(snapshot?.documents.values() ?? [])].map((entry) => entry.file),
      ]),
    [snapshot?.files, snapshot?.documents],
  );
  const workspaceReferences = snapshot?.references;
  const persistenceForPage = useMemo(
    () =>
      createPageFilePersistence(snapshot?.filePersistence, workspaceReferences),
    [snapshot?.filePersistence, workspaceReferences],
  );

  const documentFrameChoices = useMemo(
    () =>
      [...(snapshot?.files.values() ?? [])].map((entry) => ({
        frameId: entry.file.frame.id,
        title: entry.file.frame.name || entry.file.frame.id,
        path: entry.path,
      })),
    [snapshot?.files],
  );
  const [settingsView, setSettingsView] = useState<'workspace' | 'my' | null>(
    null,
  );
  const canvasRef = useRef<ReturnType<typeof createCanvasSession> | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  /**
   * The exact FrameSnapshot every mounted VerdFrame currently holds. All
   * tabs share the session's assembled store, so this is one cache: when
   * file content is unchanged (self-originated edits round-trip through
   * the same object, navigation ops don't touch files) the identical
   * `value` keeps `runtime.replace` and canvas-internal undo intact;
   * genuinely new content (undo, sync, restore, import) rebuilds it.
   */
  const emittedRef = useRef<{
    files: Map<CellId, FrameFileV2>;
    snapshot: FrameSnapshot;
  } | null>(null);
  const canvasValue = (state: WorkspaceSessionSnapshot): FrameSnapshot => {
    const prev = emittedRef.current;
    if (
      prev &&
      prev.files.size === state.files.size &&
      [...state.files.entries()].every(([id, entry]) => {
        const held = prev.files.get(id);
        return !!held && sameFile(entry.file, held);
      })
    )
      return prev.snapshot;
    const snapshot: FrameSnapshot = { store: state.store };
    emittedRef.current = {
      files: new Map(
        [...state.files.entries()].map(([id, entry]) => [id, entry.file]),
      ),
      snapshot,
    };
    return snapshot;
  };
  const registryRef = useRef<CellRegistry | null>(null);
  if (!registryRef.current) {
    registryRef.current =
      registry ??
      createCellRegistry({
        plugins: [
          createDrawPlugin(),
          createMindPlugin(),
          createWorkflowPlugin(),
          createArchitecturePlugin(),
          createUmlPlugin(),
        ],
      });
  }

  const openWorkspaceRequest = async (
    request?: OpenWorkspaceRequest,
    initial = false,
    updateReleaseId?: string,
    createHandle?: () => Promise<WorkspaceHandle | null>,
    updateOptions?: { backup: boolean },
  ): Promise<ActionResult> => {
    if (
      (request?.pick && !workspaceHostSupports(host, 'pickWorkspace')) ||
      (request?.patterns &&
        !workspaceHostSupports(host, 'openPatternWorkspace')) ||
      (!initial &&
        request?.default &&
        !workspaceHostSupports(host, 'openBuiltinWorkspace'))
    )
      return { status: 'rejected', code: 'unsupported-workspace-operation' };
    if (switchingRef.current && !initial)
      return { status: 'rejected', code: 'workspace-switching' };
    if (!initial && settingsFlush.current && !(await settingsFlush.current()))
      return { status: 'rejected', code: 'settings-save-failed' };
    if (switchingRef.current && !initial)
      return { status: 'rejected', code: 'workspace-switching' };
    const sequence = ++requestSequence.current;
    const previous = activeWorkspace.current;
    let candidate: WorkspaceSession | null = null;
    let candidateHandle: WorkspaceHandle | null = null;
    switchingRef.current = true;
    setSwitchingWorkspace(true);
    try {
      if (!initial) await flushQuickEditing();
      if (previous) {
        const focused = document.activeElement;
        if (focused instanceof HTMLElement) focused.blur();
        await new Promise((resolve) => setTimeout(resolve, 0));
        const editing = await workspaceEditing.current()();
        if (editing.status !== 'completed' && editing.status !== 'noop')
          throw new Error(
            'message' in editing && editing.message
              ? editing.message
              : '当前编辑未能保存',
          );
        previous.session.freeze();
        if (!(await previous.session.flush()))
          throw new Error(
            locale === 'zh'
              ? '当前工作区未能保存，请解决保存错误后重试。'
              : 'Save the current workspace before switching folders.',
          );
      }
      const handle =
        updateReleaseId && previous && host.updateBuiltinWorkspace
          ? await host.updateBuiltinWorkspace(
              previous.handle,
              updateReleaseId,
              updateOptions,
            )
          : await (createHandle ? createHandle() : host.openWorkspace(request));
      candidateHandle = handle;
      if (sequence !== requestSequence.current)
        return { status: 'cancelled', code: 'stale-request' };
      if (!handle) {
        if (!previous && !productNavigation)
          setError('Workspace was not opened');
        return { status: 'cancelled', code: 'workspace-picker-cancelled' };
      }
      if (handle.key === previous?.handle.key) {
        await host.activateWorkspace?.(handle);
        revealProductPage('workspace');
        return { status: 'noop' };
      }
      // Preserve the difference between missing navigation and deliberately
      // closed tabs. Only a workspace without saved navigation gets a reading entry.
      const raw = await host.readSnapshot(handle);
      const opened = await openWorkspaceSession(host, handle, {
        registry: registryRef.current ?? undefined,
        editLockClient: host.editLock
          ? {
              prepare: async () => {
                if (activeWorkspace.current?.handle.key !== handle.key)
                  return true;
                const gestureDeadline = Date.now() + 20_000;
                while (
                  [...frameControllers.current.values()].some(
                    (frame) =>
                      frame.getActiveController().getActionContext()
                        .interactionState === 'gesture',
                  )
                ) {
                  if (Date.now() >= gestureDeadline) return false;
                  await new Promise((resolve) => setTimeout(resolve, 20));
                }
                for (const frame of frameControllers.current.values()) {
                  const result = await frame.flushEditing();
                  if (result.status === 'rejected') return false;
                }
                for (const document of documentControllers.current.values()) {
                  const result = await document.flushEditing();
                  if (result.status !== 'completed' && result.status !== 'noop')
                    return false;
                }
                if (!(await documentPreviews.flushAll())) return false;
                try {
                  for (const title of titleControllers.current.values())
                    await title.flush();
                } catch {
                  return false;
                }
                return true;
              },
            }
          : undefined,
      });
      candidate = opened;
      if (sequence !== requestSequence.current)
        return { status: 'cancelled', code: 'stale-request' };
      const state = opened.getState();
      if (
        previous &&
        state.diagnostics.some(
          (issue) =>
            !issue.frameId &&
            (!issue.path || !/\.verd(?:(?:-doc)?\.json)?$/.test(issue.path)),
        )
      )
        throw new Error(
          state.diagnostics.map((item) => item.message).join('; '),
        );
      const initialized =
        !!state.config.value['workspaceInitialized'] ||
        raw.session !== null ||
        state.files.size > 0 ||
        state.documents.size > 0 ||
        state.diagnostics.length > 0;
      if (
        !createHandle &&
        !initialized &&
        !state.session.tabs.length &&
        !presentationReadonly &&
        !state.readonly &&
        !state.contentLocked &&
        !initializedWorkspaces.has(handle.key)
      ) {
        // Explicit folders never import unrelated device-level legacy data.
        const legacy =
          importLegacy && (handle.legacyMigration || handle.isDefault !== false)
            ? await importLegacy()
            : null;
        const migrated = legacy ? partitionCellStore(legacy.store).files : [];
        if (migrated.length) {
          const result = await opened.apply({
            type: 'import-files',
            files: migrated,
            label: 'migrate-legacy',
          });
          if (!result.ok)
            throw new Error(
              result.diagnostics.map((d) => d.message).join('; '),
            );
          opened.setWorkspaceConfig({
            ...state.config.value,
            workspaceInitialized: true,
            migratedFromLegacy: true,
          });
          opened.setSessionState({
            tabs: [{ fileId: migrated[0].frame.id }],
            activeTabId: migrated[0].frame.id,
            expandedDirs: [],
          });
        } else {
          const frameId = uuid();
          const result = await opened.apply({
            type: 'create-file',
            file: createFrameFile(createFrameCell(frameId)),
            label: 'seed-default-board',
            recordHistory: false,
          });
          if (!result.ok)
            throw new Error(
              result.diagnostics.map((d) => d.message).join('; '),
            );
          opened.setWorkspaceConfig({
            ...state.config.value,
            workspaceInitialized: true,
          });
          opened.setSessionState({
            tabs: [{ fileId: frameId }],
            activeTabId: frameId,
            expandedDirs: [],
          });
        }
        initializedWorkspaces.add(handle.key);
      } else if (raw.session === null) {
        const project = state.config.value['project'] as
          { entryDocumentIds?: unknown } | undefined;
        const configuredEntries = Array.isArray(project?.entryDocumentIds)
          ? project.entryDocumentIds.filter(
              (id): id is string => typeof id === 'string',
            )
          : [];
        const defaultEntry = request?.patterns
          ? 'pattern-library:index'
          : handle.isDefault
            ? 'project-doc:README'
            : null;
        const entryId = [...configuredEntries, defaultEntry].find(
          (id): id is string =>
            !!id && (state.documents.has(id) || state.files.has(id)),
        );
        if (entryId) {
          const entry =
            state.documents.get(entryId) ?? state.files.get(entryId)!;
          opened.setSessionState({
            tabs: [{ fileId: entryId }],
            activeTabId: entryId,
            expandedDirs: workspaceFileDirectories(entry.path),
            activeView: 'file',
          });
        }
      }
      if (sequence !== requestSequence.current)
        return { status: 'cancelled', code: 'stale-request' };
      // Cover metadata queued while the candidate was loading as well as
      // the content drained before the directory picker opened.
      if (previous && !(await previous.session.flush()))
        throw new Error(
          locale === 'zh'
            ? '当前工作区未能保存，请解决保存错误后重试。'
            : 'Save the current workspace before switching folders.',
        );
      await host.activateWorkspace?.(handle);

      const restoredNavigation = opened.getState().session;
      if (
        restoredNavigation.activeView === 'home' ||
        restoredNavigation.activeView === 'search' ||
        (raw.session === null && !restoredNavigation.activeView)
      )
        opened.setSessionState({
          ...restoredNavigation,
          activeView:
            restoredNavigation.tabs.length && !restoredNavigation.activeView
              ? 'file'
              : 'all',
        });
      changePresentation(false);
      previous?.unsubscribe();
      previous?.session.dispose();
      canvasRef.current?.dispose();
      if (previous) void host.closeWorkspace(previous.handle).catch(() => {});
      emittedRef.current = null;
      entryOrigins.current.clear();
      documentRestoreRef.current.clear();
      referenceScrollRef.current.clear();
      setFailedPath(null);
      setOrdinaryResource(null);
      setAgentHandoff(undefined);
      setOptimization(undefined);
      setSettingsView(null);
      setPlaceTarget(null);
      setPickerFileId(null);
      setDocumentPickerFileId(null);
      navigationAbort.current?.abort();
      navigationSequence.current++;
      pendingOrigin.current = null;
      setNavigationOrigins([]);
      frameControllers.current.clear();
      documentControllers.current.clear();
      setFileTreeReveal(undefined);
      setFolderReveal(undefined);
      setNavigationRequest(null);
      canvasRef.current = createCanvasSession({
        session: opened,
        registry: registryRef.current ?? undefined,
      });
      let observed = opened.getState();
      const isRemote = handle.key.startsWith('remote:');
      setRemoteWorkspace(isRemote);
      let draftFiles: WorkspaceFileEntry[] = [];
      let wasLocked = false;
      activeWorkspace.current = {
        handle,
        session: opened,
        unsubscribe: opened.subscribe(() => {
          const next = opened.getState();
          if (isRemote && saveRemoteDraft && !handle.readonly) {
            const dirty = [
              ...next.files.values(),
              ...next.documents.values(),
            ].filter((entry) => entry.dirty || entry.conflicted);
            if (
              dirty.length !== draftFiles.length ||
              dirty.some(
                (entry, i) =>
                  entry.file !== draftFiles[i]?.file ||
                  entry.version !== draftFiles[i]?.version ||
                  entry.path !== draftFiles[i]?.path,
              )
            ) {
              draftFiles = dirty;
              void saveRemoteDraft(
                handle,
                dirty.map((entry) => ({
                  path: entry.path,
                  expectedVersion: entry.version ?? null,
                  content: serializeWorkspaceFile(entry.file),
                })),
              ).catch(() => notify('无法保留本机草稿，请勿关闭窗口', 'error'));
            }
            if (wasLocked && !next.contentLocked)
              queueMicrotask(() => void opened.flush());
            wasLocked = !!next.contentLocked;
          }
          const urgent =
            next.contentLocked !== observed.contentLocked ||
            JSON.stringify(next.editLease) !==
              JSON.stringify(observed.editLease) ||
            next.store !== observed.store ||
            next.documents.size !== observed.documents.size ||
            [...next.documents].some(
              ([id, entry]) => observed.documents.get(id)?.file !== entry.file,
            ) ||
            JSON.stringify(next.session) !== JSON.stringify(observed.session) ||
            next.mutationsPaused !== observed.mutationsPaused;
          observed = next;
          // Publish action availability with the session event. Invalidating
          // from a snapshot effect feeds synchronous external-store updates
          // back into React commits during continuous document input.
          workspaceActionsRef.current.invalidate();
          // Content and navigation must commit with edit/restore requests.
          // Pure save notifications can yield to ongoing canvas gestures.
          if (urgent) setSnapshot(next);
          else startTransition(() => setSnapshot(next));
        }),
      };
      candidate = null;
      setHandleName(handle.name);
      setCurrentHistoryId(handle.historyId);
      setIsDefaultWorkspace(!!handle.isDefault);
      setSession(opened);
      setSnapshot(opened.getState());
      setError(null);
      if (!initial) revealProductPage('workspace');
      onOpen?.(handle);
      return { status: 'completed' };
    } catch (cause) {
      if (sequence !== requestSequence.current)
        return { status: 'cancelled', code: 'stale-request' };
      if (!createHandle) {
        if (previous) notify(String(cause), 'error');
        else setError(String(cause));
      }
      return {
        status: 'failed',
        code: 'workspace-open-failed',
        message: String(cause),
      };
    } finally {
      candidate?.dispose();
      if (
        candidateHandle &&
        sequence === requestSequence.current &&
        candidateHandle.key !== activeWorkspace.current?.handle.key
      )
        await host.closeWorkspace(candidateHandle).catch(() => {});
      previous?.session.unfreeze();
      if (sequence === requestSequence.current) {
        void refreshHistory();
        switchingRef.current = false;
        setSwitchingWorkspace(false);
      }
    }
  };

  const disposeActiveWorkspace = () => {
    requestSequence.current++;
    navigationAbort.current?.abort();
    navigationSequence.current++;
    const active = activeWorkspace.current;
    active?.unsubscribe();
    active?.session.dispose();
    canvasRef.current?.dispose();
    activeWorkspace.current = null;
    if (active) void host.closeWorkspace(active.handle);
  };

  useEffect(() => {
    let cancelled = false;
    const launch = async () => {
      if (!productNavigation) {
        await openWorkspaceRequest(workspace, true);
        return;
      }
      try {
        const [config, explicit] = await Promise.all([
          host.readGlobalConfig(),
          productNavigation.startup?.(),
        ]);
        if (cancelled) return;
        const saved = config.value['productPage'];
        const page = workspace
          ? 'workspace'
          : saved === 'home' ||
              (saved === 'quick-create' && productNavigation.quickFiles) ||
              saved === 'workspace'
            ? saved
            : saved === 'quick-create'
              ? 'home'
              : explicit ||
                  productNavigation.restoreWorkspace ||
                  config.value['desktopWorkspace']
                ? 'workspace'
                : 'home';
        if (page === 'workspace' || config.value['desktopWorkspace']) {
          const result = await openWorkspaceRequest(workspace, true);
          if (!cancelled)
            setProductPage(
              page === 'workspace' && result.status !== 'completed'
                ? 'home'
                : page,
            );
        } else {
          setProductPage(page);
          void refreshHistory();
          await productNavigation.workspaceIdle?.();
        }
      } catch (cause) {
        if (!cancelled) {
          setProductPage('home');
          setProductError(String(cause));
          void productNavigation.workspaceIdle?.().catch(() => {});
        }
      }
    };
    void launch();
    return () => {
      cancelled = true;
      disposeActiveWorkspace();
    };
    // The initial request is read once. Later switches use the same lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host]);

  useEffect(() => {
    const browserTitle = () => {
      if (host.onShutdown && host.storageKind !== 'browser') return undefined;
      const fileId = session?.getState().session.activeTabId;
      return fileId ? titleControllers.current.get(fileId) : undefined;
    };
    const flush = () =>
      void (async () => {
        if (settingsFlush.current && !(await settingsFlush.current())) return;
        const title = browserTitle();
        if (title?.hasPendingChanges()) await title.flush();
        await session?.flush();
      })().catch(() => {});
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const state = session?.getState();
      if (
        browserTitle()?.hasPendingChanges() ||
        (!host.onShutdown &&
          state &&
          (state.saveStatus === 'saving' ||
            state.saveStatus === 'error' ||
            [...state.filePersistence.values()].some(
              (file) => file.status === 'saving' || file.status === 'error',
            )))
      ) {
        event.preventDefault();
        event.returnValue = '';
      }
      flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', flush);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Desktop quit path: the host awaits this flush before closing;
    // web returns a no-op since its pagehide handler above is the
    // best-effort equivalent for IndexedDB writes.
    const offShutdown =
      host.onShutdown?.(
        async () => {
          await productNavigationWrites.current;
          if (settingsFlush.current && !(await settingsFlush.current()))
            throw new Error('Workspace settings could not be saved');
          const editing = await workspaceEditing.current()();
          if (editing.status !== 'completed' && editing.status !== 'noop')
            throw new Error('Editor could not be saved');
          session?.freeze();
          if (session && !(await session.flush())) {
            session.unfreeze();
            throw new Error('Workspace could not be saved');
          }
        },
        () => session?.unfreeze(),
      ) ?? (() => {});
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      offShutdown();
    };
  }, [session, host]);

  const tabs = snapshot?.session.tabs ?? [];
  const activeTabId = snapshot?.session.activeTabId ?? null;
  // Invalidate before paint: a late navigation effect must not cancel a request
  // started by clicking Present in the newly active document.
  useLayoutEffect(() => {
    presentationRequest.current++;
    if (presentationPending.current) {
      presentationPending.current = false;
      exitPresentationFullscreen(presentationRoot.current);
    }
  }, [activeTabId, session]);
  useEffect(
    () => () => {
      presentationRequest.current++;
      if (presentationPending.current)
        exitPresentationFullscreen(presentationRoot.current);
    },
    [],
  );
  const groups = snapshot ? workspaceTabGroups(snapshot.session) : [];
  const sessionNavigation = snapshot?.session;
  const mountedTabs = useMemo(
    () => (sessionNavigation ? retainedWorkspaceTabs(sessionNavigation) : []),
    [sessionNavigation],
  );
  useLayoutEffect(() => {
    navigationFeedback.commit(session, activeTabId);
    const ticket = navigationFeedback.current();
    if (
      ticket?.actionDone &&
      ticket.targetFileId &&
      !mountedTabs.some((tab) => tab.fileId === ticket.targetFileId)
    )
      navigationFeedback.cancel(ticket);
  }, [navigationFeedback, session, activeTabId, mountedTabs]);
  useEffect(() => {
    documentPreviews.retain(mountedTabs.map((tab) => tab.fileId));
  }, [documentPreviews, mountedTabs]);

  const persistNav = useCallback(
    (
      patch: Partial<WorkspaceSessionSnapshot['session']>,
      target?: WorkspaceSession,
    ) => {
      const owner = target ?? session;
      if (!owner) return;
      const current = owner.getState().session;
      const next = updateWorkspaceNavigation(current, {
        ...patch,
        activeView:
          patch.activeView ??
          ('activeTabId' in patch || 'activeGroupId' in patch
            ? 'file'
            : current.activeView),
      });
      const fileView = (next.activeView ?? 'file') === 'file';
      const rendered = owner === session;
      if (rendered && !fileView) navigationFeedback.cancel();
      const changing =
        fileView &&
        ((current.activeView ?? 'file') !== 'file' ||
          next.activeTabId !== current.activeTabId);
      const existing = rendered ? navigationFeedback.current() : undefined;
      const ticket =
        rendered && changing
          ? (existing ??
            navigationFeedback.begin({
              session: owner,
              sourceFileId: current.activeTabId,
              targetFileId: next.activeTabId,
            }))
          : undefined;
      if (ticket) navigationFeedback.target(ticket, next.activeTabId);
      const retained = new Set(
        retainedWorkspaceTabs(next).map((tab) => tab.fileId),
      );
      const removed = retainedWorkspaceTabs(current).filter(
        (tab) => !retained.has(tab.fileId),
      );
      if (next.activeTabId !== current.activeTabId || removed.length) {
        // Release focus before hiding or unmounting its pane.
        const focused = document.activeElement;
        if (
          focused instanceof HTMLElement &&
          focused.closest('.workspace-pane')
        )
          focused.blur();
      }
      // Native file opens can reach the new session before React has rendered its action registry.
      const commit = () => {
        if (!target)
          return workspaceActionsRef.current.executeAction(
            'workspace.navigation.update',
            { state: next },
          );
        target.setSessionState(next);
        return Promise.resolve<ActionResult>({ status: 'completed' });
      };
      const update = commit().then((result) => {
        if (ticket && !existing) navigationFeedback.settle(ticket, result);
        else if (
          ticket &&
          result.status !== 'completed' &&
          result.status !== 'noop'
        )
          navigationFeedback.cancel(ticket);
        return result;
      });
      removed.forEach((tab) =>
        canvasRef.current?.close(rootOccurrenceId(tab.fileId)),
      );
      return update;
    },
    [session, navigationFeedback],
  );

  // Remove missing files from every group, including groups currently hidden.
  useEffect(() => {
    if (!session || !snapshot) return;
    const next = pruneWorkspaceTabs(
      snapshot.session,
      (id) =>
        snapshot.files.has(id) ||
        snapshot.documents.has(id) ||
        [...snapshot.failedFiles.values()].some(
          (failure) => failure.fileId === id,
        ),
    );
    if (JSON.stringify(next) !== JSON.stringify(snapshot.session))
      persistNav({ groups: next.groups });
  }, [session, snapshot, persistNav]);

  const revealFileInTree = useCallback(
    (fileId: string) => {
      if (!session) return;
      const state = session.getState();
      const path =
        state.files.get(fileId)?.path ??
        state.documents.get(fileId)?.path ??
        [...state.failedFiles.values()].find(
          (failure) => failure.fileId === fileId,
        )?.path;
      if (!path) return;
      persistNav({
        expandedDirs: [
          ...new Set([
            ...state.session.expandedDirs,
            ...workspaceFileDirectories(path),
          ]),
        ],
      });
      setFileTreeReveal((current) => ({
        fileId,
        nonce: (current?.nonce ?? 0) + 1,
      }));
    },
    [session, persistNav],
  );

  const openFile = useCallback(
    async (
      fileId: CellId,
      preserveSource = false,
      navigating = false,
      target = session,
    ): Promise<ActionResult> => {
      if (!target || activeWorkspace.current?.session !== target)
        return { status: 'cancelled', code: 'stale-context' };
      const state = target.getState();
      const path =
        state.files.get(fileId)?.path ??
        state.documents.get(fileId)?.path ??
        [...state.failedFiles.values()].find(
          (failure) => failure.fileId === fileId,
        )?.path;
      if (!path)
        return {
          status: 'rejected',
          code: 'missing-target',
          message:
            locale === 'zh' ? '文件已不存在' : 'The file no longer exists',
        };
      if (!navigating) {
        navigationAbort.current?.abort();
        navigationSequence.current++;
        pendingOrigin.current = null;
        pendingReturn.current = null;
        setNavigationRequest(null);
      }
      if (!preserveSource) entryOrigins.current.delete(fileId);
      setSourceRev((value) => value + 1);
      setFailedPath(null);
      setPickerFileId(null);
      const current = state.session;
      const update = persistNav(
        {
          activeView: 'file',
          expandedDirs: [
            ...new Set([
              ...current.expandedDirs,
              ...workspaceFileDirectories(path),
            ]),
          ],
          tabs: current.tabs.some((tab) => tab.fileId === fileId)
            ? current.tabs
            : [...current.tabs, { fileId }],
          activeTabId: fileId,
        },
        target,
      );
      if (state.files.has(fileId)) canvasRef.current?.openFile(fileId);
      return (await update) ?? { status: 'cancelled', code: 'stale-context' };
    },
    [session, persistNav, locale],
  );

  const focusPath = activeTabId
    ? (snapshot?.files.get(activeTabId) ?? snapshot?.documents.get(activeTabId))
        ?.path
    : undefined;
  const presenceSequence = useRef(0);
  const presenceBusy = useRef(false);
  useEffect(() => {
    setPresence({});
    const current = activeWorkspace.current;
    if (!filePresence || !session || !current || current.session !== session)
      return;
    let running = false,
      disposed = false,
      wasBlocked = false;
    async function refresh() {
      if (
        running ||
        disposed ||
        presenceBusy.current ||
        !current ||
        !filePresence
      )
        return;
      running = true;
      const sequence = ++presenceSequence.current;
      try {
        const response = await filePresence(current.handle, {
          action: 'poll',
          path: focusPath,
        });
        if (wasBlocked && !response.blocked)
          await current.session.syncFromHost();
        if (!disposed && sequence === presenceSequence.current) {
          wasBlocked = !!response.blocked;
          setPresence((old) =>
            JSON.stringify(old) === JSON.stringify(response) ? old : response,
          );
        }
      } catch {
        if (
          !disposed &&
          sequence === presenceSequence.current &&
          current.handle.key.startsWith('remote:')
        )
          setPresence({ offline: true });
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [filePresence, session, focusPath]);
  const coordinate = async (action: PresenceAction) => {
    const current = activeWorkspace.current;
    if (!current || !filePresence || presenceBusy.current || !focusPath) return;
    const sequence = ++presenceSequence.current;
    presenceBusy.current = true;
    try {
      if (action === 'accept' || action === 'publish') {
        const editing = await workspaceEditing.current()();
        if (
          !['completed', 'noop'].includes(editing.status) ||
          !(await current.session.flush())
        )
          throw new Error('请先完成当前文件的保存');
      }
      if (
        activeWorkspace.current !== current ||
        current.session.getState().session.activeTabId !== activeTabId
      )
        return;
      const result = await filePresence(current.handle, {
        action,
        path: focusPath,
        ticket: presence.ticket,
      });
      if (
        sequence === presenceSequence.current &&
        activeWorkspace.current === current
      )
        setPresence(result);
      if (action === 'publish')
        notify('另一台电脑可在此工作区打开当前文件，有效期 10 分钟', 'info');
    } catch (e) {
      notify(String(e), 'error');
    } finally {
      presenceBusy.current = false;
    }
  };
  const continueFile = async () => {
    if (!session || !presence.target) return;
    try {
      await session.syncFromHost();
      const id = session.getState().fileIdByPath.get(presence.target);
      if (!id) throw new Error('接续文件已移动或不可用');
      await openFile(id);
    } catch (e) {
      notify(String(e), 'error');
    }
  };

  const showFailedFile = async (
    path: string,
    target: WorkspaceSession,
  ): Promise<ActionResult> => {
    if (activeWorkspace.current?.session !== target)
      return { status: 'cancelled', code: 'stale-context' };
    const state = target.getState();
    const failure = state.failedFiles.get(path);
    if (!failure)
      return {
        status: 'rejected',
        code: 'missing-target',
        message: locale === 'zh' ? '文件已不存在' : 'The file no longer exists',
      };
    const id = failure.fileId;
    const entry = id
      ? (state.files.get(id) ?? state.documents.get(id))
      : undefined;
    if (
      id &&
      (!entry || entry.path === path) &&
      [...state.failedFiles.values()].filter((item) => item.fileId === id)
        .length === 1
    )
      return openFile(id, false, false, target);
    navigationFeedback.cancel();
    setPickerFileId(null);
    setFailedPath(path);
    return (
      (await persistNav({ activeView: 'file' }, target)) ?? {
        status: 'cancelled',
        code: 'stale-context',
      }
    );
  };

  const receiveWorkspaceFile = useRef<
    (target: WorkspaceFileOpenTarget) => Promise<void>
  >(async () => {});
  receiveWorkspaceFile.current = async ({ path, workspace }) => {
    await flushQuickEditing();
    if (workspace) {
      const result = await openWorkspaceRequest(workspace);
      if (result.status !== 'completed' && result.status !== 'noop')
        throw new Error(
          'message' in result && result.message
            ? result.message
            : '无法切换到所属工作区',
        );
    } else {
      const editing = await workspaceEditing.current()();
      if (editing.status !== 'completed' && editing.status !== 'noop')
        throw new Error(
          'message' in editing && editing.message
            ? editing.message
            : '当前编辑未能保存',
        );
    }
    const active = activeWorkspace.current;
    if (!active) throw new Error('所属工作区尚未打开');
    await active.session.syncFromHost();
    if (activeWorkspace.current !== active)
      throw new Error('工作区已切换，请重新打开文件');
    const current = active.session.getState();
    const id = current.fileIdByPath.get(path);
    const result = current.failedFiles.has(path)
      ? await showFailedFile(path, active.session)
      : id
        ? await openFile(id, false, false, active.session)
        : { status: 'rejected' as const, code: 'missing-target' };
    if (result.status !== 'completed' && result.status !== 'noop')
      throw new Error(
        'message' in result && result.message
          ? result.message
          : '无法打开所选画布',
      );
    if (activeWorkspace.current !== active)
      throw new Error('工作区已切换，请重新打开文件');
    revealProductPage('workspace');
  };
  const acceptingWorkspaceFiles = productPage !== 'loading';
  useEffect(() => {
    if (!acceptingWorkspaceFiles || !subscribeOpenFile) return;
    return subscribeOpenFile((target) => receiveWorkspaceFile.current(target));
  }, [acceptingWorkspaceFiles, subscribeOpenFile]);

  useEffect(() => {
    if (!failedPath || !snapshot || snapshot.failedFiles.has(failedPath))
      return;
    const id = snapshot.fileIdByPath.get(failedPath);
    if (id) openFile(id);
  }, [snapshot, failedPath, openFile]);

  const referenceSnapshots = useMemo(
    () => new WeakMap<object, import('@w-sue/board-core').FrameSnapshot>(),
    [session],
  );
  const instanceHost = useMemo<FrameInstanceHost>(
    () => ({
      source: {
        getSnapshot(frameId) {
          const file = session?.getState().files.get(frameId)?.file;
          if (!file) return null;
          let snapshot = referenceSnapshots.get(file);
          if (!snapshot) {
            snapshot = {
              store: {
                rootId: file.frame.id,
                cells: { [file.frame.id]: file.frame, ...file.cells },
              },
            };
            referenceSnapshots.set(file, snapshot);
          }
          return snapshot;
        },
        subscribe: (listener) => session?.subscribe(listener) ?? (() => {}),
      },
      get(query) {
        const canvas = canvasRef.current;
        const occurrence = canvas?.get(
          refOccurrenceId(query.ownerFileId, query.refId, query.appearance),
        );
        if (!occurrence || occurrence.missing) return null;
        const file = session?.getState().files.get(occurrence.fileId)?.file;
        return {
          occurrenceId: occurrence.id,
          runtime: occurrence.runtime,
          readonly: occurrence.contentReadonly,
          preview: !!file && isRegularCanvas(file),
        };
      },
      acquire(query, options) {
        const canvas = canvasRef.current;
        if (!canvas) return () => {};
        canvas.openFile(query.ownerFileId);
        const opened = canvas.openRef(
          query.ownerFileId,
          query.refId,
          query.parentOccurrenceId ?? rootOccurrenceId(query.ownerFileId),
          query.appearance,
          { activate: !!options?.edit, edit: options?.edit },
        );
        return opened.occurrence
          ? canvas.retainOccurrence(opened.occurrence.id)
          : () => {};
      },
      release(query) {
        canvasRef.current?.close(
          refOccurrenceId(query.ownerFileId, query.refId, query.appearance),
        );
      },
      async commit(occurrenceId, transaction) {
        const result = await canvasRef.current?.dispatch(
          occurrenceId,
          transaction,
        );
        if (!result)
          return { status: 'rejected', message: 'Canvas is unavailable' };
        return result.ok
          ? { status: 'accepted' }
          : {
              status: 'rejected',
              message: result.diagnostics[0]?.message,
            };
      },
      updateContentOffset(occurrenceId, mindRootId, offset) {
        const occurrence = canvasRef.current?.get(occurrenceId);
        const owner = occurrence?.ownerFileId
          ? session?.getState().files.get(occurrence.ownerFileId)?.file
          : undefined;
        const ref =
          owner && occurrence?.refId
            ? owner.cells[occurrence.refId]
            : undefined;
        if (!ref || !isFrameReferenceCell(ref)) return;
        void canvasRef.current?.updateRefShell(occurrenceId, {
          data: {
            mindOffsets: {
              ...(ref.data.mindOffsets ?? {}),
              [mindRootId]: offset,
            },
          },
        });
      },
    }),
    [session, referenceSnapshots],
  );

  const placeReference = useCallback(
    async (fileId: CellId, point: [number, number]) => {
      if (!session || !placeTarget || placeTarget.fileId !== fileId) return;
      const frames = [...session.getState().files.values()]
        .map((item) => item.file)
        .filter((item) => item.format === 'verd-frame');
      const blocked = placeTarget.kind
        ? null
        : assessReferencePlace(frames, fileId, placeTarget.targetId);
      if (blocked) {
        setPlaceTarget(null);
        notify(blocked);
        return;
      }
      const entry = session.getState().files.get(fileId);
      if (!entry || entry.file.format !== 'verd-frame') return;
      const refId = crypto.randomUUID();
      const document = placeTarget.newDocument
        ? createDocumentFile(crypto.randomUUID())
        : null;
      const targetId = document?.id ?? placeTarget.targetId;
      const cell = (
        placeTarget.kind === 'document-frame'
          ? createDocumentFrameCell
          : placeTarget.kind === 'document'
            ? createDocumentReferenceCell
            : createFrameReferenceCell
      )(refId, targetId, {
        x: point[0],
        y: point[1],
        width: placeTarget.kind ? 480 : 320,
        height: placeTarget.kind ? 400 : 200,
      });
      const result = await applyWorkspaceAction(
        document && isDocumentFrameCell(cell)
          ? {
              type: 'create-document-frame',
              ownerFrameId: fileId,
              document,
              cell,
              label: 'create-document-frame',
            }
          : {
              type: 'file',
              file: {
                ...entry.file,
                frame: {
                  ...entry.file.frame,
                  children: [...entry.file.frame.children, refId],
                },
                cells: { ...entry.file.cells, [refId]: cell },
              },
              label: 'reference-existing',
            },
      );
      setPlaceTarget(null);
      if (!result.ok)
        notify(result.diagnostics.map((item) => item.message).join('; '));
    },
    [session, placeTarget, notify, applyWorkspaceAction],
  );
  const closeTabs = useCallback(
    (fileId: CellId, scope: TabCloseScope = 'self') => {
      if (!session) return;
      const current = session.getState().session;
      const next = closeWorkspaceTabs(current, fileId, scope);
      if (next !== current) {
        persistNav({ groups: next.groups });
      }
    },
    [session, persistNav],
  );

  const reorderTab = useCallback(
    (fileId: CellId, targetFileId: CellId, position: 'before' | 'after') => {
      if (!session) return;
      const current = session.getState().session;
      const tabs = current.tabs.filter((tab) => tab.fileId !== fileId);
      const moved = current.tabs.find((tab) => tab.fileId === fileId);
      if (!moved || fileId === targetFileId) return;
      const at = tabs.findIndex((tab) => tab.fileId === targetFileId);
      if (at < 0) return;
      tabs.splice(position === 'before' ? at : at + 1, 0, moved);
      persistNav({ tabs });
    },
    [session, persistNav],
  );

  const createCanvas = useCallback(
    async (dirPath: string) => {
      if (!session) return;
      const ticket = navigationFeedback.current();
      const frameId = uuid();
      const file = createFrameFile(createFrameCell(frameId));
      const base = `${file.frame.name || '未命名画布'}.verd`;
      const result = await applyWorkspaceAction({
        type: 'create-file',
        file,
        path: dirPath ? `${dirPath}/${base}` : base,
        label: 'create-canvas',
      });
      if (result.ok && (!ticket || navigationFeedback.isCurrent(ticket)))
        return openFile(frameId);
      return undefined;
    },
    [session, openFile, applyWorkspaceAction, navigationFeedback],
  );

  const createDocument = useCallback(
    async (dirPath: string) => {
      if (!session) return;
      const ticket = navigationFeedback.current();
      const fileId = uuid();
      const file = createDocumentFile(fileId);
      const taken = new Set(session.getState().fileIdByPath.keys());
      const path = documentPathFor(file, dirPath, taken);
      const result = await applyWorkspaceAction({
        type: 'create-file',
        file,
        path,
        label: 'create-document',
      });
      if (result.ok && (!ticket || navigationFeedback.isCurrent(ticket))) {
        createdDocumentRef.current = fileId;
        return openFile(fileId);
      }
      return undefined;
    },
    [session, openFile, applyWorkspaceAction, navigationFeedback],
  );

  const createMarkdown = useCallback(
    async (dirPath: string) => {
      if (!session) return;
      const ticket = navigationFeedback.current();
      const state = session.getState();
      const taken = new Set([
        ...state.fileIdByPath.keys(),
        ...state.entries.map((entry) => entry.path),
      ]);
      const path = markdownPathFor(
        locale === 'zh' ? '未命名文档' : 'Untitled',
        dirPath,
        taken,
      );
      const file = createMarkdownDocumentFile(path);
      const result = await applyWorkspaceAction({
        type: 'create-file',
        file,
        path,
        label: 'create-markdown',
      });
      if (result.ok && (!ticket || navigationFeedback.isCurrent(ticket))) {
        createdDocumentRef.current = file.id;
        return openFile(file.id);
      }
      return undefined;
    },
    [session, locale, openFile, applyWorkspaceAction, navigationFeedback],
  );

  const upgradeMarkdownToNative = useCallback(
    async (fileId: CellId) => {
      if (!session) return;
      const result = await applyWorkspaceAction({
        type: 'upgrade-markdown-to-document',
        fileId,
        label: 'upgrade-markdown-to-document',
      });
      if (result.ok && result.restored?.fileId) {
        notify(
          locale === 'zh'
            ? '已升级为原生文档 (.verd-doc.json)，原 Markdown 已移入回收站并自动更新工作区链接。'
            : 'Upgraded to native document (.verd-doc.json). Original Markdown moved to trash and links updated.',
        );
        return openFile(result.restored.fileId);
      }
      return undefined;
    },
    [session, locale, notify, openFile, applyWorkspaceAction],
  );

  const convertDocumentToMarkdown = useCallback(
    async (fileId: CellId) => {
      if (!session) return;
      const state = session.getState();
      const entry = state.documents.get(fileId);
      if (!entry || entry.file.format !== 'verd-document') return;
      const dir = entry.path.includes('/')
        ? entry.path.slice(0, entry.path.lastIndexOf('/'))
        : '';
      const taken = new Set([
        ...state.fileIdByPath.keys(),
        ...state.entries.map((item) => item.path),
      ]);
      const targetPath = markdownPathFor(entry.file.title, dir, taken);
      const assetRewrites: Record<string, string> = {};
      const assetSrcs = new Set<string>();
      const walkAssets = (node: {
        type?: string;
        attrs?: Record<string, unknown>;
        content?: unknown[];
      }) => {
        if (
          node.type === 'image' &&
          typeof node.attrs?.['src'] === 'string' &&
          node.attrs['src'].startsWith('verd-asset:')
        )
          assetSrcs.add(node.attrs['src']);
        if (Array.isArray(node.content))
          node.content.forEach((child) => walkAssets(child as typeof node));
      };
      walkAssets(entry.file.text.content);
      for (const src of assetSrcs) {
        try {
          const raw = await session.readRawFile(src.slice(11));
          const fileName = src.split('/').pop() ?? 'image.png';
          const ext = fileName.split('.').pop()?.toLowerCase() ?? 'png';
          const blob = new Blob([raw.content as BlobPart], {
            type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
          });
          assetRewrites[src] = await storeWorkspaceMarkdownImage(
            session,
            targetPath,
            new File([blob], fileName, { type: blob.type }),
          );
        } catch {
          /* Keep original src if resource is missing. */
        }
      }
      const result = await applyWorkspaceAction({
        type: 'convert-document-to-markdown',
        fileId,
        assetRewrites,
        label: 'convert-document-to-markdown',
      });
      if (result.ok && result.restored?.fileId) {
        notify(
          locale === 'zh'
            ? '已在工作区生成 Markdown (.md) 副本，原原生文档已保留。'
            : 'Saved a workspace Markdown (.md) copy. Original native document was preserved.',
        );
        return openFile(result.restored.fileId);
      }
      return undefined;
    },
    [session, locale, notify, openFile, applyWorkspaceAction],
  );

  /**
   * Restore feeds for mounted document editors: each undo/redo (or
   * adopt-disk/external replay) bumps the file's revision so the editor
   * re-applies content and selection instead of treating it as an echo.
   */
  const documentRestoreRef = useRef(
    new Map<CellId, { revision: number; selection?: DocumentSelection }>(),
  );
  const runHistory = useCallback(
    async (direction: 'undo' | 'redo') => {
      if (!session) return;
      const result = workspaceActionCommandResult(
        await workspaceActionsRef.current.executeAction(
          `workspace.history.${direction}`,
        ),
      );
      if (!result.ok) {
        if (result.diagnostics.length)
          notify(
            `${locale === 'zh' ? (direction === 'undo' ? '撤销失败：' : '重做失败：') : `${direction} failed: `}${result.diagnostics.map((item) => item.message).join('; ')}`,
            'error',
          );
        return;
      }
      const restored = result.restored;
      if (!restored) return;
      const state = session.getState();
      const origin = restored.origin;
      const owner = origin && state.files.get(origin.canvasId)?.file;
      const shell = owner && owner.cells[origin!.cellId];
      if (
        origin &&
        isDocumentFrameCell(shell) &&
        shell.data.targetDocumentId === restored.fileId
      ) {
        const revision =
          (embeddedRestoreRef.current.get(origin.instanceId)?.revision ?? 0) +
          1;
        embeddedRestoreRef.current.set(origin.instanceId, {
          revision,
          selection: restored.selection as DocumentSelection | undefined,
        });
        openFile(origin.canvasId);
        setEmbeddedEditRequest({
          instanceId: origin.instanceId,
          nonce: Date.now(),
        });
        return;
      }
      if (state.documents.has(restored.fileId)) {
        const slot = documentRestoreRef.current.get(restored.fileId) ?? {
          revision: 0,
        };
        documentRestoreRef.current.set(restored.fileId, {
          revision: slot.revision + 1,
          selection: restored.selection as DocumentSelection | undefined,
        });
      }
      const currentRoot = frameControllers.current.get(
        state.session.activeTabId ?? '',
      );
      const inline = currentRoot?.getActiveController();
      if (
        inline &&
        inline !== currentRoot &&
        inline.runtime.mountedRootId === restored.fileId &&
        state.files.has(restored.fileId)
      )
        return;
      // History touching a background file activates it (§5.6); the
      // trashed-tab effect closes tabs whose files an undo deleted.
      if (
        state.session.activeTabId !== restored.fileId &&
        (state.documents.has(restored.fileId) ||
          state.files.has(restored.fileId))
      )
        openFile(restored.fileId);
    },
    [session, openFile, locale, notify],
  );

  /**
   * One chronological history source shared by canvas and document editors
   * (§5.3): both route undo/redo here, the session replays file snapshots.
   */
  const historyAdapter = useMemo(
    () => ({
      undo: () => runHistory('undo'),
      redo: () => runHistory('redo'),
      canUndo: () => session?.getState().canUndo ?? false,
      canRedo: () => session?.getState().canRedo ?? false,
      busy: () => session?.getState().saveStatus === 'saving',
    }),
    [session, runHistory],
  );

  const onDocumentChange = useCallback(
    (fileId: CellId) => (change: DocumentEditorChange) => {
      if (!session) return;
      const live = session.getState().documents.get(fileId)?.file;
      if (!live) return;
      return applyWorkspaceAction({
        type: 'file',
        file: {
          ...live,
          text: change.value,
          ...(change.comments ? { comments: [...change.comments] } : {}),
        },
        label: 'document-edit',
        history: {
          group: change.historyGroup,
          selectionBefore: change.selectionBefore,
          selectionAfter: change.selectionAfter,
          name: change.source,
        },
      });
    },
    [session, applyWorkspaceAction],
  );

  const saveStateFor = (entry: WorkspaceFileEntry): DocumentSaveState => {
    if (entry.conflicted) return 'conflicted';
    const id = isTextDocumentFile(entry.file)
      ? entry.file.id
      : entry.file.frame.id;
    const status = persistenceForPage(id).status;
    return status === 'idle' ? 'unsaved' : status;
  };

  const onChange = useCallback(
    (mountedFrameId: CellId) => (change: CellChange) => {
      if (!session) return;
      try {
        const existing = new Map(
          [...session.getState().files.entries()].map(
            ([id, entry]) => [id, entry.file] as const,
          ),
        );
        const partitioned = partitionCellStore(change.snapshot.store, {
          existing,
        });
        const updated = partitioned.files.filter((file) => {
          const previous = existing.get(file.frame.id);
          return !!previous && !sameFrameContent(previous, file);
        });
        const created = partitioned.files.some(
          (file) => !existing.has(file.frame.id),
        );
        if (!updated.length && !created) return;
        // Session persistence clones files. Hold the runtime's committed
        // snapshot for its exact content echo so FrameCanvas does not replace
        // the same edit with a second, fully cloned store. A rejection, undo or
        // external update differs from these files and takes the normal path.
        // Promoted owned Frames change the store's structure: their canonical
        // reference shells must replace the raw import/creation snapshot.
        if (!partitioned.references.size)
          emittedRef.current = {
            files: new Map(
              partitioned.files.map((file) => [file.frame.id, file]),
            ),
            snapshot: change.snapshot,
          };
        if (updated.length <= 1) {
          const sourceId = updated[0]?.frame.id ?? mountedFrameId;
          void applyWorkspaceAction({
            type: 'edit-file',
            sourceFileId: sourceId,
            store: change.snapshot.store,
            label: change.transaction.id,
          }).then((result) => {
            if (!result.ok)
              notify(result.diagnostics.map((item) => item.message).join('; '));
          });
          return;
        }
        void applyWorkspaceAction({
          type: 'edit-files',
          edits: updated.map((file) => ({
            sourceFileId: file.frame.id,
            store: {
              rootId: file.frame.id,
              cells: { [file.frame.id]: file.frame, ...file.cells },
            },
          })),
          label: change.transaction.id,
        });
      } catch {
        // The runtime already rejected invalid stores; ignore echoes.
      }
    },
    [session, notify, applyWorkspaceAction],
  );

  /** Owning file root for a cell: the first frame ancestor in the assembled store. */
  const ownerOfCell = useCallback(
    (id: CellId, fallback: CellId): CellId => {
      const store = session?.getState().store;
      if (!store) return fallback;
      const index = indexCells(store);
      const ascend = (cellId: CellId) =>
        index.parentOf.get(cellId) ??
        index.domainOwnerOf.get(cellId) ??
        index.groupOf.get(cellId);
      let owner = ascend(id);
      while (owner && !isFrameCell(store.cells[owner])) owner = ascend(owner);
      return owner ?? fallback;
    },
    [session],
  );

  const onDuplicateReference = useCallback(
    (mountedFrameId: CellId) => (refIds: string[]) => {
      if (!session) return;
      refIds.forEach(
        (refId) =>
          void applyWorkspaceAction({
            type: 'duplicate-reference',
            ownerFrameId: ownerOfCell(refId, mountedFrameId),
            refId,
            label: 'duplicate-reference',
          }),
      );
    },
    [session, ownerOfCell, applyWorkspaceAction],
  );

  const exportFrame = useCallback(
    async (fileId: CellId, format: 'json' | 'markdown' = 'json') => {
      if (!session) return;
      const state = session.getState();
      const docEntry = state.documents.get(fileId);
      if (format === 'markdown' && docEntry) {
        if (docEntry.file.format === 'verd-markdown') {
          const { content, warnings } = serializeWorkspaceMarkdownFile(
            docEntry.file,
          );
          if (warnings.length)
            notify(
              (locale === 'zh'
                ? '部分格式无法导出为 Markdown：'
                : 'Some formatting could not be exported to Markdown: ') +
                warnings.map((item) => item.message).join('; '),
            );
          download(
            `${docEntry.file.title || documentDisplayName(docEntry.path)}.md`,
            new Blob([content], { type: 'text/markdown' }),
          );
          return;
        }
        const file = (await inlineFileAssets(
          session,
          docEntry.file,
        )) as WorkspaceTextDocumentFile;
        const { markdown, warnings } = serializeTextDocumentToMarkdown(
          file.text,
        );
        if (warnings.length)
          notify(
            (locale === 'zh'
              ? '部分格式无法导出为 Markdown：'
              : 'Some formatting could not be exported to Markdown: ') +
              warnings.map((item) => item.message).join('; '),
          );
        download(
          `${file.title || documentDisplayName(docEntry.path)}.md`,
          new Blob([markdown], { type: 'text/markdown' }),
        );
        return;
      }
      const files = session.exportWorkspaceFiles(fileId);
      if (!files.length) return;
      const value = await createWorkspacePackage(
        files,
        fileId,
        async (path) => (await session.readRawFile(path)).content,
      );
      const entry = docEntry ?? state.files.get(fileId);
      const name =
        docEntry?.file.title ||
        state.files.get(fileId)?.file.frame.name ||
        canvasDisplayName(entry?.path ?? 'frame');
      download(
        `${name}${value.format === 'verd-document' ? '.verd-doc.json' : '.verd'}`,
        new Blob([JSON.stringify(value, null, 2)], {
          type: 'application/json',
        }),
      );
    },
    [session, locale, notify],
  );

  const importNativeCanvas = useCallback(
    async (file: File) => {
      if (!session) return;
      if (file.size > WORKSPACE_PACKAGE_MAX_JSON_BYTES)
        throw new Error('文件超过 384 MiB 上限');
      const prepared = await parseWorkspacePackage(
        JSON.parse(await file.text()),
      );
      if (!prepared) throw new Error('Unsupported native canvas');
      const state = session.getState();
      const remapped = remapWorkspaceFiles(
        prepared.files,
        (id) => !!state.store.cells[id] || state.documents.has(id),
        uuid,
      );
      const result = await applyWorkspaceAction({
        type: 'import-files',
        files: remapped.files,
        resources: prepared.resources,
        label: 'import-native-canvas',
      });
      if (!result.ok)
        throw new Error(
          result.diagnostics.map((item) => item.message).join('; '),
        );
      await openFile(
        remapped.idMap.get(prepared.rootFileId) ?? prepared.rootFileId,
      );
    },
    [session, applyWorkspaceAction, openFile],
  );

  const importDocument = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const selectedFiles = Array.from(event.target.files ?? []);
      const file = selectedFiles[0];
      event.target.value = '';
      if (!file || !session) return;
      if (
        /\.zip$/i.test(file.name) ||
        selectedFiles.length > 1 ||
        file.webkitRelativePath
      ) {
        try {
          const imported = await importMarkdownCollection(selectedFiles);
          const state = session.getState();
          const remapped = remapWorkspaceFiles(
            imported.files.map((item) => item.file),
            (id) => !!state.store.cells[id] || state.documents.has(id),
            uuid,
          ).files;
          imported.files = imported.files.map((item, index) => ({
            ...item,
            file: remapped[index],
          }));
          const taken = new Set(
            session.getState().entries.map((item) => item.path),
          );
          const files = imported.files.map((item) => {
            let path = item.path;
            let i = 1;
            while (taken.has(path)) {
              path = item.path.replace(
                /(\.verd(?:(?:-doc)?\.json)?)$/,
                ` ${i++}$1`,
              );
            }
            taken.add(path);
            return { ...item, path };
          });
          const result = await applyWorkspaceAction({
            type: 'batch',
            files,
            resources: imported.resources?.map((item) => ({
              assetId: item.path.split('/').pop()!,
              content: item.content,
            })),
            label: 'import-collection',
          });
          if (!result.ok)
            throw new Error(
              result.diagnostics.map((item) => item.message).join('; '),
            );
          notify(
            `导入 ${files.length} 篇文档。` +
              (imported.warnings.length ? imported.warnings.join('; ') : ''),
          );
        } catch (cause) {
          notify(String(cause), 'error');
        }
        return;
      }
      try {
        if (file.size > WORKSPACE_PACKAGE_MAX_JSON_BYTES)
          throw new Error('JSON import exceeds 384 MiB');
        const definition = await file.text();
        let resources: WorkspaceResource[] | undefined;
        let imported: WorkspaceFile[] | null = null;
        if (/\.(md|markdown)$/i.test(file.name)) {
          // Markdown imports become new standalone documents.
          const id = uuid();
          const { document: text, warnings } = parseMarkdownToTextDocument(
            definition,
            { id },
          );
          imported = [
            {
              format: 'verd-document',
              version: 1,
              id,
              title: file.name.replace(/\.(md|markdown)$/i, ''),
              text,
            },
          ];
          if (warnings.length)
            notify(
              (locale === 'zh'
                ? '部分 Markdown 结构已降级：'
                : 'Some Markdown structures were degraded: ') +
                warnings.map((item) => item.message).join('; '),
            );
        } else {
          let parsed: unknown;
          try {
            parsed = JSON.parse(definition);
          } catch {
            parsed = null;
          }
          const prepared = await parseWorkspacePackage(parsed);
          imported = prepared?.files ?? null;
          if (
            prepared &&
            (parsed as { version?: number })?.version === 2 &&
            (parsed as { format?: string })?.format === 'verd-canvas-bundle'
          )
            resources = prepared.resources;
        }
        if (!imported && parseLegacy) {
          const snapshot = await parseLegacy(definition, file.name);
          imported = partitionCellStore(snapshot.store).files;
        }
        if (!imported?.length) throw new Error('Unsupported or empty document');
        const result = await applyWorkspaceAction({
          type: 'import-files',
          files: imported,
          resources,
          label: 'import',
        });
        if (!result.ok)
          notify(
            `${locale === 'zh' ? '导入失败：' : 'Import failed: '}${result.diagnostics.map((item) => item.message).join('; ')}`,
            'error',
          );
      } catch (cause) {
        notify(
          `${locale === 'zh' ? '导入失败：' : 'Import failed: '}${cause instanceof Error ? cause.message : String(cause)}`,
          'error',
        );
      }
    },
    [session, parseLegacy, locale, notify, applyWorkspaceAction],
  );

  useEffect(() => {
    restoreOriginHandler.current();
  }, [snapshot?.session.activeTabId, snapshot?.session.activeGroupId]);
  useEffect(
    () => workspaceActions.invalidate(),
    [
      workspaceActions,
      readonly,
      presentationReadonly,
      switchingWorkspace,
      history,
      currentHistoryId,
      navigationOrigins.length,
    ],
  );
  workspaceSurfaceState.current = {
    allowWorkspaceSwitching: allowWorkspaceSwitching && !presentationReadonly,
    capabilities: host.capabilities,
    isDefaultWorkspace,
    workspaceHistory: host.listWorkspaceHistory
      ? new Set(history.map((entry) => entry.id))
      : undefined,
    currentHistoryId,
    hasOrigin: navigationOrigins.length > 0,
    returnSources: new Map(
      [...entryOrigins.current].map(([id, origin]) => [
        id,
        snapshot?.files.has(origin.fileId) ||
        snapshot?.documents.has(origin.fileId)
          ? origin.fileId
          : origin.kind === 'canvas'
            ? (origin.sourceFileId ?? origin.fileId)
            : origin.fileId,
      ]),
    ),
  };
  workspaceDialogs.current['reload'] = () => window.location.reload();
  workspaceDialogs.current['open-folder'] = () =>
    openWorkspaceRequest({ pick: true }).finally(() =>
      setMenuFocusRequest((current) => current + 1),
    );
  workspaceDialogs.current['open-history'] = (args) =>
    openWorkspaceRequest({
      historyId: String(workspaceActionArgument(args, 'historyId')),
    }).finally(() => setMenuFocusRequest((current) => current + 1));
  workspaceDialogs.current['open-patterns'] = () =>
    openWorkspaceRequest({ patterns: true }).finally(() =>
      setMenuFocusRequest((current) => current + 1),
    );
  workspaceDialogs.current['open-builtin'] = () =>
    openWorkspaceRequest({ default: true }).finally(() =>
      setMenuFocusRequest((current) => current + 1),
    );
  const changeProductPage = async (page: ProductPage) => {
    if (page === productPage) return true;
    if (switchingRef.current) return false;
    try {
      await flushQuickEditing();
      if (productPage === 'workspace' && session) {
        if (settingsFlush.current && !(await settingsFlush.current()))
          return false;
        const editing = await workspaceEditing.current()();
        if (editing.status !== 'completed' && editing.status !== 'noop')
          throw new Error('当前编辑未能保存');
        if (!(await session.flush())) throw new Error('当前工作区未能保存');
      }
      revealProductPage(page);
      if (page === 'home') void refreshHistory();
      return true;
    } catch (cause) {
      notify(String(cause), 'error');
      setProductError(String(cause));
      return false;
    }
  };
  enterQuickFiles.current = () => changeProductPage('quick-create');
  const productNav = productNavigation && productPage !== 'loading' && (
    <ProductNav
      locale={locale}
      page={productPage}
      hasQuickFiles={!!productNavigation.quickFiles}
      onPage={(page) =>
        void changeProductPage(page).then(async (changed) => {
          if (changed && page === 'quick-create') await quickTabs.showList();
        })
      }
    />
  );
  const productOpenWorkspace = async (request: OpenWorkspaceRequest) => {
    setProductError('');
    const result = await openWorkspaceRequest(request);
    if (result.status === 'failed' || result.status === 'rejected')
      setProductError(result.message ?? result.code);
    return result;
  };
  const showWorkspaceFile = async (fileId: CellId) => {
    try {
      await flushQuickEditing();
    } catch (cause) {
      return {
        status: 'failed' as const,
        code: 'save-failed',
        message: String(cause),
      };
    }
    const result = await openFile(fileId);
    if (
      (result.status === 'completed' || result.status === 'noop') &&
      productPage !== 'workspace'
    )
      revealProductPage('workspace');
    return result;
  };
  const requestWorkspaceFile = (fileId: CellId) => {
    void workspaceActions
      .executeAction('workspace.file.open', { fileId })
      .then((result) => {
        if (result.status === 'failed' || result.status === 'rejected')
          notify(result.message ?? result.code, 'error');
      });
  };
  const quickList = productNavigation?.quickFiles && (
    <ProductQuickFiles
      locale={locale}
      actions={productNavigation.quickFiles}
      visible={!productNavigation.quickFileTabs || quickTabs.listVisible}
      onPartialOpenError={quickTabs.reportOpenError}
    />
  );
  const renderProduct = (layout: ReactNode) => (
    <>
      {layout}
      {quickTabs.render(quickList)}
    </>
  );
  const productView =
    productNavigation && productPage === 'home' ? (
      <ProductHome
        locale={locale}
        history={history}
        currentHistoryId={currentHistoryId}
        onResume={
          session ? () => void changeProductPage('workspace') : undefined
        }
        onOpen={(id) =>
          void productOpenWorkspace({ historyId: id, create: false })
        }
        onOpenFolder={
          workspaceHostSupports(host, 'pickWorkspace')
            ? () => void productOpenWorkspace({ pick: true })
            : undefined
        }
        onOpenBuiltin={
          workspaceHostSupports(host, 'openBuiltinWorkspace')
            ? () => void productOpenWorkspace({ default: true })
            : undefined
        }
        onOpenPatterns={
          workspaceHostSupports(host, 'openPatternWorkspace')
            ? () => void productOpenWorkspace({ patterns: true })
            : undefined
        }
        onCreate={
          host.createWorkspace
            ? () => setCreateProductWorkspace(true)
            : undefined
        }
      />
    ) : productNavigation?.quickFiles && productPage === 'quick-create' ? (
      productNavigation.quickFileTabs ? (
        <div className="quick-file-tabs-slot" ref={quickTabs.slot} />
      ) : (
        quickList
      )
    ) : null;
  const productDialog = createProductWorkspace &&
    host.createWorkspace &&
    productPage !== 'loading' && (
      <ProductWorkspaceDialog
        locale={locale}
        onClose={() => setCreateProductWorkspace(false)}
        onPickParent={
          host.pickWorkspaceParent
            ? () => host.pickWorkspaceParent!()
            : undefined
        }
        onCreate={async (name, parentPath) => {
          const result = await openWorkspaceRequest(
            undefined,
            false,
            undefined,
            () =>
              host.createWorkspace!(
                parentPath ? { name, parentPath } : { name },
              ),
          );
          if (result.status === 'failed' || result.status === 'rejected')
            throw new Error(result.message ?? result.code);
          return result.status === 'completed' || result.status === 'noop';
        }}
      />
    );
  const workspaceLoading = (
    <div className="workspace-loading" role="status">
      <LoaderCircle strokeWidth={1.75} size={24} aria-hidden />
      <span>{locale === 'zh' ? '正在打开工作区…' : 'Opening workspace…'}</span>
    </div>
  );
  if (productPage === 'loading') return renderProduct(workspaceLoading);
  if (productNavigation && (!session || !snapshot))
    return renderProduct(
      <div
        className="product-shell"
        data-product-page={productPage}
        style={workspaceDesign}
      >
        <aside className="workspace-sidebar">{productNav}</aside>
        <main>
          {messageHolder}
          {productError && <p role="alert">{productError}</p>}
          {error && productPage === 'home' && (
            <div role="alert" className="product-load-error">
              <h2>
                {locale === 'zh'
                  ? '无法打开工作区'
                  : 'Unable to open workspace'}
              </h2>
              <p>{error}</p>
            </div>
          )}
          {productView}
          {productDialog}
        </main>
      </div>,
    );
  if (error)
    return renderProduct(
      <div className="workspace-error" role="alert">
        <div className="workspace-error-card">
          <TriangleAlert strokeWidth={1.75} size={32} aria-hidden />
          <h1>
            {locale === 'zh' ? '无法打开工作区' : 'Unable to open workspace'}
          </h1>
          <p>{error}</p>
          <WorkspaceButton
            intent="primary"
            type="button"
            onClick={() =>
              void workspaceActions.executeAction('workspace.reload')
            }
          >
            {workspaceActionName('workspace.reload')}
          </WorkspaceButton>
          {allowWorkspaceSwitching &&
            !presentationReadonly &&
            history.length > 0 && (
              <div className="workspace-recovery-history">
                <h2>
                  {locale === 'zh' ? '已打开的工作区' : 'Opened workspaces'}
                </h2>
                {history.map((entry) => (
                  <WorkspaceButton
                    key={entry.id}
                    type="button"
                    data-testid={`workspace-history-${entry.id}`}
                    disabled={
                      switchingWorkspace ||
                      !workspaceActionState('workspace.open-history', {
                        historyId: entry.id,
                      }).enabled
                    }
                    onClick={() =>
                      void workspaceActions.executeAction(
                        'workspace.open-history',
                        { historyId: entry.id },
                      )
                    }
                  >
                    {entry.name}
                    {entry.description ? ` · ${entry.description}` : ''}
                  </WorkspaceButton>
                ))}
              </div>
            )}
          {workspaceActionState('workspace.open-folder').visible && (
            <>
              <WorkspaceButton
                type="button"
                disabled={
                  !workspaceActionState('workspace.open-folder').enabled
                }
                onClick={() =>
                  void workspaceActions.executeAction('workspace.open-folder')
                }
              >
                {workspaceActionName('workspace.open-folder')}
              </WorkspaceButton>
              <WorkspaceButton
                type="button"
                disabled={
                  !workspaceActionState('workspace.open-builtin').enabled
                }
                onClick={() =>
                  void workspaceActions.executeAction('workspace.open-builtin')
                }
              >
                {workspaceActionName('workspace.open-builtin')}
              </WorkspaceButton>
            </>
          )}
        </div>
      </div>,
    );
  if (!session || !snapshot) return renderProduct(workspaceLoading);

  const files = snapshot.files;
  const documents = snapshot.documents;
  const captureNavigationOrigin = (
    reference?: FrameOpenSource,
    fromFileId?: string,
  ): NavigationOrigin | undefined => {
    if (!session) return undefined;
    const state = session.getState(),
      fileId = fromFileId ?? state.session.activeTabId;
    if (!fileId) return undefined;
    const rootFrame = frameControllers.current.get(fileId);
    const activeFrame = rootFrame?.getActiveController();
    const frame =
      reference && rootFrame?.runtime.store.rootId === reference.sourceFileId
        ? rootFrame
        : activeFrame;
    if (frame)
      return {
        kind: 'canvas',
        fileId,
        sourceFileId:
          frame.getActionContext().fileId ?? frame.runtime.store.rootId,
        occurrenceId: frame.getActionContext().occurrenceId,
        appearancePath: frame.getActionContext().appearancePath,
        groupId: state.session.activeGroupId,
        selection: structuredClone(frame.runtime.selection),
        camera: frame.getCamera(),
        embeddedDocument: frame.captureDocumentEditingView() ?? undefined,
        reference: reference
          ? { fileId: reference.sourceFileId, cellId: reference.refId }
          : undefined,
      };
    const documentController = documentControllers.current.get(fileId);
    if (documentController) {
      const content = document.querySelector<HTMLElement>(
        '.workspace-pane.is-active .document-page__content',
      );
      return {
        kind: 'document',
        fileId,
        groupId: state.session.activeGroupId,
        selection: documentController.getSelection(),
        revision: JSON.stringify(documentController.getDocument().content),
        scroll: {
          top: content?.scrollTop ?? 0,
          left: content?.scrollLeft ?? 0,
        },
      };
    }
    return undefined;
  };
  navigationResultHandler.current = (
    requestId: number,
    result: { status: 'revealed' | 'unavailable' | 'cancelled'; code?: string },
  ) => {
    if (requestId !== navigationSequence.current) return;
    if (
      result.status === 'revealed' &&
      pendingOrigin.current?.requestId === requestId
    ) {
      const origin = pendingOrigin.current.origin;
      const targetFileId = pendingOrigin.current.targetFileId;
      if (session.getState().session.activeTabId !== targetFileId) {
        pendingOrigin.current = null;
        return;
      }
      if (targetFileId !== origin.fileId) {
        entryOrigins.current.set(targetFileId, origin);
        setSourceRev((value) => value + 1);
      }
      pendingOrigin.current = null;
      setNavigationOrigins((previous) => [...previous, origin]);
    } else if (result.status === 'unavailable') {
      pendingOrigin.current = null;
      notify(
        locale === 'zh'
          ? result.code === 'stale-reference'
            ? '引用位置已变化，请重新选择。'
            : '目标对象不存在、已隐藏或无法定位。'
          : result.code === 'stale-reference'
            ? 'The reference changed. Please select it again.'
            : 'The target is missing, hidden or unavailable.',
        'error',
      );
    }
  };
  const navigateTarget = async (
    target: WorkspaceTarget,
    remember = true,
    reference?: FrameOpenSource,
    frameReference?: WorkspaceNavigationRequest['frameReference'],
    searchMatch?: {
      revision: string;
      term: string;
      text: string;
      from?: number;
    },
    fromWorkspaceSearch = false,
  ) => {
    if (!session) return;
    if (fromWorkspaceSearch) {
      try {
        await flushQuickEditing();
      } catch (cause) {
        notify(String(cause), 'error');
        return;
      }
    }
    if (target.kind === 'folder') {
      const state = session.getState();
      const matches = findFoldersById(state.entries, target.folderId);
      if (matches.length !== 1) {
        notify(
          locale === 'zh'
            ? matches.length
              ? '文件夹身份存在冲突，无法定位。'
              : '文件夹不存在。'
            : matches.length
              ? 'The folder identity is ambiguous.'
              : 'The folder does not exist.',
          'error',
        );
        return;
      }
      if (presenting) changePresentation(false);
      const path = matches[0].path;
      persistNav({
        expandedDirs: [
          ...new Set([
            ...state.session.expandedDirs,
            ...workspaceFileDirectories(path),
            path,
          ]),
        ],
      });
      setFolderReveal((current) => ({
        folderId: target.folderId,
        nonce: (current?.nonce ?? 0) + 1,
      }));
      return;
    }

    // Capture the source before yielding for a cold target; feedback must not
    // retarget the original caret, scroll position or editing surface.
    const origin = remember ? captureNavigationOrigin(reference) : undefined;
    const capturedSession = session;
    const sourceId = session.getState().session.activeTabId;
    const source = sourceId
      ? frameControllers.current.get(sourceId)?.getActiveController()
      : undefined;
    const sourceDocument = sourceId
      ? documentControllers.current.get(sourceId)
      : undefined;
    const sourceTitle = sourceId
      ? titleControllers.current.get(sourceId)
      : undefined;
    const previousFeedback = navigationFeedback.current();
    const joinedFeedback =
      previousFeedback &&
      !previousFeedback.actionDone &&
      previousFeedback.navigationId === undefined &&
      (previousFeedback.targetFileId === undefined ||
        previousFeedback.targetFileId === target.fileId)
        ? previousFeedback
        : undefined;
    if (previousFeedback && !joinedFeedback)
      navigationFeedback.cancel(previousFeedback);
    const feedbackTicket =
      joinedFeedback ??
      (target.fileId !== session.getState().session.activeTabId
        ? navigationFeedback.begin({
            session,
            sourceFileId: session.getState().session.activeTabId,
            targetFileId: target.fileId,
            cold:
              (session.getState().files.has(target.fileId) ||
                session.getState().documents.has(target.fileId)) &&
              !frameControllers.current.has(target.fileId) &&
              !documentControllers.current.has(target.fileId),
          })
        : undefined);
    let feedbackScheduled = false;
    try {
      if (
        feedbackTicket?.cold &&
        !joinedFeedback &&
        !(await navigationPaintOpportunity(feedbackTicket.controller.signal))
      )
        return;
      pendingReturn.current = null;
      const requestId = ++navigationSequence.current;
      navigationAbort.current?.abort();
      const abort = new AbortController();
      navigationAbort.current = abort;
      if (feedbackTicket) {
        navigationFeedback.target(feedbackTicket, target.fileId);
        navigationFeedback.waitForNavigation(feedbackTicket, requestId);
        feedbackTicket.controller.signal.addEventListener(
          'abort',
          () => abort.abort(),
          { once: true },
        );
      }
      const flushed = await source?.flushEditing();
      const documentFlush = await sourceDocument?.flushEditing();
      if (
        documentFlush &&
        !['completed', 'noop'].includes(documentFlush.status)
      ) {
        notify(
          'message' in documentFlush
            ? (documentFlush.message ?? documentFlush.code)
            : documentFlush.status,
          'error',
        );
        return;
      }
      await sourceTitle?.flush();
      if (
        requestId !== navigationSequence.current ||
        abort.signal.aborted ||
        workspaceActionContext.current.session !== capturedSession ||
        session.getState().session.activeTabId !== sourceId
      )
        return;
      if (flushed?.status === 'rejected') {
        notify(flushed.message ?? 'Edit rejected', 'error');
        return;
      }
      const state = session.getState();
      const resolved = resolveWorkspaceTarget(
        target,
        state.files,
        state.documents,
      );
      if (resolved.status === 'unavailable') {
        notify(
          locale === 'zh'
            ? resolved.code === 'missing-file'
              ? '文件不存在。'
              : resolved.code === 'ambiguous-cell'
                ? '对象身份存在冲突，无法定位。'
                : '目标对象不存在或地址不受支持。'
            : resolved.code === 'missing-file'
              ? 'File does not exist.'
              : resolved.code === 'ambiguous-cell'
                ? 'The target identity is ambiguous.'
                : 'The target is missing or unsupported.',
          'error',
        );
        if (resolved.fallback) openFile(resolved.fallback.fileId);
        return;
      }
      if (
        frameReference &&
        JSON.stringify(
          state.documents.get(target.fileId)?.file.text.content,
        ) !== frameReference.revision
      ) {
        notify(
          locale === 'zh'
            ? '引用位置已变化，请重新选择。'
            : 'The reference changed. Please select it again.',
        );
        return;
      }
      pendingOrigin.current = origin
        ? { requestId, origin, targetFileId: resolved.target.fileId }
        : null;
      const opened = await openFile(
        resolved.target.fileId,
        origin?.fileId === resolved.target.fileId,
        true,
      );
      if (
        (opened.status !== 'completed' && opened.status !== 'noop') ||
        abort.signal.aborted ||
        requestId !== navigationSequence.current
      )
        return;
      if (fromWorkspaceSearch) revealProductPage('workspace');
      setNavigationRequest({
        requestId,
        target: resolved.target,
        origin,
        signal: abort.signal,
        frameReference,
        searchMatch,
      });
      feedbackScheduled = true;
      return true;
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'error');
      return undefined;
    } finally {
      if (feedbackTicket) {
        if (!feedbackScheduled) navigationFeedback.cancel(feedbackTicket);
        else if (!joinedFeedback)
          navigationFeedback.settle(feedbackTicket, { status: 'completed' });
      }
    }
  };
  const returnToNavigationOrigin = async () => {
    if (!session) return;
    let origin: NavigationOrigin | undefined;
    const remaining = [...navigationOriginsRef.current];
    while (remaining.length) {
      let candidate = remaining.pop()!;
      const state = session.getState();
      if (candidate.kind === 'canvas' && candidate.sourceFileId) {
        if (!state.files.has(candidate.sourceFileId)) continue;
        if (!state.files.has(candidate.fileId))
          candidate = {
            ...candidate,
            fileId: candidate.sourceFileId,
            occurrenceId: undefined,
            appearancePath: undefined,
          };
      }
      if (
        state.files.has(candidate.fileId) ||
        state.documents.has(candidate.fileId)
      ) {
        origin = candidate;
        break;
      }
    }
    setNavigationOrigins(remaining);
    if (!origin) return;
    await restoreNavigationOrigin(origin);
  };
  const restoreNavigationOrigin = async (origin: NavigationOrigin) => {
    navigationAbort.current?.abort();
    navigationSequence.current++;
    navigationAbort.current = new AbortController();
    const returnAbort = navigationAbort.current;
    navigationFeedback.current()?.controller.signal.addEventListener(
      'abort',
      () => {
        returnAbort.abort();
        if (pendingReturn.current === origin) pendingReturn.current = null;
        if (restoringEmbeddedOrigin.current === origin)
          restoringEmbeddedOrigin.current = null;
      },
      { once: true },
    );
    pendingOrigin.current = null;
    setNavigationRequest(null);
    pendingReturn.current = origin;
    const current = session.getState().session;
    if (
      origin.groupId &&
      current.groups?.some((group) => group.id === origin.groupId)
    )
      await persistNav({ activeGroupId: origin.groupId });
    if (pendingReturn.current !== origin) return;
    await openFile(origin.fileId, true, true);
    queueMicrotask(() => restoreOriginHandler.current());
  };
  const returnToFileOrigin = async (fileId: string) => {
    const origin = entryOrigins.current.get(fileId);
    if (!origin || session.getState().session.activeTabId !== fileId) return;
    const reference = origin.kind === 'canvas' ? origin.reference : undefined;
    const sourceFileId =
      origin.kind === 'canvas'
        ? (origin.sourceFileId ?? origin.fileId)
        : origin.fileId;
    const state = session.getState();
    if (!state.files.has(sourceFileId) && !state.documents.has(sourceFileId)) {
      entryOrigins.current.delete(fileId);
      setSourceRev((value) => value + 1);
      return;
    }
    if (
      reference &&
      !state.files.get(reference.fileId)?.file.cells[reference.cellId]
    )
      notify(
        locale === 'zh'
          ? '引用已被移除，已返回来源文件。'
          : 'The reference was removed. Returned to its source file.',
      );
    const available =
      state.files.has(origin.fileId) || state.documents.has(origin.fileId);
    await restoreNavigationOrigin(
      available
        ? origin
        : {
            ...origin,
            fileId: sourceFileId,
            ...(origin.kind === 'canvas'
              ? { occurrenceId: undefined, appearancePath: undefined }
              : {}),
          },
    );
  };
  const locateReference = async (location: ReferenceLocation) => {
    const state = session.getState();
    if (location.kind === 'canvas') {
      const cell = state.files.get(location.sourceFileId)?.file.cells[
        location.refId
      ];
      const target =
        cell &&
        (isFrameReferenceCell(cell)
          ? cell.data.targetFrameId
          : isDocumentCell(cell)
            ? cell.data.targetDocumentId
            : undefined);
      if (target !== location.targetFileId) {
        notify(
          locale === 'zh'
            ? '引用已被移除或更改。'
            : 'The reference was removed or changed.',
        );
        return;
      }
      await navigateTarget({
        kind: 'cell',
        fileId: location.sourceFileId,
        cellId: location.refId,
      });
    } else {
      await navigateTarget(
        { kind: 'file', fileId: location.sourceFileId },
        true,
        undefined,
        {
          targetFrameId: location.targetFileId,
          occurrence: location.occurrence,
          revision: location.revision,
        },
      );
    }
  };
  restoreOriginHandler.current = () => {
    const origin = pendingReturn.current;
    if (!origin || restoringEmbeddedOrigin.current === origin) return;
    const state = session.getState();
    const openCanonicalSource = () => {
      if (origin.kind !== 'canvas' || !origin.sourceFileId) return;
      if (!state.files.has(origin.sourceFileId)) {
        pendingReturn.current = null;
        void returnToNavigationOrigin();
        return;
      }
      pendingReturn.current = {
        ...origin,
        fileId: origin.sourceFileId,
        occurrenceId: undefined,
        appearancePath: undefined,
      };
      openFile(origin.sourceFileId, true, true);
      queueMicrotask(() => restoreOriginHandler.current());
    };
    if (
      origin.kind === 'canvas' &&
      origin.sourceFileId &&
      (!state.files.has(origin.sourceFileId) || !state.files.has(origin.fileId))
    ) {
      openCanonicalSource();
      return;
    }
    if (
      activeTabId !== origin.fileId ||
      state.session.activeTabId !== origin.fileId
    )
      return;
    const active = document.querySelector<HTMLElement>(
      `.workspace-pane.is-active`,
    );
    if (origin.kind === 'canvas') {
      const rootController = frameControllers.current.get(origin.fileId);
      if (!rootController) return;
      // Parent render refs can advance before React commits the pane/child
      // activation. Restore only against the canvas actually in that pane.
      const mounted = active?.querySelector<SVGElement>(
        'svg[aria-label="Frame canvas"][data-surface="root"]',
      );
      const instanceId = rootController.getActionContext().occurrenceId;
      if (
        !mounted ||
        (instanceId && mounted.dataset['instanceId'] !== instanceId)
      )
        return;
      const occurrence = origin.occurrenceId
        ? rootController.findOccurrence(origin.occurrenceId)
        : null;
      if (origin.occurrenceId && !occurrence && origin.sourceFileId) {
        openCanonicalSource();
        return;
      }
      const controller = occurrence ?? rootController;
      controller.clearRevealOverrides();
      try {
        const selection = {
          ids: origin.selection.ids.filter(
            (id) => !!controller.runtime.store.cells[id],
          ),
          focus: origin.selection.focus.filter(
            (id) => !!controller.runtime.store.cells[id],
          ),
        };
        controller.runtime.select({
          ...selection,
          focus: selection.focus.length
            ? selection.focus
            : [controller.runtime.store.rootId],
        });
      } catch {
        controller.runtime.select({
          focus: [controller.runtime.store.rootId],
          ids: [],
        });
      }
      controller.restoreCamera(origin.camera);
      if (origin.embeddedDocument) {
        const requestId = navigationSequence.current;
        restoringEmbeddedOrigin.current = origin;
        const complete = () => {
          if (restoringEmbeddedOrigin.current === origin)
            restoringEmbeddedOrigin.current = null;
          if (
            requestId === navigationSequence.current &&
            pendingReturn.current === origin
          )
            pendingReturn.current = null;
          navigationFeedback.refresh();
        };
        void controller
          .restoreDocumentEditingView(
            origin.embeddedDocument,
            navigationAbort.current?.signal,
          )
          .then(complete, complete);
        return;
      }
    } else {
      const controller = documentControllers.current.get(origin.fileId);
      if (!controller) return;
      if (
        JSON.stringify(controller.getDocument().content) === origin.revision &&
        origin.selection
      )
        controller.restoreSelection(origin.selection);
      const content = active?.querySelector<HTMLElement>(
        '.document-page__content',
      );
      if (content) {
        content.scrollTop = origin.scroll.top;
        content.scrollLeft = origin.scroll.left;
      }
    }
    pendingReturn.current = null;
    navigationFeedback.refresh();
  };
  const openPreview = (fileId: string, anchor: string | null = null) => {
    const target = anchor?.startsWith('cell:')
      ? { kind: 'cell' as const, fileId, cellId: anchor.slice(5) }
      : anchor
        ? { kind: 'heading' as const, fileId, slug: anchor }
        : { kind: 'file' as const, fileId };
    void navigateTarget(target);
  };
  const openPreviewLink = (href: string, sourceId: string) => {
    const target = parseWorkspaceLink(href, sourceId);
    if (target) {
      void navigateTarget(target);
      return;
    }
    const sourcePath = pathByFileId.get(sourceId);
    if (sourcePath) {
      const rel = resolveRelativeWorkspaceLink(href, sourcePath);
      if (rel) {
        const current = session?.getState();
        const targetId = current?.fileIdByPath.get(rel.path);
        if (targetId) {
          void navigateTarget(
            rel.slug
              ? { kind: 'heading', fileId: targetId, slug: rel.slug }
              : { kind: 'file', fileId: targetId },
          );
          return;
        }
        if (current?.entries.some((entry) => entry.path === rel.path)) {
          void openOrdinaryResource(rel.path);
          return;
        }
      }
    }
    const external = parseExternalLink(href);
    if (external) {
      window.open(external, '_blank', 'noopener,noreferrer');
      return;
    }
    notify(
      locale === 'zh' ? '链接地址不受支持。' : 'Unsupported link.',
      'error',
    );
  };

  const previewOptions = (fileId: string): PreviewOptions => ({
    onCommentSelection: (targetId, anchor) => {
      void requestCommentTarget(targetId, anchor);
    },
    snapshot,
    locale,
    linkActivation: presenting ? 'click' : linkActivation,
    insertImage: async (file) => (await storeAttachment(session, file)).src,
    resolveAsset: (source) => assetResolverRef.current(source),
    retry: () => session.syncFromHost(),
    open: openPreview,
    openLink: openPreviewLink,
    scroll: referenceScrollRef.current,
    path: [fileId],
    instance: fileId,
    active: activeTabId === fileId,
    history: historyAdapter,
    restore: embeddedRestoreRef.current,
    editRequest: embeddedEditRequest,
    edit: (id, change, origin) => {
      const file = session.getState().documents.get(id)?.file;
      if (!file) return;
      return applyWorkspaceAction({
        type: 'file',
        file: {
          ...file,
          text: change.value,
          ...(change.comments ? { comments: [...change.comments] } : {}),
        },
        label: 'document-edit',
        history: {
          group: change.historyGroup,
          selectionBefore: change.selectionBefore,
          selectionAfter: change.selectionAfter,
          name: change.source,
          origin,
        },
      });
    },
    rename: (id, title) => {
      void applyWorkspaceAction({ type: 'rename-document', fileId: id, title });
    },
  });
  const canvases = [...files.values()].map((entry) => ({
    frameId: entry.file.frame.id,
    path: entry.path,
    name: workspaceFileDisplayName(
      entry.file.frame.name || entry.path.split('/').pop()!,
    ),
    dirty: entry.dirty,
    conflicted: entry.conflicted,
    diagram: diagramKindOf(entry.file),
  }));
  const docs = [...documents.values()].map((entry) => ({
    fileId: entry.file.id,
    path: entry.path,
    name: workspaceFileDisplayName(
      entry.file.title || entry.path.split('/').pop()!,
    ),
    format: entry.file.format,
    dirty: entry.dirty,
    conflicted: entry.conflicted,
  }));
  const entryForTab = (fileId: CellId) =>
    files.get(fileId) ?? documents.get(fileId);
  const activeTab = tabs.find((tab) => tab.fileId === activeTabId);
  const activeEntry = activeTab ? entryForTab(activeTab.fileId) : undefined;
  const openFailedFile = async (path: string) => {
    try {
      await flushQuickEditing();
    } catch (cause) {
      notify(String(cause), 'error');
      return;
    }
    const active = activeWorkspace.current;
    if (!active || switchingRef.current) return;
    const editing = await workspaceEditing.current()();
    if (editing.status !== 'completed' && editing.status !== 'noop') {
      if ('code' in editing) notify(editing.message ?? editing.code, 'error');
      return;
    }
    const result = await showFailedFile(path, active.session);
    if (result.status === 'completed' || result.status === 'noop') {
      if (productPage !== 'workspace') revealProductPage('workspace');
    } else if (result.status === 'failed' || result.status === 'rejected') {
      notify(result.message ?? result.code, 'error');
    }
  };

  const defaultName = isDefaultWorkspace
    ? locale === 'zh'
      ? '我的工作区'
      : 'My workspace'
    : handleName;
  const savedWorkspaceName = (snapshot.savedConfig ?? snapshot.config).value[
    'name'
  ];
  const workspaceName = isDefaultWorkspace
    ? locale === 'zh'
      ? '系统介绍'
      : 'System introduction'
    : typeof savedWorkspaceName === 'string' && savedWorkspaceName.trim()
      ? savedWorkspaceName.trim()
      : defaultName;
  const paneReady = () => {
    if (pendingReturn.current || restoringEmbeddedOrigin.current) return false;
    const root = workspaceContent.current;
    const pane = root?.querySelector<HTMLElement>('.workspace-pane.is-active');
    if (pane?.querySelector('[data-testid="workspace-file-error"]'))
      return true;
    if (!activeTabId) return !!root?.querySelector('.workspace-empty');
    if (!pane) return false;
    if (
      !frameControllers.current.has(activeTabId) &&
      !documentControllers.current.has(activeTabId)
    )
      return false;
    if (documents.has(activeTabId) && !pane.querySelector('.ProseMirror'))
      return false;
    const rect = pane.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  workspaceSurfaceState.current = {
    allowWorkspaceSwitching: allowWorkspaceSwitching && !presentationReadonly,
    capabilities: host.capabilities,
    isDefaultWorkspace,
    workspaceHistory: host.listWorkspaceHistory
      ? new Set(history.map((entry) => entry.id))
      : undefined,
    currentHistoryId,
    hasOrigin: navigationOrigins.length > 0,
    returnSources: new Map(
      [...entryOrigins.current].map(([id, origin]) => [
        id,
        snapshot?.files.has(origin.fileId) ||
        snapshot?.documents.has(origin.fileId)
          ? origin.fileId
          : origin.kind === 'canvas'
            ? (origin.sourceFileId ?? origin.fileId)
            : origin.fileId,
      ]),
    ),
  };
  const openAgent = (
    focus?: 'workspace' | { fileId: string; page?: boolean },
    selection?: { text?: string; cellIds?: string[] },
  ) => {
    const state = session.getState();
    if (readonly || state.readonly) return;
    const inFile =
      !state.session.activeView || state.session.activeView === 'file';
    const origin =
      focus === 'workspace' || (!focus && !inFile) || (focus && !focus.page)
        ? undefined
        : captureNavigationOrigin(undefined, focus?.fileId);
    const id =
      focus === 'workspace'
        ? undefined
        : origin?.kind === 'canvas'
          ? (origin.sourceFileId ?? origin.fileId)
          : (focus?.fileId ??
            origin?.fileId ??
            (inFile ? state.session.activeTabId : null));
    const doc = id ? documentControllers.current.get(id) : undefined;
    const text =
      selection?.text ??
      (origin?.kind === 'document' ? doc?.getSelectedText?.() : undefined);
    const cellIds =
      selection?.cellIds ??
      (origin?.kind === 'canvas' ? origin.selection.ids : undefined);
    void handoffAgent(
      id
        ? {
            kind: 'file',
            fileId: id,
            text: text || undefined,
            cellIds: cellIds?.length ? [...cellIds] : undefined,
            documentContent:
              text && doc ? doc.getDocument().content : undefined,
          }
        : undefined,
    );
  };
  const openAgentForPath = (kind: 'folder' | 'resource', path: unknown) => {
    if (typeof path !== 'string') return;
    const state = session.getState();
    if (readonly || state.readonly) return;
    const entry = state.entries.find((entry) => entry.path === path);
    if (!entry || !isWorkspaceContentPath(path, state.entries)) return;
    const folderId =
      entry.folderId &&
      findFoldersById(state.entries, entry.folderId).length === 1
        ? entry.folderId
        : undefined;
    const target: AgentTarget =
      kind === 'folder' ? { kind, path, folderId } : { kind, path };
    void handoffAgent(target);
  };
  const navigateToComment = async (
    fileId: string,
    request: { anchor: CommentAnchor } | { threadId: string },
  ) => {
    const target = session;
    if (!target) return;
    const openingThread = 'threadId' in request;
    if (!openingThread && (readonly || target.getState().contentLocked)) return;
    try {
      if (!target.getState().contentLocked) {
        const editing = await workspaceEditing.current()();
        if (editing.status !== 'completed' && editing.status !== 'noop')
          throw new Error('SAVE_FAILED');
        if (!openingThread && !(await target.flush()))
          throw new Error('SAVE_FAILED');
      }
      const opened = await openFile(fileId, false, false, target);
      if (opened.status !== 'completed' && opened.status !== 'noop')
        throw new Error('TARGET_UNAVAILABLE');
      setCommentRequests((current) => {
        const next = new Map(current);
        next.set(fileId, {
          ...structuredClone(request),
          session: target,
          id: crypto.randomUUID(),
        });
        return next;
      });
    } catch (cause) {
      notify(knownAgentError(locale, String(cause)), 'error');
    }
  };
  const requestCommentTarget = (fileId: string, anchor: CommentAnchor) =>
    navigateToComment(fileId, { anchor });
  const validateCommentTarget = (
    file: WorkspaceFile,
    anchor: CommentAnchor,
  ) => {
    if (anchor.kind === 'cells') {
      if (
        file.format !== 'verd-frame' ||
        anchor.cellIds.some(
          (id) => !Object.hasOwn(file.cells, id) && file.frame.id !== id,
        )
      )
        throw new Error('TARGET_CHANGED');
    } else if (
      anchor.kind === 'text' &&
      (file.format !== 'verd-document' ||
        !resolveTextCommentAnchor(file.text.content, anchor))
    )
      throw new Error('TARGET_CHANGED');
  };
  const updateComments = async (
    fileId: string,
    update: (file: FrameFileV2 | DocumentFileV1) => CommentThread[],
  ) => {
    if (!session || presentationReadonly || session.getState().contentLocked)
      throw new Error('WORKSPACE_READ_ONLY');
    const flushed = await workspaceEditing.current({
      fileId,
      includeTitle: true,
    })();
    if (flushed.status !== 'completed' && flushed.status !== 'noop')
      throw new Error('SAVE_FAILED');
    if (!(await session.flush())) throw new Error('SAVE_FAILED');
    if (session.getState().contentLocked)
      throw new Error('WORKSPACE_READ_ONLY');
    const entry =
      session.getState().documents.get(fileId) ??
      session.getState().files.get(fileId);
    if (!entry || entry.file.format === 'verd-markdown')
      throw new Error('TARGET_UNAVAILABLE');
    const result = await session.apply({
      type: 'file',
      file: { ...entry.file, comments: update(entry.file) },
      expectedVersion: entry.version,
      label: 'comment-edit',
    });
    if (!result.ok)
      throw new Error(
        result.diagnostics.map(({ message }) => message).join('; '),
      );
  };
  const commentsFor = (fileId: string): CommentSurfaceProps | undefined => {
    const file =
      session!.getState().documents.get(fileId)?.file ??
      session!.getState().files.get(fileId)?.file;
    if (file?.format === 'verd-markdown') return undefined;
    const updateThread = (
      threadId: string,
      update: (thread: CommentThread, current: WorkspaceFile) => CommentThread,
    ) =>
      updateComments(fileId, (current) => {
        if (!current.comments?.some(({ id }) => id === threadId))
          throw new Error('TARGET_UNAVAILABLE');
        return current.comments.map((thread) =>
          thread.id === threadId ? update(thread, current) : thread,
        );
      });
    return {
      threads: file?.comments ?? [],
      readonly: session!.getState().contentLocked,
      request:
        commentRequests.get(fileId)?.session === session
          ? commentRequests.get(fileId)
          : undefined,
      onRequestHandled: (id) =>
        setCommentRequests((current) => {
          if (current.get(fileId)?.id !== id) return current;
          const next = new Map(current);
          next.delete(fileId);
          return next;
        }),
      location: (thread) => {
        const { anchor } = thread;
        if (anchor.kind === 'file') return 'attached';
        if (anchor.kind === 'text') {
          if (
            file?.format === 'verd-document' &&
            resolveTextCommentAnchor(file.text.content, anchor)
          )
            return 'attached';
          return anchor.state === 'stale' ? 'stale' : 'detached';
        }
        if (file?.format !== 'verd-frame') return 'detached';
        const visible = anchor.cellIds.filter(
          (id) =>
            id === file.frame.id ||
            (Object.hasOwn(file.cells, id) && !file.cells[id].hidden),
        ).length;
        return !visible
          ? 'detached'
          : visible < anchor.cellIds.length
            ? 'partial'
            : 'attached';
      },
      summarize: (anchor) => {
        if (anchor.kind !== 'cells' || file?.format !== 'verd-frame') return '';
        return anchor.cellIds
          .map((id) => {
            const cell = id === file.frame.id ? file.frame : file.cells[id];
            if (isNodeCell(cell)) {
              const text = cell.content?.text;
              return isBoardTextDocument(text)
                ? deriveBoardTextPlainText(text.content).slice(0, 80) ||
                    cell.name ||
                    id
                : cell.content?.label || cell.name || id;
            }
            return (
              (isEdgeCell(cell) &&
                cell.labels?.map(({ text }) => text).join(' ')) ||
              id
            );
          })
          .join(locale === 'zh' ? '、' : ', ');
      },
      onCreate: async (anchor, body) => {
        const id = crypto.randomUUID();
        await updateComments(fileId, (current) => {
          if (!body.trim()) throw new Error('EMPTY_COMMENT');
          validateCommentTarget(current, anchor);
          return [
            ...(current.comments ?? []),
            {
              id,
              anchor: structuredClone(anchor),
              status: 'open',
              messages: [
                {
                  id: crypto.randomUUID(),
                  role: 'user',
                  body: body.trim(),
                  createdAt: new Date().toISOString(),
                },
              ],
            },
          ];
        });
        return id;
      },
      onReply: (threadId, body) =>
        updateThread(threadId, (thread) => {
          if (!body.trim()) throw new Error('EMPTY_COMMENT');
          return {
            ...thread,
            messages: [
              ...thread.messages,
              {
                id: crypto.randomUUID(),
                role: 'user',
                body: body.trim(),
                createdAt: new Date().toISOString(),
              },
            ],
          };
        }),
      onDelete: (threadId) =>
        updateComments(fileId, (current) => {
          if (!current.comments?.some(({ id }) => id === threadId))
            throw new Error('TARGET_UNAVAILABLE');
          return current.comments.filter(({ id }) => id !== threadId);
        }),
      onStatus: (threadId, status) =>
        updateThread(threadId, (thread) => ({ ...thread, status })),
      onKind: (threadId, kind) =>
        updateThread(threadId, (thread) => ({ ...thread, kind })),
      onAnchor: (threadId, anchor) =>
        updateThread(threadId, (thread, current) => {
          validateCommentTarget(current, anchor);
          return withCommentAnchor(thread, anchor);
        }),
      onAgent: (commentIds) => void startComments(fileId, commentIds),
    };
  };
  const startComments = async (fileId: string, commentIds: string[]) => {
    const active = activeWorkspace.current;
    if (!active || commentTask) return;
    const task =
      locale === 'zh'
        ? '根据选定评论调整当前文件，逐条用 comment.reply 说明处理结果或未处理原因，保留评论的类型和状态。先获取工作区编辑锁，重新读取后生成计划，验证和预览后应用，最后释放锁。'
        : 'Revise the current file from the selected comments. Reply to each with comment.reply explaining the outcome or why it was not handled. Preserve each thread’s type and status. Acquire the workspace edit lock, re-read, plan, validate and preview, apply, then release the lock.';
    try {
      if (!localAgent) {
        await handoffAgent({ kind: 'file', fileId, commentIds }, task);
        return;
      }
      const { request } = await prepareAgentTask(task, {
        kind: 'file',
        fileId,
        commentIds,
      });
      const id = crypto.randomUUID();
      const started = localAgent
        .request(active.handle, { type: 'start', requestId: id, task: request })
        .then((result) => {
          if (!('state' in result)) throw new Error('INVALID_RESULT');
          return result;
        });
      void started.catch(() => {});
      setCommentTask({
        id,
        fileId,
        session: active.session,
        handle: active.handle,
        client: localAgent,
        started,
      });
    } catch (cause) {
      notify(knownAgentError(locale, String(cause)), 'error');
    }
  };
  const prepareAgentTask = async (
    task: string,
    target?: AgentTarget,
  ): Promise<PreparedAgentTask> => {
    if (readonly || session.getState().readonly)
      throw new Error('WORKSPACE_READ_ONLY');
    const editing = await workspaceEditing.current()();
    if (editing.status !== 'completed' && editing.status !== 'noop')
      throw new Error('SAVE_FAILED');
    if (activeWorkspace.current?.session !== session || switchingRef.current)
      throw new Error('WORKSPACE_CHANGED');
    if (!(await session.flush())) throw new Error('SAVE_FAILED');
    if (target) await session.syncFromHost();
    if (activeWorkspace.current?.session !== session || switchingRef.current)
      throw new Error('WORKSPACE_CHANGED');
    if (!target) return { request: { task } };
    const state = session.getState();
    if (target.kind !== 'file') {
      const matches =
        target.kind === 'folder' && target.folderId
          ? findFoldersById(state.entries, target.folderId)
          : state.entries.filter(
              (entry) =>
                entry.path === target.path &&
                (target.kind === 'folder'
                  ? entry.kind === 'directory'
                  : entry.kind === 'file' && !entry.canvas && !entry.document),
            );
      const entry = matches[0];
      if (
        matches.length !== 1 ||
        !entry ||
        !isWorkspaceContentPath(entry.path, state.entries)
      )
        throw new Error('TARGET_UNAVAILABLE');
      return {
        request: {
          task,
          target:
            target.kind === 'folder'
              ? { kind: 'folder', path: entry.path, folderId: target.folderId }
              : { kind: 'resource', path: entry.path },
        },
        focusPath: entry.path,
      };
    }
    return prepareFileAgentTask(state, task, target);
  };
  const handoffAgent = async (target?: AgentTarget, task?: string) => {
    const active = activeWorkspace.current;
    if (!active || handoffPending.current) return;
    handoffPending.current = true;
    setAgentHandoff(undefined);
    try {
      const { request, focusPath } = await prepareAgentTask(
        task ??
          (locale === 'zh'
            ? '基于以下 VerdBoard 上下文处理我接下来描述的任务。'
            : 'Use the following VerdBoard context for the task I describe next.'),
        target,
      );
      if (!localAgent) {
        const prompt =
          formatLocalAgentPrompt(request, focusPath) +
          '\n\nVerdBoard workspace: ' +
          workspaceName;
        try {
          if (!navigator.clipboard) throw new Error('Clipboard unavailable');
          await navigator.clipboard.writeText(prompt);
          notify(
            locale === 'zh' ? '已复制 Agent 上下文' : 'Agent context copied',
          );
        } catch {
          if (activeWorkspace.current === active)
            setAgentHandoff({ session: active.session, handoff: { prompt } });
        }
        return;
      }
      const result = await localAgent.request(active.handle, {
        type: 'handoff',
        task: request,
      });
      if (activeWorkspace.current !== active || switchingRef.current) return;
      if (!('prompt' in result)) throw new Error('WORKSPACE_CHANGED');
      if (result.mode === 'started') {
        notify(
          locale === 'zh'
            ? '已在 T3 Code 创建线程'
            : 'Thread started in T3 Code',
        );
        return;
      }
      if (result.url && localAgent.openHandoff) {
        try {
          await localAgent.openHandoff(result.url);
          return;
        } catch {
          // Keep the generated context available when the protocol handler fails.
        }
      }
      setAgentHandoff({ session: active.session, handoff: result });
      if (result.url && !localAgent.openHandoff) {
        try {
          window.open(result.url, '_self');
        } catch {
          // The browser may require the user to click the fallback link.
        }
      }
    } catch (cause) {
      if (activeWorkspace.current === active)
        notify(knownAgentError(locale, String(cause)), 'error');
    } finally {
      handoffPending.current = false;
    }
  };
  const optimizationAvailable =
    !!localAgent &&
    !readonly &&
    !snapshot.contentLocked &&
    !snapshot.mutationsPaused;
  const optimize = (fileId: string, scope: LocalOptimizationScope) => {
    const active = activeWorkspace.current;
    if (
      !localAgent ||
      !active ||
      readonly ||
      switchingRef.current ||
      optimization?.session === session
    )
      return;
    const state = session.getState();
    const entry = state.documents.get(fileId) ?? state.files.get(fileId);
    if (
      !entry ||
      state.readonly ||
      state.contentLocked ||
      state.mutationsPaused
    )
      return;
    const selectedDocument =
      scope.kind === 'document'
        ? documentControllers.current.get(fileId)?.getDocument().content
        : undefined;
    if (scope.kind === 'document' && !selectedDocument) return;
    setOptimization(
      startFileOptimization(
        {
          fileId,
          label: entry.path,
          session,
          handle: active.handle,
          client: localAgent,
        },
        scope,
        locale,
        prepareAgentTask,
        selectedDocument,
      ),
    );
  };
  const applyOptimization = async (
    target: LocalOptimizationTarget,
    file: WorkspaceFile,
    retry: boolean,
  ) => {
    if (activeWorkspace.current?.session !== session || switchingRef.current)
      throw new Error('WORKSPACE_CHANGED');
    await applyFileOptimization(
      session,
      target,
      file,
      retry,
      locale,
      prepareAgentTask,
    );
  };
  const requestWorkspaceSearch = (detail: WorkspaceSearchRequest) => {
    workspaceContent.current
      ?.closest('.workspace-shell')
      ?.dispatchEvent(new CustomEvent('workspace-search', { detail }));
  };
  workspaceDialogs.current = {
    agent: () => openAgent(),
    'agent.workspace': () => openAgent('workspace'),
    'file.agent': (args) => {
      const fileId = workspaceActionArgument(args, 'fileId');
      if (typeof fileId === 'string') openAgent({ fileId });
    },
    'directory.agent': (args) =>
      openAgentForPath('folder', workspaceActionArgument(args, 'path')),
    'resource.agent': (args) =>
      openAgentForPath('resource', workspaceActionArgument(args, 'path')),
    'versions-purge': (args) => {
      const entryIds = workspaceActionArgument(args, 'entryIds');
      setVersionPurgeIds(
        Array.isArray(entryIds)
          ? entryIds.filter((id): id is string => typeof id === 'string')
          : [],
      );
      openSettings('workspace.versions');
    },
    'quick-open': () =>
      requestWorkspaceSearch({ scope: 'names', activation: 'keyboard' }),
    search: (args) =>
      requestWorkspaceSearch({
        scope: 'all',
        activation:
          workspaceActionArgument(args, 'activation') === 'pointer'
            ? 'pointer'
            : 'keyboard',
      }),
    'command-palette': () =>
      workspaceScope.current?.openPalette({
        returnFocus: () => settingsButtonRef.current,
      }),
    'open-folder': () =>
      openWorkspaceRequest({ pick: true }).finally(() =>
        setMenuFocusRequest((current) => current + 1),
      ),
    'open-history': (args) =>
      openWorkspaceRequest({
        historyId: String(workspaceActionArgument(args, 'historyId')),
      }).finally(() => setMenuFocusRequest((current) => current + 1)),
    'open-patterns': () => openWorkspaceRequest({ patterns: true }),
    'open-builtin': () =>
      openWorkspaceRequest({ default: true }).finally(() =>
        setMenuFocusRequest((current) => current + 1),
      ),
    'file.open': (args) =>
      showWorkspaceFile(String(workspaceActionArgument(args, 'fileId'))),
    'file.return': (args) =>
      returnToFileOrigin(String(workspaceActionArgument(args, 'fileId'))),
    'reference.locate': (args) =>
      locateReference(
        workspaceActionArgument(args, 'location') as ReferenceLocation,
      ),
    'file.reveal': (args) =>
      revealFileInTree(String(workspaceActionArgument(args, 'fileId'))),
    'file.copy-link': async (args) => {
      const fileId = String(workspaceActionArgument(args, 'fileId'));
      try {
        await navigator.clipboard.writeText(
          createWorkspaceLink({ kind: 'file', fileId }),
        );
        notify(locale === 'zh' ? '已复制链接' : 'Link copied');
        return { status: 'completed' as const };
      } catch {
        return {
          status: 'failed' as const,
          code: 'clipboard-unavailable',
          message:
            locale === 'zh'
              ? '无法复制链接，请检查剪贴板权限。'
              : 'Could not copy link. Check clipboard permissions.',
        };
      }
    },
    'file.export': (args) =>
      exportFrame(
        String(workspaceActionArgument(args, 'fileId')),
        workspaceActionArgument(args, 'format') === 'markdown'
          ? 'markdown'
          : 'json',
      ),
    'directory.copy-link': async (args) => {
      try {
        const folderId = await session.ensureFolderId(
          String(workspaceActionArgument(args, 'path')),
        );
        if (workspaceActionContext.current.session !== session)
          return { status: 'cancelled' as const, code: 'stale-context' };
        await navigator.clipboard.writeText(
          createWorkspaceLink({ kind: 'folder', folderId }),
        );
        notify(locale === 'zh' ? '已复制链接' : 'Link copied');
        return { status: 'completed' as const };
      } catch (error) {
        return {
          status: 'failed' as const,
          code: 'folder-link-unavailable',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    },
    'directory.toggle': (args) => {
      const path = String(workspaceActionArgument(args, 'path'));
      const dirs = session.getState().session.expandedDirs;
      return persistNav({
        expandedDirs: dirs.includes(path)
          ? dirs.filter((dir) => dir !== path)
          : [...dirs, path],
      });
    },
    'tab.activate': (args) => {
      setFailedPath(null);
      setLibraryOpen(false);
      setPickerFileId(null);
      return persistNav({
        activeTabId: String(workspaceActionArgument(args, 'fileId')),
      });
    },
    'tab.close': (args) =>
      closeTabs(
        String(workspaceActionArgument(args, 'fileId')),
        workspaceActionArgument(args, 'scope') as TabCloseScope,
      ),
    'tab.reorder': (args) =>
      reorderTab(
        String(workspaceActionArgument(args, 'fileId')),
        String(workspaceActionArgument(args, 'targetFileId')),
        workspaceActionArgument(args, 'position') as 'before' | 'after',
      ),
    'group.switch': (args) => {
      setFailedPath(null);
      setLibraryOpen(false);
      setPickerFileId(null);
      return persistNav({
        activeGroupId: String(workspaceActionArgument(args, 'groupId')),
      });
    },
    'group.create': (args) => {
      const group = {
        id: uuid(),
        name: String(workspaceActionArgument(args, 'name')),
        tabs: [],
        activeTabId: null,
      };
      setFailedPath(null);
      setLibraryOpen(false);
      setPickerFileId(null);
      return persistNav({
        groups: [...workspaceTabGroups(session.getState().session), group],
        activeGroupId: group.id,
      });
    },
    'group.rename': (args) =>
      persistNav({
        groups: workspaceTabGroups(session.getState().session).map((group) =>
          group.id === workspaceActionArgument(args, 'groupId')
            ? { ...group, name: String(workspaceActionArgument(args, 'name')) }
            : group,
        ),
      }),
    'group.delete': (args) => {
      const next = deleteWorkspaceTabGroup(
        session.getState().session,
        String(workspaceActionArgument(args, 'groupId')),
      );
      setFailedPath(null);
      setLibraryOpen(false);
      setPickerFileId(null);
      return persistNav({
        groups: next.groups,
        activeGroupId: next.activeGroupId,
      });
    },
    'conflict.compare': (args) =>
      setContentToolsRequest({
        fileId: String(workspaceActionArgument(args, 'fileId')),
        nonce: Date.now(),
        tab: 'conflict',
      }),
    'create-canvas': (args) =>
      createCanvas(
        args && typeof args === 'object' && 'dirPath' in args
          ? String(args.dirPath)
          : '',
      ),
    'directory.create-canvas': (args) =>
      createCanvas(String(workspaceActionArgument(args, 'dirPath') ?? '')),
    'directory.create-document': (args) =>
      createDocument(String(workspaceActionArgument(args, 'dirPath') ?? '')),
    'create-document': (args) =>
      createDocument(
        args && typeof args === 'object' && 'dirPath' in args
          ? String(args.dirPath)
          : '',
      ),
    'directory.create-markdown': (args) =>
      createMarkdown(String(workspaceActionArgument(args, 'dirPath') ?? '')),
    'create-markdown': (args) =>
      createMarkdown(
        args && typeof args === 'object' && 'dirPath' in args
          ? String(args.dirPath)
          : '',
      ),
    import: () => importInput.current?.click(),
    library: () => {
      persistNav({ activeView: 'library' });
      setLibraryOpen(true);
    },
    settings: (args) => {
      const opener = workspaceActionArgument(args, 'returnFocus');
      openSettings(
        'workspace.project',
        opener instanceof HTMLElement ? opener : undefined,
      );
    },
    my: (args) => {
      const opener = workspaceActionArgument(args, 'returnFocus');
      openMy(opener instanceof HTMLElement ? opener : undefined);
    },
    return: returnToNavigationOrigin,
  };
  const presentDocument = async (fileId: string): Promise<ActionResult> => {
    const owner = session;
    const controller = documentControllers.current.get(fileId);
    const root = presentationRoot.current;
    if (
      !owner ||
      !controller ||
      owner.getState().session.activeTabId !== fileId
    )
      return { status: 'cancelled', code: 'stale-context' };
    const request = ++presentationRequest.current;
    presentationPending.current = true;
    const focus = document.activeElement as HTMLElement | null;
    return enterDocumentPresentation({
      requestFullscreen: () => {
        if (root) requestPresentationFullscreen(root);
      },
      flushEditing: () => controller.flushEditing(),
      isCurrent: () =>
        request === presentationRequest.current &&
        activeWorkspace.current?.session === owner &&
        owner.getState().session.activeTabId === fileId &&
        documentControllers.current.get(fileId) === controller,
      cancel: () => {
        if (request === presentationRequest.current) {
          presentationPending.current = false;
          exitPresentationFullscreen(root);
        }
      },
      enter: () => {
        presentationPending.current = false;
        presentationFocus.current = focus;
        setPresenting(true);
      },
      onError: (message) => notify(message, 'error'),
    });
  };
  const fileNavigation = (fileId: string) => {
    const entry = entryForTab(fileId);
    if (!entry) return null;
    const label = (id: string) => {
      const item = entryForTab(id);
      return item && isTextDocumentFile(item.file)
        ? workspaceFileDisplayName(
            item.file.title || item.path.split('/').pop()!,
          )
        : workspaceFileDisplayName(
            (item?.file.format === 'verd-frame'
              ? item.file.frame.name
              : undefined) ||
              item?.path.split('/').pop() ||
              id,
          );
    };
    const action = (id: string, args: unknown) =>
      bindWorkspaceAction(workspaceActions, `workspace.${id}`, args)!;
    const origin = entryOrigins.current.get(fileId);
    const sourceId =
      origin &&
      (entryForTab(origin.fileId)
        ? origin.fileId
        : origin.kind === 'canvas'
          ? (origin.sourceFileId ?? origin.fileId)
          : origin.fileId);
    const grouped = new Map<string, WorkspaceReferenceLocationGroup>();
    for (const location of referenceLocations.get(fileId) ?? []) {
      const source = entryForTab(location.sourceFileId);
      if (!source) continue;
      let group = grouped.get(location.sourceFileId);
      if (!group) {
        group = {
          fileId: location.sourceFileId,
          title: label(location.sourceFileId),
          kind: isTextDocumentFile(source.file) ? 'document' : 'canvas',
          items: [],
        };
        grouped.set(location.sourceFileId, group);
      }
      const ordinal =
        locale === 'zh'
          ? `第 ${location.ordinal} 处`
          : `Occurrence ${location.ordinal}`;
      group.items.push({
        id: referenceLocationKey(location),
        label: location.name ? `${location.name} · ${ordinal}` : ordinal,
        action: action('reference.locate', {
          fileId: location.sourceFileId,
          fromFileId: fileId,
          location,
        }),
      });
    }
    return (
      <div
        className={`workspace-knowledge-navigation${isTextDocumentFile(entry.file) ? ' is-document' : ''}`}
      >
        <WorkspaceFileNavigation
          status={
            isTextDocumentFile(entry.file) ? (
              <DocumentSaveStatus state={saveStateFor(entry)} locale={locale} />
            ) : (
              <FrameSaveStatus
                status={persistenceForPage(fileId).status}
                lastSavedAt={persistenceForPage(fileId).lastSavedAt}
                onRetrySave={
                  workspaceActionState('workspace.save-retry').enabled
                    ? () => {
                        void workspaceActions.executeAction(
                          'workspace.save-retry',
                        );
                      }
                    : undefined
                }
              />
            )
          }
          actions={
            <>
              <ContentTools
                onVersionSettings={() => openSettings('workspace.versions')}
                locale={locale}
                session={session}
                fileId={fileId}
                request={
                  contentToolsRequest?.fileId === fileId
                    ? contentToolsRequest
                    : undefined
                }
                onKeepBoth={async () => {
                  const result = await workspaceActions.executeAction(
                    'workspace.resolve-conflict',
                    { fileId, action: 'save-copy' },
                  );
                  if (result.status !== 'completed' && result.status !== 'noop')
                    throw new Error(
                      'message' in result
                        ? result.message
                        : 'code' in result
                          ? result.code
                          : 'Conflict resolution failed',
                    );
                }}
                readonly={
                  readonly || switchingWorkspace || snapshot.mutationsPaused
                }
              />
              <KnowledgePanel
                fileId={fileId}
                targets={knowledge.targets}
                relations={knowledge.relations}
                preview={previewOptions(fileId)}
                active={fileId === activeTabId && !libraryOpen && !settingsView}
                request={
                  knowledgePreview?.fileId === fileId
                    ? knowledgePreview
                    : undefined
                }
                open={(target) => {
                  void navigateTarget(target);
                }}
                locate={(relation) => {
                  const location = relation.location;
                  if (location)
                    void action('reference.locate', {
                      fileId: location.sourceFileId,
                      fromFileId: fileId,
                      location,
                    }).execute();
                  else
                    void navigateTarget(
                      relation.source,
                      true,
                      undefined,
                      undefined,
                      relation.source.kind !== 'cell' && relation.sourceText
                        ? {
                            revision: JSON.stringify(
                              snapshot.documents.get(relation.sourceFileId)
                                ?.file.text.content,
                            ),
                            term: relation.sourceText,
                            text: relation.sourceText,
                            from: relation.sourceFrom,
                          }
                        : undefined,
                    );
                }}
              />
            </>
          }
          title={label(fileId)}
          titleEditor={
            <InlineFileTitle
              ref={(controller) => {
                if (controller)
                  titleControllers.current.set(fileId, controller);
                else titleControllers.current.delete(fileId);
              }}
              title={label(fileId)}
              extension={
                splitWorkspaceFileName(entry.path.split('/').pop()!).extension
              }
              locale={locale}
              disabled={switchingWorkspace || snapshot.mutationsPaused}
              onRename={
                readonly || presenting
                  ? undefined
                  : async (title) => {
                      const editing = await workspaceEditing.current({
                        fileId,
                        includeTitle: false,
                      })();
                      if (
                        editing.status !== 'completed' &&
                        editing.status !== 'noop'
                      )
                        throw new Error(
                          'message' in editing && editing.message
                            ? editing.message
                            : locale === 'zh'
                              ? '当前编辑未能保存'
                              : 'Unable to save the current edit',
                        );
                      const saveError =
                        locale === 'zh'
                          ? '文件未能保存'
                          : 'Unable to save the file';
                      if (
                        workspaceActionContext.current.session !== session ||
                        !(await session.flush())
                      )
                        throw new Error(saveError);
                      const current = session.getState();
                      const live =
                        current.files.get(fileId) ??
                        current.documents.get(fileId);
                      const changed =
                        locale === 'zh'
                          ? '文件已变化，请重新重命名'
                          : 'The file changed. Rename it again.';
                      if (
                        !live?.version ||
                        live.path !== entry.path ||
                        workspaceActionContext.current.session !== session
                      )
                        throw new Error(changed);
                      const result = await session.apply({
                        type: isTextDocumentFile(live.file)
                          ? 'rename-document'
                          : 'rename-canvas',
                        fileId,
                        title,
                        preserveSuffix: true,
                        expectedVersion: live.version,
                      });
                      if (!result.ok) {
                        const detail = result.diagnostics
                          .map(({ message }) => message)
                          .join(', ');
                        if (detail.includes('TARGET_CHANGED'))
                          throw new Error(changed);
                        if (detail.includes('SAVE_UNCONFIRMED'))
                          throw new Error(knownAgentError(locale, detail));
                        if (detail.includes('SAVE_FAILED'))
                          throw new Error(saveError);
                        throw new Error(detail);
                      }
                    }
              }
            />
          }
          path={entry.path}
          active={fileId === activeTabId && !libraryOpen && !settingsView}
          locale={locale}
          source={
            sourceId && entryForTab(sourceId)
              ? {
                  title: label(sourceId),
                  action: action('file.return', { fileId }),
                }
              : undefined
          }
          revealAction={action('file.reveal', { fileId })}
          references={[...grouped.values()].sort(
            (a, b) =>
              a.title.localeCompare(b.title, locale) ||
              a.fileId.localeCompare(b.fileId),
          )}
          onError={(message) => notify(message, 'error')}
        />
      </div>
    );
  };
  const folderTreeReveal = (() => {
    if (!folderReveal) return;
    const matches = findFoldersById(snapshot.entries, folderReveal.folderId);
    if (matches.length === 1)
      return { path: matches[0].path, nonce: folderReveal.nonce };
    return undefined;
  })();
  const allContentVisible =
    snapshot.session.activeView === 'all' ||
    snapshot.session.activeView === 'comments' ||
    (!snapshot.session.activeView && !snapshot.session.tabs.length);
  const activeResourcePath =
    !productView && ordinaryResource && ordinaryResource.session === session
      ? ordinaryResource.path
      : undefined;
  const workspaceFileVisible =
    !productView && !libraryOpen && !allContentVisible && !activeResourcePath;
  const activeFailedPath =
    !productView && !libraryOpen && !activeResourcePath
      ? (failedPath ??
        (workspaceFileVisible && !activeEntry?.dirty
          ? [...snapshot.failedFiles.values()].find(
              (failure) => failure.fileId === activeTabId,
            )?.path
          : undefined))
      : undefined;
  const browsableWorkspace =
    !productView &&
    !activeFailedPath &&
    !activeResourcePath &&
    !pickerFileId &&
    (allContentVisible || libraryOpen);
  const openWorkspaceOverview = async () => {
    if (!(await changeProductPage('workspace'))) return false;
    const editing = snapshot.contentLocked
      ? { status: 'noop' as const }
      : await workspaceEditing.current()();
    if (editing.status !== 'completed' && editing.status !== 'noop') {
      notify(
        'message' in editing && editing.message
          ? editing.message
          : '当前编辑未能保存',
        'error',
      );
      return false;
    }
    setFailedPath(null);
    setOrdinaryResource(null);
    setPickerFileId(null);
    await persistNav({ activeView: 'all' });
    return true;
  };
  const editLockInFlow =
    snapshot.editLease?.phase === 'active' ||
    snapshot.editLease?.phase === 'recovering' ||
    snapshot.editLease?.message === 'EDIT_UI_UNAVAILABLE';
  const editLockBanner = (snapshot.contentLocked ||
    snapshot.editLease?.message === 'EDIT_UI_UNAVAILABLE') && (
    <div
      className="workspace-notice-banner workspace-edit-lock-banner"
      role="status"
      data-testid="workspace-edit-lock"
    >
      <span>
        {remoteWorkspace && snapshot.editLease?.phase === 'idle'
          ? locale === 'zh'
            ? '连接中断，已暂停编辑。请在共享面板查看本机草稿。'
            : 'Disconnected. Check local drafts in Sharing.'
          : locale === 'zh'
            ? snapshot.editLease?.phase === 'preparing'
              ? '正在保存并交给 Agent…'
              : snapshot.editLease?.phase === 'recovering'
                ? '正在同步工作区，暂时不能编辑。'
                : snapshot.editLease?.phase === 'idle'
                  ? '有窗口连接中断，可确认收回编辑权后重新交给 Agent。'
                  : 'Agent 正在编辑工作区，可继续查看。'
            : snapshot.editLease?.phase === 'idle'
              ? 'A window disconnected. Take over editing before starting an Agent.'
              : 'Agent workspace editing is active. You can continue reading.'}{' '}
        {snapshot.editLease?.label}
      </span>
      {!remoteWorkspace && (
        <WorkspaceButton
          onClick={() => {
            if (
              window.confirm(
                locale === 'zh'
                  ? '收回编辑权会使 Agent 尚未应用的建议失效。继续？'
                  : 'Taking over invalidates the Agent’s unapplied proposal. Continue?',
              )
            )
              void session
                .takeOverEditing?.()
                .catch((cause) => notify(String(cause), 'error'));
          }}
        >
          {locale === 'zh' ? '收回编辑权' : 'Take over editing'}
        </WorkspaceButton>
      )}
    </div>
  );
  const content = (
    <WorkspaceAssetScope
      session={session}
      onResolver={(resolve) => {
        assetResolverRef.current = resolve;
      }}
    >
      <FrameAutoCalculationProvider session={autoCalculationSession}>
        <ActionScope
          registry={workspaceActions}
          language={locale}
          enabled={!switchingWorkspace && !presenting}
          paletteFallback
          globalActionIds={['workspace.quick-open', 'workspace.search']}
          onReady={(value) => {
            workspaceScope.current = value;
          }}
        >
          <WorkspaceManagement
            onEnterWorkspace={openWorkspaceOverview}
            commentsFor={commentsFor}
            onOpenComment={(fileId, threadId) =>
              void navigateToComment(fileId, { threadId })
            }
            overviewActive={browsableWorkspace}
            compactSidebar={
              (!!productView && productPage === 'home') || browsableWorkspace
            }
            revealFolder={folderTreeReveal}
            key={activeWorkspace.current?.handle.key}
            session={session}
            setFavorite={(fileId, favorite) =>
              workspaceActions.executeAction(
                favorite
                  ? 'workspace.file.favorite'
                  : 'workspace.file.unfavorite',
                { fileId },
              )
            }
            snapshot={snapshot}
            onOpenResource={openOrdinaryResource}
            onOpenFailedFile={openFailedFile}
            host={host}
            content={workspaceContent}
            locale={locale}
            readonly={
              readonly || switchingWorkspace || snapshot.mutationsPaused
            }
            onOpen={requestWorkspaceFile}
            onOpenSearch={(activation) =>
              void workspaceActions
                .executeAction('workspace.search', { activation })
                .then((result) => {
                  if (
                    result.status === 'failed' ||
                    result.status === 'rejected'
                  )
                    notify(result.message ?? result.code, 'error');
                })
            }
            onSearchFile={async (fileId) => {
              const result = await workspaceActions.executeAction(
                'workspace.file.open',
                { fileId },
              );
              if (result.status === 'failed' || result.status === 'rejected')
                notify(result.message ?? result.code, 'error');
              return result;
            }}
            onSearchHit={async (hit: SearchHit) => {
              const state = session.getState();
              const entry = state.documents.get(hit.id);
              const file = entry?.file ?? state.files.get(hit.id)?.file;
              if (!file || searchRevision(file) !== hit.revision) {
                notify(
                  locale === 'zh'
                    ? '内容已变化，请重新搜索'
                    : 'Content changed; search again',
                );
                return false;
              }
              return (
                (await navigateTarget(
                  hit.fragment.cellId
                    ? {
                        kind: 'cell',
                        fileId: hit.id,
                        cellId: hit.fragment.cellId,
                      }
                    : { kind: 'file', fileId: hit.id },
                  true,
                  undefined,
                  undefined,
                  entry && hit.source === 'content'
                    ? {
                        revision: JSON.stringify(entry.file.text.content),
                        term: hit.term,
                        text: hit.fragment.text,
                        from: hit.fragment.from,
                      }
                    : undefined,
                  true,
                )) === true
              );
            }}
            onLibrary={() => {
              persistNav({ activeView: 'library' });
              setLibraryOpen(true);
            }}
            run={applyWorkspaceAction}

            tree={
              <FileTree
                onVersions={(scope) => setGitDialog({ scope })}
                hideLibraryNavigation
                onOrganize={(path, kind) => {
                  workspaceContent.current
                    ?.closest('.workspace-shell')
                    ?.dispatchEvent(
                      new CustomEvent('workspace-organize', {
                        detail: { path, kind },
                      }),
                    );
                }}
                manualOrder={
                  readOrganization(snapshot.config.value).sort === 'manual'
                    ? readOrganization(snapshot.config.value).order
                    : undefined
                }
                actionSource={workspaceActions}
                entries={snapshot.entries.filter((entry) =>
                  isWorkspaceContentPath(entry.path, snapshot.entries),
                )}
                canvases={canvases}
                documents={docs}
                failedFiles={[...snapshot.failedFiles.values()]}
                activeFailedPath={activeFailedPath}
                activeResourcePath={activeResourcePath}
                onOpenFailedFile={openFailedFile}
                activeFileId={
                  workspaceFileVisible && !activeFailedPath
                    ? activeTab?.fileId
                    : undefined
                }
                libraryActive={libraryOpen}
                expandedDirs={snapshot.session.expandedDirs}
                locale={locale}
                onOpenResource={openOrdinaryResource}
                onTrashResource={(path) => {
                  void applyWorkspaceAction({
                    type: 'organize-entries',
                    trashPaths: [path],
                  });
                }}
                onOpenFile={requestWorkspaceFile}
                onOpenLibrary={() => {
                  setPickerFileId(null);
                  persistNav({ activeView: 'library' });
                  setLibraryOpen(true);
                }}
                revealFile={fileTreeReveal}
                revealDirectory={folderTreeReveal}
                onToggleDir={(path) => {
                  const dirs = snapshot.session.expandedDirs;
                  persistNav({
                    expandedDirs: dirs.includes(path)
                      ? dirs.filter((dir) => dir !== path)
                      : [...dirs, path],
                  });
                }}
                onCreateCanvas={(dirPath) => {
                  void workspaceActions.executeAction(
                    'workspace.create-canvas',
                    {
                      dirPath,
                    },
                  );
                }}
                onCreateDocument={(dirPath) => {
                  void workspaceActions.executeAction(
                    'workspace.create-document',
                    {
                      dirPath,
                    },
                  );
                }}
                onCreateMarkdown={(dirPath) => {
                  void workspaceActions.executeAction(
                    'workspace.create-markdown',
                    {
                      dirPath,
                    },
                  );
                }}
                onCreateFolder={(dirPath, name) => {
                  const trimmed = name.trim();
                  if (trimmed)
                    void workspaceActions.executeAction('workspace.mkdir', {
                      path: dirPath ? `${dirPath}/${trimmed}` : trimmed,
                    });
                }}
                onTrash={(frameId) =>
                  void applyWorkspaceAction({ type: 'trash-file', frameId })
                }
                onTrashDirectory={async (path) => {
                  const result = await applyWorkspaceAction({
                    type: 'trash-directory',
                    path,
                  });
                  if (!result.ok)
                    throw new Error(
                      result.diagnostics.map((item) => item.message).join('; '),
                    );
                }}
                onMove={(frameId, toPath) =>
                  void applyWorkspaceAction({
                    type: 'move-file',
                    frameId,
                    toPath,
                  })
                }
                onDuplicate={(frameId) =>
                  void applyWorkspaceAction({ type: 'duplicate-file', frameId })
                }
                onExport={exportFrame}
                onImport={() => importInput.current?.click()}
              />
            }
          >
            <div
              ref={presentationRoot}
              style={workspaceDesign}
              className={`workspace-shell${presenting ? ' is-presenting' : ''}`}
              inert={switchingWorkspace}
              aria-busy={switchingWorkspace}
            >
              {messageHolder}
              {gitDialog && (
                <VmDialog
                  title={gitTitle}
                  closeLabel={locale === 'zh' ? '关闭' : 'Close'}
                  className="workspace-git-dialog"
                  busy={gitBusy}
                  onClose={() => setGitDialog(null)}
                >
                  <VersionHistoryPanel
                    key={JSON.stringify(gitDialog.scope)}
                    session={session}
                    scope={gitDialog.scope}
                    onSettings={() => {
                      setGitDialog(null);
                      openSettings('workspace.versions');
                    }}
                    readonly={readonly || switchingWorkspace}
                    locale={locale}
                    onBusyChange={setGitBusy}
                  />
                </VmDialog>
              )}
              {documentPickerFileId && !readonly && (
                <VmDialog
                  title={
                    documentPickerEditable
                      ? locale === 'zh'
                        ? '文档 Frame'
                        : 'Document frame'
                      : locale === 'zh'
                        ? '引用文档（只读）'
                        : 'Reference document (read-only)'
                  }
                  closeLabel={locale === 'zh' ? '取消' : 'Cancel'}
                  onClose={() => setDocumentPickerFileId(null)}
                  className="workspace-document-picker"
                >
                  {documentPickerEditable && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlaceTarget({
                          fileId: documentPickerFileId,
                          targetId: '',
                          kind: 'document-frame',
                          newDocument: true,
                        });
                        setDocumentPickerFileId(null);
                      }}
                    >
                      {locale === 'zh' ? '新建文档' : 'New document'}
                    </button>
                  )}
                  {docs.map((doc) => (
                    <button
                      type="button"
                      key={doc.fileId}
                      className="vm-btn vm-btn--ghost workspace-document-picker-row"
                      onClick={() => {
                        setPlaceTarget({
                          fileId: documentPickerFileId,
                          targetId: doc.fileId,
                          kind: documentPickerEditable
                            ? 'document-frame'
                            : 'document',
                        });
                        setDocumentPickerFileId(null);
                      }}
                    >
                      {doc.name} <small>{doc.path}</small>
                    </button>
                  ))}
                  {!docs.length && (
                    <p>
                      {locale === 'zh'
                        ? '工作区中没有文档'
                        : 'No documents in this workspace'}
                    </p>
                  )}
                </VmDialog>
              )}
              <aside className="workspace-sidebar">
                {productNav}
                <WorkspaceSwitcher
                  onSharing={onSharing}
                  onOpenBuiltin={
                    allowWorkspaceSwitching &&
                    !presentationReadonly &&
                    workspaceHostSupports(host, 'openBuiltinWorkspace')
                      ? () => void productOpenWorkspace({ default: true })
                      : undefined
                  }
                  onOpenPatterns={
                    allowWorkspaceSwitching &&
                    !presentationReadonly &&
                    workspaceHostSupports(host, 'openPatternWorkspace')
                      ? () => void productOpenWorkspace({ patterns: true })
                      : undefined
                  }
                  name={workspaceName}
                  readonly={workspaceReadonly}
                  history={
                    allowWorkspaceSwitching && !presentationReadonly
                      ? history
                      : []
                  }
                  currentHistoryId={currentHistoryId}
                  onRefreshHistory={() => void refreshHistory()}
                  locale={locale}
                  switching={switchingWorkspace}
                  triggerRef={settingsButtonRef}
                  onHistory={(id) =>
                    openWorkspaceRequest({ historyId: id, create: false })
                  }
                  onUpdateHistory={
                    allowWorkspaceSwitching &&
                    !presentationReadonly &&
                    host.updateWorkspaceHistory
                      ? async (id, patch) => {
                          await host.updateWorkspaceHistory!({ id, ...patch });
                          await refreshHistory();
                        }
                      : undefined
                  }
                  onCreate={
                    allowWorkspaceSwitching &&
                    !presentationReadonly &&
                    host.createWorkspace
                      ? () => setCreateProductWorkspace(true)
                      : undefined
                  }
                  onOpenFolder={
                    allowWorkspaceSwitching &&
                    !presentationReadonly &&
                    workspaceHostSupports(host, 'pickWorkspace')
                      ? () =>
                          void workspaceActions
                            .executeAction('workspace.open-folder')
                            .then((result) => {
                              if (
                                result.status === 'failed' ||
                                result.status === 'rejected'
                              )
                                notify(result.message ?? result.code, 'error');
                            })
                      : undefined
                  }
                  onSettings={() => openSettings('workspace.project')}
                />
                {(presence.shared || presence.offline) && (
                  <div className="desktop-file-presence" aria-live="polite">
                    {presence.offline ? (
                      '主机离线 · 暂停编辑'
                    ) : (
                      <>
                        {presence.target && presence.target !== focusPath && (
                          <button
                            title={presence.target}
                            onClick={() => void continueFile()}
                          >
                            继续打开 · {presence.target.split('/').pop()}
                          </button>
                        )}
                        {presence.blocked ? (
                          <button
                            disabled={presence.waiting}
                            onClick={() => void coordinate('request')}
                          >
                            {presence.waiting
                              ? '等待对方保存并交接'
                              : '其他电脑正在编辑 · 请求接管'}
                          </button>
                        ) : presence.ticket ? (
                          <>
                            <span>另一台电脑请求编辑</span>
                            <button onClick={() => void coordinate('accept')}>
                              保存并交接
                            </button>
                            <button onClick={() => void coordinate('decline')}>
                              拒绝
                            </button>
                          </>
                        ) : (
                          focusPath &&
                          !workspaceReadonly && (
                            <button onClick={() => void coordinate('publish')}>
                              在其他电脑继续
                            </button>
                          )
                        )}
                      </>
                    )}
                  </div>
                )}
                <WorkspaceManagementSidebar />
                <WorkspaceManagementResize />

                <div className="workspace-sidebar-footer">
                  <button
                    type="button"
                    className="workspace-sidebar-settings"
                    data-testid="workspace-my"
                    data-action-id="workspace.my"
                    disabled={!workspaceActionState('workspace.my').enabled}
                    onClick={(event) =>
                      void workspaceActions.executeAction('workspace.my', {
                        returnFocus: event.currentTarget,
                      })
                    }
                  >
                    <Settings strokeWidth={1.75} size={16} aria-hidden />{' '}
                    {workspaceActionName('workspace.my')}
                  </button>
                  <WorkspaceManagementToggle />
                </div>
              </aside>
              <WorkspaceManagementViewport
                className="workspace-main"
                data-product-page={productView ? productPage : undefined}
              >
                {productDialog}
                {productError && <p role="alert">{productError}</p>}
                {productView}
                {trashNotice && trashNotice.owner === session && (
                  <div
                    className="workspace-notice-banner workspace-trash-receipt"
                    data-testid="workspace-trash-receipt"
                  >
                    <span role="status">
                      {locale === 'zh'
                        ? `已将 ${trashNotice.entries.length} 项移入回收站。`
                        : `${trashNotice.entries.length} item(s) moved to trash.`}
                    </span>
                    <button
                      type="button"
                      disabled={
                        restoringTrash || readonly || snapshot.mutationsPaused
                      }
                      onClick={() => void undoTrashMove()}
                    >
                      {locale === 'zh' ? '撤回' : 'Undo'}
                    </button>
                    <button
                      type="button"
                      disabled={restoringTrash}
                      onClick={() => setTrashNotice(null)}
                    >
                      {locale === 'zh' ? '关闭' : 'Dismiss'}
                    </button>
                  </div>
                )}
                <WorkspaceTabBar
                  overview="workspace"
                  locale={locale}
                  active={browsableWorkspace}
                  hidden={!!productView}
                  onOverview={() => void openWorkspaceOverview()}
                >
                  <WorkspaceTabs
                    hidden={!!productView}
                    actionSource={workspaceActions}
                    tabs={tabs.map((tab) => {
                      const entry = entryForTab(tab.fileId);
                      if (!entry)
                        return {
                          id: tab.fileId,
                          title: workspaceFileDisplayName(
                            [...snapshot.failedFiles.values()]
                              .find((failure) => failure.fileId === tab.fileId)
                              ?.path.split('/')
                              .pop() ?? tab.fileId,
                          ),
                        };
                      const file = entry.file;
                      return {
                        id: tab.fileId,
                        title: workspaceFileDisplayName(
                          (isTextDocumentFile(file)
                            ? file.title
                            : file.frame.name) || entry.path.split('/').pop()!,
                        ),
                      };
                    })}
                    activeTabId={
                      (snapshot.session.activeView &&
                        snapshot.session.activeView !== 'file') ||
                      failedPath
                        ? null
                        : activeTabId
                    }
                    locale={locale}
                    onActivate={(frameId) => {
                      setFailedPath(null);
                      setLibraryOpen(false);
                      setPickerFileId(null);
                      persistNav({ activeTabId: frameId });
                    }}
                    groups={groups.map((group) => ({
                      id: group.id,
                      name:
                        group.name ||
                        (locale === 'zh' ? '默认分组' : 'Default'),
                    }))}
                    nonemptyGroupIds={groups
                      .filter((group) => group.tabs.length > 0)
                      .map((group) => group.id)}
                    activeGroupId={
                      snapshot.session.activeGroupId ?? groups[0]?.id
                    }
                    onSwitchGroup={(groupId) => {
                      setFailedPath(null);
                      setLibraryOpen(false);
                      setPickerFileId(null);
                      persistNav({ activeGroupId: groupId });
                    }}
                    onCreateGroup={(name) => {
                      const group = {
                        id: uuid(),
                        name,
                        tabs: [],
                        activeTabId: null,
                      };
                      setFailedPath(null);
                      setLibraryOpen(false);
                      setPickerFileId(null);
                      persistNav({
                        groups: [
                          ...workspaceTabGroups(session.getState().session),
                          group,
                        ],
                        activeGroupId: group.id,
                      });
                    }}
                    onRenameGroup={(groupId, name) =>
                      persistNav({
                        groups: workspaceTabGroups(
                          session.getState().session,
                        ).map((group) =>
                          group.id === groupId ? { ...group, name } : group,
                        ),
                      })
                    }
                    onDeleteGroup={(groupId) => {
                      const next = deleteWorkspaceTabGroup(
                        session.getState().session,
                        groupId,
                      );
                      setFailedPath(null);
                      setLibraryOpen(false);
                      setPickerFileId(null);
                      persistNav({
                        groups: next.groups,
                        activeGroupId: next.activeGroupId,
                      });
                    }}
                    onClose={closeTabs}
                    onCloseMany={closeTabs}
                    onAdd={() =>
                      void workspaceActions.executeAction(
                        'workspace.create-canvas',
                        {
                          dirPath: '',
                        },
                      )
                    }
                    onReorder={reorderTab}
                  />
                </WorkspaceTabBar>
                {!productView && editLockInFlow && editLockBanner}
                <div
                  className="workspace-content"
                  tabIndex={-1}
                  hidden={!!productView}
                  inert={!!productView}
                  data-management-view={
                    snapshot.session.activeView ??
                    (snapshot.session.tabs.length ? 'file' : 'all')
                  }
                  ref={workspaceContent}
                  key={activeWorkspace.current?.handle.key}
                >
                  <WorkspaceManagementMain />
                  {!editLockInFlow && editLockBanner}
                  <WorkspaceNavigationProgress
                    feedback={navigationFeedback}
                    content={workspaceContent}
                    locale={locale}
                    ready={paneReady}
                  />
                  <WorkspacePaneEntrance
                    feedback={navigationFeedback}
                    content={workspaceContent}
                    activeFileId={activeTabId}
                    visible={!libraryOpen && !failedPath && !settingsView}
                    ready={paneReady}
                  />
                  {failedPath && !libraryOpen ? (
                    <WorkspaceFileError
                      path={failedPath}
                      locale={locale}
                      message={
                        snapshot.failedFiles
                          .get(failedPath)
                          ?.diagnostics.map((issue) => issue.message)
                          .join('\n') ??
                        (locale === 'zh'
                          ? '文件已不存在'
                          : 'File no longer exists')
                      }
                      onClose={() => setFailedPath(null)}
                      onRetry={async () => {
                        await session.syncFromHost();
                        const state = session.getState();
                        const id = state.fileIdByPath.get(failedPath);
                        if (id && !state.failedFiles.has(failedPath))
                          openFile(id);
                      }}
                    />
                  ) : null}
                  {libraryOpen ? (
                    <ChartLibrary
                      actionSource={workspaceActions}
                      locale={locale}
                      readonly={
                        readonly ||
                        switchingWorkspace ||
                        snapshot.mutationsPaused
                      }
                      rows={[...files.values()].map((entry) => {
                        const sources = referenceSourcesOf(
                          [...files.values()].map((item) => item.file),
                          entry.file.frame.id,
                        );
                        return {
                          frameId: entry.file.frame.id,
                          name: workspaceFileDisplayName(
                            entry.file.frame.name ||
                              entry.path.split('/').pop()!,
                          ),
                          path: entry.path,
                          diagram: diagramKindOf(entry.file),
                          referenceLabel:
                            locale === 'zh'
                              ? `${sources.reduce((sum, group) => sum + group.refIds.length, 0)} 处引用 · ${sources.length} 个画布`
                              : `${sources.reduce((sum, group) => sum + group.refIds.length, 0)} references · ${sources.length} canvases`,
                          dirty: entry.dirty,
                          conflicted: entry.conflicted,
                        };
                      })}
                      query={pickerFileId ? pickerQuery : libraryQuery}
                      diagram={pickerFileId ? pickerDiagram : libraryDiagram}
                      scrollTop={pickerFileId ? pickerScroll : libraryScroll}
                      onQueryChange={
                        pickerFileId ? setPickerQuery : setLibraryQuery
                      }
                      onDiagramChange={
                        pickerFileId ? setPickerDiagram : setLibraryDiagram
                      }
                      onScroll={
                        pickerFileId ? setPickerScroll : setLibraryScroll
                      }
                      picker={pickerFileId ? pickerMode : null}
                      onPickerMode={setPickerMode}
                      onPick={(targetId) => {
                        if (!pickerFileId) return;
                        setPlaceTarget({ fileId: pickerFileId, targetId });
                        setPickerFileId(null);
                        setFailedPath(null);
                        setLibraryOpen(false);
                      }}
                      onOpen={openFile}
                      onBack={
                        pickerFileId
                          ? () => {
                              setPickerFileId(null);
                              setFailedPath(null);
                              setLibraryOpen(false);
                            }
                          : undefined
                      }
                    />
                  ) : null}
                  <div
                    className="workspace-panes"
                    hidden={libraryOpen || !!failedPath}
                  >
                    {tabs.length === 0 ? (
                      <WorkspaceEmpty
                        locale={locale}
                        onCreate={
                          readonly ? undefined : () => void createCanvas('')
                        }
                        onCreateDocument={
                          readonly ? undefined : () => void createDocument('')
                        }
                      />
                    ) : null}
                    {mountedTabs.map((tab) => {
                      const entry = entryForTab(tab.fileId);
                      const failure = [...snapshot.failedFiles.values()].find(
                        (item) => item.fileId === tab.fileId,
                      );
                      if (failure && !entry?.dirty)
                        return (
                          <div
                            key={tab.fileId}
                            className={`workspace-pane${tab.fileId === activeTabId ? ' is-active' : ''}`}
                          >
                            <WorkspaceFileError
                              path={failure.path}
                              locale={locale}
                              message={failure.diagnostics
                                .map((issue) => issue.message)
                                .join('\n')}
                              onRetry={() => session.syncFromHost()}
                              onClose={() => closeTabs(tab.fileId)}
                            />
                          </div>
                        );
                      if (!entry) return null;
                      if (isTextDocumentFile(entry.file)) {
                        const isMarkdown =
                          entry.file.format === 'verd-markdown';
                        const restore = documentRestoreRef.current.get(
                          tab.fileId,
                        );
                        return (
                          <WorkspaceContentBoundary
                            pane
                            active={tab.fileId === activeTabId}
                            key={tab.fileId}
                            resetKeys={[session, entry.file, snapshot.store]}
                            path={entry.path}
                            locale={locale}
                            onRetry={() => session.syncFromHost()}
                            onClose={() => closeTabs(tab.fileId)}
                          >
                            <div
                              className={`workspace-pane${tab.fileId === activeTabId ? ' is-active' : ''}`}
                            >
                              {fileNavigation(tab.fileId)}
                              <div
                                className={`workspace-pane-body${presenting && tab.fileId === activeTabId ? ' workspace-document-presentation' : ''}`}
                                data-testid={
                                  presenting && tab.fileId === activeTabId
                                    ? 'presentation-mode'
                                    : undefined
                                }
                                role={
                                  presenting && tab.fileId === activeTabId
                                    ? 'dialog'
                                    : undefined
                                }
                                aria-label={
                                  presenting && tab.fileId === activeTabId
                                    ? locale === 'zh'
                                      ? '文档演示'
                                      : 'Document presentation'
                                    : undefined
                                }
                                aria-modal={
                                  presenting && tab.fileId === activeTabId
                                    ? true
                                    : undefined
                                }
                                onClickCapture={(event) => {
                                  const anchor =
                                    event.target instanceof Element
                                      ? event.target.closest('a[href]')
                                      : null;
                                  const href = anchor?.getAttribute('href');
                                  if (
                                    event.altKey &&
                                    href &&
                                    parseWorkspaceLink(href, tab.fileId)
                                  ) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setKnowledgePreview({
                                      fileId: tab.fileId,
                                      href,
                                      nonce: Date.now(),
                                    });
                                  }
                                }}
                              >
                                {presenting && tab.fileId === activeTabId && (
                                  <div
                                    className="workspace-presentation-controls"
                                    role="toolbar"
                                    aria-label={
                                      locale === 'zh'
                                        ? '演示控制'
                                        : 'Presentation controls'
                                    }
                                  >
                                    {navigationOriginsRef.current.length >
                                      0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void returnToNavigationOrigin()
                                        }
                                      >
                                        <ArrowLeft
                                          strokeWidth={1.75}
                                          size={16}
                                        />
                                        {locale === 'zh'
                                          ? '返回来源'
                                          : 'Back to source'}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => changePresentation(false)}
                                    >
                                      <LogOut strokeWidth={1.75} size={16} />
                                      {locale === 'zh'
                                        ? '退出演示'
                                        : 'Exit presentation'}
                                    </button>
                                  </div>
                                )}
                                <DocumentRelativeAssetScope
                                  session={session}
                                  sourcePath={entry.path}
                                >
                                  <WorkspaceDocumentPage
                                    preview={previewOptions(tab.fileId)}
                                    canUndo={snapshot.canUndo}
                                    canRedo={snapshot.canRedo}
                                    page={{
                                      markdownMode: isMarkdown,
                                      markdownWarnings:
                                        entry.file.format === 'verd-markdown'
                                          ? entry.file.markdown?.warnings.map(
                                              (warning) => warning.message,
                                            )
                                          : undefined,
                                      onUpgradeToNative:
                                        isMarkdown && !presenting && !readonly
                                          ? () =>
                                              void upgradeMarkdownToNative(
                                                tab.fileId,
                                              )
                                          : undefined,
                                      onConvertToMarkdown:
                                        !isMarkdown && !presenting && !readonly
                                          ? () =>
                                              void convertDocumentToMarkdown(
                                                tab.fileId,
                                              )
                                          : undefined,
                                      commentSurface: commentsFor(tab.fileId),
                                      onStartAgent:
                                        presenting || readonly
                                          ? undefined
                                          : () =>
                                              openAgent({
                                                fileId: tab.fileId,
                                                page: true,
                                              }),
                                      onOptimize:
                                        presenting || !optimizationAvailable
                                          ? undefined
                                          : (range) =>
                                              optimize(tab.fileId, {
                                                kind: 'document',
                                                range,
                                              }),
                                      linkActivation: presenting
                                        ? 'click'
                                        : linkActivation,
                                      onInsertionError: (message) =>
                                        notify(message, 'error'),
                                      onInsertImage: isMarkdown
                                        ? (file) =>
                                            storeWorkspaceMarkdownImage(
                                              session,
                                              entry.path,
                                              file,
                                            )
                                        : async (file) =>
                                            (
                                              await storeAttachment(
                                                session,
                                                file,
                                              )
                                            ).src,
                                      frameChoices: isMarkdown
                                        ? undefined
                                        : documentFrameChoices,
                                      linkChoices: isMarkdown
                                        ? markdownLinkChoicesFor(entry.path)
                                        : documentLinkChoices,
                                      value: entry.file.text,
                                      title:
                                        entry.file.title ||
                                        workspaceFileDisplayName(
                                          entry.path.split('/').pop()!,
                                        ),
                                      readonly:
                                        presenting ||
                                        readonly ||
                                        switchingWorkspace ||
                                        snapshot.mutationsPaused,
                                      locale,
                                      saveState: saveStateFor(entry),
                                      showSaveStatus: false,
                                      onPresent: presenting
                                        ? undefined
                                        : () => presentDocument(tab.fileId),
                                      history: historyAdapter,
                                      restore: restore
                                        ? {
                                            revision: restore.revision,
                                            selection: restore.selection,
                                          }
                                        : undefined,
                                      onChange: onDocumentChange(tab.fileId),
                                      onReady: documentReady(tab.fileId),
                                      navigation:
                                        tab.fileId === activeTabId &&
                                        navigationRequest?.target.fileId ===
                                          tab.fileId
                                          ? navigationRequest
                                          : undefined,
                                      onNavigationResult,
                                      onOpenLink: (href) =>
                                        openPreviewLink(href, tab.fileId),
                                      onExport: (format) =>
                                        void workspaceActions.executeAction(
                                          'workspace.file.export',
                                          { fileId: tab.fileId, format },
                                        ),
                                    }}
                                  />
                                </DocumentRelativeAssetScope>
                              </div>
                            </div>
                          </WorkspaceContentBoundary>
                        );
                      }
                      const scene = frameScene(
                        canvasValue(snapshot).store,
                        tab.fileId,
                        registry,
                      );
                      const pane =
                        scene === 'mind-root'
                          ? 'mind'
                          : scene === 'workflow-start'
                            ? 'workflow'
                            : scene === 'architecture-layer'
                              ? 'architecture'
                              : 'board';
                      return (
                        <WorkspaceContentBoundary
                          pane
                          active={tab.fileId === activeTabId}
                          key={tab.fileId}
                          resetKeys={[session, entry.file, snapshot.store]}
                          path={entry.path}
                          locale={locale}
                          onRetry={() => session.syncFromHost()}
                          onClose={() => closeTabs(tab.fileId)}
                        >
                          <div
                            data-workspace-pane={
                              tab.fileId === activeTabId ? pane : undefined
                            }
                            className={`workspace-pane${tab.fileId === activeTabId ? ' is-active' : ''}`}
                          >
                            {fileNavigation(tab.fileId)}
                            <div
                              className="workspace-pane-body"
                              onClickCapture={(event) => {
                                const anchor =
                                  event.target instanceof Element
                                    ? event.target.closest('a[href]')
                                    : null;
                                const href = anchor?.getAttribute('href');
                                if (
                                  event.altKey &&
                                  href &&
                                  parseWorkspaceLink(href, tab.fileId)
                                ) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setKnowledgePreview({
                                    fileId: tab.fileId,
                                    href,
                                    nonce: Date.now(),
                                  });
                                }
                              }}
                            >
                              <VerdFrame
                                commentSurface={commentsFor(tab.fileId)}
                                showSaveStatus={false}
                                presentation={{
                                  active:
                                    presenting && tab.fileId === activeTabId,
                                  fullscreenRoot: presentationRoot,
                                  onChange: changePresentation,
                                  onBack: navigationOriginsRef.current.length
                                    ? () => {
                                        void returnToNavigationOrigin();
                                      }
                                    : undefined,
                                }}
                                onOpenMy={() => {
                                  openMy();
                                  myFocus.current =
                                    document.querySelector<HTMLElement>(
                                      '.workspace-pane.is-active [data-testid="app-menu-trigger"]',
                                    );
                                }}
                                value={canvasValue(snapshot)}
                                documentReferences={documentPreviews({
                                  ...previewOptions(tab.fileId),
                                  referenceCards: isRegularCanvas(entry.file),
                                })}
                                onReferenceDocument={() => {
                                  setDocumentPickerEditable(false);
                                  setDocumentPickerFileId(tab.fileId);
                                }}
                                onCreateDocumentFrame={() => {
                                  setDocumentPickerEditable(true);
                                  setDocumentPickerFileId(tab.fileId);
                                }}
                                onExportNative={() => {
                                  void workspaceActions.executeAction(
                                    'workspace.file.export',
                                    { fileId: tab.fileId },
                                  );
                                }}
                                onImportNative={importNativeCanvas}
                                onStartAgent={
                                  readonly
                                    ? undefined
                                    : () =>
                                        openAgent({
                                          fileId: tab.fileId,
                                          page: true,
                                        })
                                }
                                onAgentSelection={
                                  readonly
                                    ? undefined
                                    : (fileId, cellIds) =>
                                        openAgent({ fileId }, { cellIds })
                                }
                                onOptimizeNodes={
                                  !optimizationAvailable
                                    ? undefined
                                    : (fileId, ids) =>
                                        optimize(fileId, { kind: 'nodes', ids })
                                }
                                onOptimizeLayout={
                                  !optimizationAvailable
                                    ? undefined
                                    : (fileId, selection) =>
                                        optimize(fileId, {
                                          kind: 'layout',
                                          selection,
                                        })
                                }
                                frameId={tab.fileId}
                                onChange={onChange(tab.fileId)}
                                onOpenFrame={(fileId, source) => {
                                  void navigateTarget(
                                    { kind: 'file', fileId },
                                    true,
                                    source,
                                  );
                                }}
                                onCommentTarget={(fileId, anchor) => {
                                  void requestCommentTarget(fileId, anchor);
                                }}
                                onDuplicateReference={onDuplicateReference(
                                  tab.fileId,
                                )}
                                instanceHost={instanceHost}
                                suspended={
                                  libraryOpen ||
                                  snapshot.mutationsPaused ||
                                  settingsView !== null ||
                                  tab.fileId !== activeTabId
                                }
                                placing={placeTarget?.fileId === tab.fileId}
                                onPlace={(point) =>
                                  placeReference(tab.fileId, point)
                                }
                                onCancelPlace={() => setPlaceTarget(null)}
                                onReferenceExisting={() => {
                                  setPickerQuery('');
                                  setPickerDiagram('all');
                                  setPickerScroll(0);
                                  setPickerMode('chart');
                                  setPickerFileId(tab.fileId);
                                  persistNav({ activeView: 'library' });
                                  setLibraryOpen(true);
                                }}
                                onReady={frameReady(tab.fileId)}
                                linkHost={{
                                  createLink: (target) =>
                                    createWorkspaceLink({
                                      kind: 'cell',
                                      fileId: target.frameId,
                                      cellId: target.cellId,
                                    }),
                                  openLink: (href) =>
                                    openPreviewLink(href, tab.fileId),
                                }}
                                navigation={
                                  tab.fileId === activeTabId &&
                                  navigationRequest?.target.fileId ===
                                    tab.fileId
                                    ? navigationRequest
                                    : undefined
                                }
                                onNavigationResult={onNavigationResult}
                                mindDefaultWidth={
                                  typeof snapshot.config.value[
                                    'mindDefaultWidth'
                                  ] === 'number'
                                    ? (snapshot.config.value[
                                        'mindDefaultWidth'
                                      ] as number)
                                    : undefined
                                }
                                saveStatus={
                                  persistenceForPage(tab.fileId).status
                                }
                                lastSavedAt={
                                  persistenceForPage(tab.fileId).lastSavedAt
                                }
                                onRetrySave={
                                  workspaceActionState('workspace.save-retry')
                                    .enabled
                                    ? () => {
                                        void workspaceActions.executeAction(
                                          'workspace.save-retry',
                                        );
                                      }
                                    : undefined
                                }
                                readonly={
                                  readonly ||
                                  switchingWorkspace ||
                                  snapshot.mutationsPaused
                                }
                                history={historyAdapter}
                                parseLegacy={parseLegacy}
                              />
                            </div>
                          </div>
                        </WorkspaceContentBoundary>
                      );
                    })}
                  </div>

                  <div className="workspace-banners">
                    {snapshot.saveStatus === 'error' ||
                    [...snapshot.filePersistence.values()].some(
                      (file) => file.status === 'error',
                    ) ? (
                      <div
                        className="workspace-notice-banner is-error"
                        role="alert"
                        data-testid="workspace-save-error"
                      >
                        <span>
                          {locale === 'zh'
                            ? '工作区保存未完成，请重试、处理文件冲突，或修正内容后重新保存。'
                            : 'Workspace changes could not be saved. Retry, resolve conflicts, or correct the content and save again.'}
                        </span>
                        <button
                          type="button"
                          data-action-id="workspace.save-retry"
                          disabled={
                            !workspaceActionState('workspace.save-retry')
                              .enabled
                          }
                          onClick={() =>
                            void workspaceActions.executeAction(
                              'workspace.save-retry',
                            )
                          }
                        >
                          {workspaceActionName('workspace.save-retry')}
                        </button>
                      </div>
                    ) : null}
                    {snapshot.trashUnconfirmed && (
                      <div
                        className="workspace-notice-banner is-error"
                        role="alert"
                      >
                        <span>
                          {locale === 'zh'
                            ? '回收站操作结果尚未确认，请重试后继续编辑。'
                            : 'The trash operation is unconfirmed. Retry before continuing to edit.'}
                        </span>
                        <button
                          type="button"
                          data-testid="workspace-trash-retry"
                          data-action-id="workspace.trash.retry"
                          disabled={
                            !workspaceActionState('workspace.trash.retry')
                              .enabled
                          }
                          onClick={async () => {
                            const result = workspaceActionCommandResult(
                              await workspaceActions.executeAction(
                                'workspace.trash.retry',
                              ),
                            );
                            if (!result.ok)
                              notify(
                                result.diagnostics
                                  .map((item) => item.message)
                                  .join('; '),
                                'error',
                              );
                          }}
                        >
                          {workspaceActionName('workspace.trash.retry')}
                        </button>
                      </div>
                    )}

                    {notice ? (
                      <div
                        className={`workspace-notice-banner is-error${presenting ? ' workspace-presentation-notice' : ''}`}
                        role="alert"
                      >
                        <span>{notice.text}</span>
                        <button type="button" onClick={() => setNotice(null)}>
                          {locale === 'zh' ? '知道了' : 'Dismiss'}
                        </button>
                      </div>
                    ) : null}
                    {activeEntry?.conflicted ? (
                      <div
                        className="workspace-conflict-banner"
                        data-file={activeEntry.path}
                      >
                        <span>
                          {locale === 'zh'
                            ? '该文件与磁盘版本存在冲突，等待解决。'
                            : 'This file conflicts with the on-disk version.'}
                        </span>
                        <button
                          type="button"
                          data-action-id="workspace.conflict.keep-local"
                          disabled={
                            !workspaceActionState(
                              'workspace.conflict.keep-local',
                              {
                                fileId: activeTab?.fileId,
                              },
                            ).enabled
                          }
                          onClick={() =>
                            activeTab &&
                            void workspaceActions.executeAction(
                              'workspace.conflict.keep-local',
                              { fileId: activeTab.fileId },
                            )
                          }
                        >
                          {workspaceActionName('workspace.conflict.keep-local')}
                        </button>
                        <button
                          type="button"
                          data-action-id="workspace.conflict.load-disk"
                          disabled={
                            !workspaceActionState(
                              'workspace.conflict.load-disk',
                              {
                                fileId: activeTab?.fileId,
                              },
                            ).enabled
                          }
                          onClick={() =>
                            activeTab &&
                            void workspaceActions.executeAction(
                              'workspace.conflict.load-disk',
                              { fileId: activeTab.fileId },
                            )
                          }
                        >
                          {workspaceActionName('workspace.conflict.load-disk')}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </WorkspaceManagementViewport>
              {settingsView ? (
                <SettingsCenter
                  onSetDefaultFileApplications={onSetDefaultFileApplications}
                  localAgent={localAgent}
                  workspaceHandle={activeWorkspace.current?.handle}
                  section={workspaceSettingsSection}
                  onSection={setWorkspaceSettingsSection}
                  onBack={closeMy}
                  testId={
                    settingsView === 'my'
                      ? 'my-page'
                      : 'workspace-settings-page'
                  }
                  backTestId={
                    settingsView === 'my'
                      ? 'my-back'
                      : 'workspace-settings-back'
                  }
                  workspace={{
                    versioning: {
                      render: ({ readonly: versionReadonly, onBusyChange }) => (
                        <VersionSettingsPanel
                          session={session}
                          readonly={versionReadonly}
                          locale={locale}
                          onBusyChange={onBusyChange}
                          purgeEntryIds={versionPurgeIds}
                          gitAdmin={
                            !remoteWorkspace &&
                            !!host.git &&
                            (!host.versions ||
                              host.versionProvider?.id === 'git')
                          }
                        />
                      ),
                    },
                    onRegisterFlush: registerSettingsFlush,
                    onMigrateBrowserData,
                    skills: createWorkspaceSkillsModel(
                      session!,
                      activeWorkspace.current!.handle.key,
                      workspaceActions,
                      locale,
                      () => workspaceActionContext.current.session === session,
                    ),
                    readonly,
                    builtinReadonly:
                      presentationReadonly ||
                      switchingWorkspace ||
                      snapshot.mutationsPaused,
                    storage:
                      host.storageKind ??
                      (host.readWorkspaceLocation ? 'filesystem' : 'browser'),
                    actionSource: workspaceActions,
                    fileChoices: [
                      ...snapshot.documents.values(),
                      ...snapshot.files.values(),
                    ].map((e) => ({
                      id: isTextDocumentFile(e.file)
                        ? e.file.id
                        : e.file.frame.id,
                      title: isTextDocumentFile(e.file)
                        ? e.file.title
                        : (e.file.frame.name ?? e.path),
                      path: e.path,
                    })),
                    storageLocation: workspaceLocation,
                    directoryContext: snapshot.context,
                    onInitializeAgent:
                      host.initializeAgent && !readonly
                        ? async () => {
                            if (!(await session.flush()))
                              throw new Error(
                                locale === 'zh'
                                  ? '请先保存工作区修改。'
                                  : 'Save workspace changes first.',
                              );
                            await host.initializeAgent!(
                              activeWorkspace.current!.handle,
                            );
                          }
                        : undefined,
                    onOpenStorage: host.revealWorkspaceLocation
                      ? () =>
                          host.revealWorkspaceLocation!(
                            activeWorkspace.current!.handle,
                          )
                      : undefined,
                    builtin:
                      builtinInfo &&
                      host.readBuiltinUpdate &&
                      activeWorkspace.current
                        ? {
                            read: async () => builtinInfo,
                            update: async (releaseId, backup) => {
                              const result = await openWorkspaceRequest(
                                undefined,
                                false,
                                releaseId,
                                undefined,
                                { backup },
                              );
                              if (result.status === 'cancelled') return;
                              if (
                                result.status === 'failed' ||
                                result.status === 'rejected'
                              )
                                throw new Error(
                                  'message' in result
                                    ? String(result.message)
                                    : 'Workspace update failed',
                                );
                            },
                            backups: async () => {
                              await host.revealBuiltinBackups?.(
                                activeWorkspace.current!.handle,
                              );
                            },
                          }
                        : undefined,
                    trash: {
                      actionSource: workspaceActions,
                      entries: snapshot.trash,
                      workspaceName,
                      unconfirmed: snapshot.trashUnconfirmed,
                      onRestore: async (entryId) => {
                        const result = await applyWorkspaceAction({
                          type: 'restore-file',
                          entryId,
                        });
                        if (!result.ok)
                          throw new Error(
                            result.diagnostics
                              .map((item) => item.message)
                              .join('; '),
                          );
                      },
                      onPurge: async (entryIds) => {
                        const result = await applyWorkspaceAction({
                          type: 'purge-trash',
                          entryIds,
                        });
                        if (!result.ok)
                          throw new Error(
                            result.diagnostics
                              .map((item) => item.message)
                              .join('; '),
                          );
                      },
                      onRetry: async () => {
                        const result = workspaceActionCommandResult(
                          await workspaceActions.executeAction(
                            'workspace.trash.retry',
                          ),
                        );
                        if (!result.ok)
                          throw new Error(
                            result.diagnostics
                              .map((item) => item.message)
                              .join('; '),
                          );
                      },
                    },
                    locale: locale,
                    defaultName: defaultName,
                    agent: snapshot.agent,
                    config: {
                      name:
                        typeof snapshot.config.value['name'] === 'string'
                          ? snapshot.config.value['name']
                          : undefined,
                      project: (() => {
                        const project = snapshot.config.value['project'] as
                          | {
                              description?: unknown;
                              entryDocumentIds?: unknown;
                            }
                          | undefined;
                        return {
                          description:
                            typeof project?.description === 'string'
                              ? project.description
                              : '',
                          entryDocumentIds: Array.isArray(
                            project?.entryDocumentIds,
                          )
                            ? project.entryDocumentIds.filter(
                                (id): id is string => typeof id === 'string',
                              )
                            : [],
                        };
                      })(),
                      mindDefaultWidth:
                        typeof snapshot.config.value['mindDefaultWidth'] ===
                        'number'
                          ? snapshot.config.value['mindDefaultWidth']
                          : undefined,
                    },
                    onConfig: async (patch) => {
                      const result = await workspaceActions.executeAction(
                        'workspace.settings.patch',
                        patch,
                      );
                      return result.status === 'completed'
                        ? { status: 'accepted' as const }
                        : {
                            status: 'rejected' as const,
                            message:
                              locale === 'zh'
                                ? '工作区设置保存失败，请重试保存。'
                                : 'Could not save workspace settings. Retry saving.',
                          };
                    },
                    onBack: closeMy,
                  }}
                />
              ) : null}
              <input
                id="workspace-folder-import"
                type="file"
                hidden
                multiple
                {...{ webkitdirectory: '' }}
                onChange={(event) => void importDocument(event)}
              />
              <input
                id="workspace-zip-import"
                type="file"
                accept=".zip"
                hidden
                onChange={(event) => void importDocument(event)}
              />
              <input
                ref={importInput}
                type="file"
                multiple
                accept=".json,.verd,.verd.json,.verd-doc.json,.md,.markdown"
                hidden
                onChange={(event) => void importDocument(event)}
              />
            </div>
            {ordinaryResource?.session === session && (
              <OrdinaryResourceReader
                session={session}
                snapshot={snapshot}
                path={ordinaryResource.path}
                onClose={() => setOrdinaryResource(null)}
              />
            )}
            {agentHandoff?.session === session && (
              <AgentHandoffDialog
                locale={locale}
                handoff={agentHandoff.handoff}
                onClose={() => setAgentHandoff(undefined)}
              />
            )}
            {commentTask?.session === session && (
              <WorkspaceCommentTaskDialog
                key={commentTask.id}
                run={commentTask}
                locale={locale}
                onClose={() => setCommentTask(undefined)}
              />
            )}
            {optimization?.session === session && (
              <WorkspaceOptimizationDialog
                key={optimization.id}
                run={optimization}
                locale={locale}
                apply={applyOptimization}
                onClose={() =>
                  setOptimization((current) =>
                    current?.id === optimization.id ? undefined : current,
                  )
                }
                onSettings={() => {
                  setOptimization(undefined);
                  openSettings('workspace.data');
                }}
              />
            )}
          </WorkspaceManagement>
        </ActionScope>
      </FrameAutoCalculationProvider>
    </WorkspaceAssetScope>
  );
  return renderProduct(
    <WorkspaceLinkEditor
      locale={locale}
      workspace={session}
      scope={
        switchingWorkspace || readonly || snapshot.mutationsPaused || presenting
          ? null
          : activeTabId
      }
      choices={[
        ...knowledge.targets.map((choice) => {
          if (choice.target.kind === 'folder') return choice;
          const id = choice.target.fileId;
          return {
            ...choice,
            path:
              snapshot.documents.get(id)?.path ?? snapshot.files.get(id)?.path,
          };
        }),
        ...snapshot.entries.flatMap((entry) =>
          entry.kind === 'directory' &&
          isWorkspaceContentPath(entry.path, snapshot.entries) &&
          !entry.folderId
            ? [
                {
                  folderPath: entry.path,
                  title: entry.path.split('/').at(-1) ?? entry.path,
                  detail: entry.path,
                },
              ]
            : [],
        ),
      ]}
      createFolderLink={async (path) => {
        const folderId = await session.ensureFolderId(path);
        return createWorkspaceLink({ kind: 'folder', folderId });
      }}
      preview={(href, sourceFileId) => {
        const target = parseWorkspaceLink(href, sourceFileId);
        if (target && activeTabId)
          setKnowledgePreview({
            fileId: activeTabId,
            href: createWorkspaceLink(target),
            nonce: Date.now(),
          });
      }}
    >
      {content}
    </WorkspaceLinkEditor>,
  );
}
