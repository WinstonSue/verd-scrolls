import { contextBridge, ipcRenderer } from 'electron';
import type {
  ExternalFileBinding,
  IndependentFileRef,
  WorkspaceFileOpenTarget,
} from '@w-sue/verd-board-app';
import type {
  LocalAgentRequest,
  QuickFileKind,
} from '@w-sue/verd-board-app/headless';

// Keep activations until a live workspace view subscribes, including React remounts.
const workspaceFileListeners = new Set<
  (target: WorkspaceFileOpenTarget) => Promise<void>
>();
let handlingWorkspaceFile = false;
const receiveWorkspaceFiles = async () => {
  if (handlingWorkspaceFile || !workspaceFileListeners.size) return;
  handlingWorkspaceFile = true;
  let completed = false;
  try {
    const target: WorkspaceFileOpenTarget | undefined =
      await ipcRenderer.invoke('files:workspace-pending');
    const listener = workspaceFileListeners.values().next().value;
    if (!target || !listener) return;
    let message: string | undefined;
    try {
      await listener(target);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    await ipcRenderer.invoke('files:workspace-result', target.id, message);
    completed = true;
  } catch (error) {
    console.error('Unable to acknowledge the workspace file request', error);
  } finally {
    handlingWorkspaceFile = false;
    if (completed) void receiveWorkspaceFiles();
  }
};
const quickFileListeners = new Set<
  (binding: ExternalFileBinding) => Promise<void>
>();
let handlingQuickFile = false;
let quickFileRequested = false;
const receiveQuickFiles = async () => {
  if (!quickFileListeners.size) return;
  if (handlingQuickFile) {
    quickFileRequested = true;
    return;
  }
  handlingQuickFile = true;
  quickFileRequested = false;
  let completed = false;
  try {
    const target: { id: string; binding: ExternalFileBinding } | undefined =
      await ipcRenderer.invoke('files:quick-pending');
    const listener = quickFileListeners.values().next().value;
    if (!target || !listener) return;
    let message: string | undefined;
    try {
      await listener(target.binding);
    } catch (cause) {
      message = cause instanceof Error ? cause.message : String(cause);
    }
    await ipcRenderer.invoke('files:quick-result', target.id, message);
    completed = true;
  } catch (cause) {
    console.error('Unable to acknowledge the quick file request', cause);
  } finally {
    handlingQuickFile = false;
    if (completed || quickFileRequested) void receiveQuickFiles();
  }
};
const subscribe = <T>(channel: string, listener: (value: T) => void) => {
  const wrapped = (_event: Electron.IpcRendererEvent, value: T) =>
    listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
};
const workspaceCreationListeners = new Set<() => void>();
let workspaceCreationPending = false;
const deliverWorkspaceCreation = () => {
  if (!workspaceCreationPending || !workspaceCreationListeners.size) return;
  workspaceCreationPending = false;
  workspaceCreationListeners.forEach((listener) => listener());
};
const receiveWorkspaceCreation = () => {
  void ipcRenderer
    .invoke('application:take-create-workspace')
    .then((pending: boolean) => {
      if (pending) workspaceCreationPending = true;
      deliverWorkspaceCreation();
    });
};
const shutdownHandlers = new Set<{
  flush(): Promise<void>;
  resume?(): void;
}>();
const resumeShutdown = () => {
  shutdownHandlers.forEach(({ resume }) => resume?.());
};
let pendingShutdown: Promise<void> | undefined;
const flushForShutdown = async () => {
  const results = await Promise.allSettled(
    Array.from(shutdownHandlers, ({ flush }) => Promise.resolve().then(flush)),
  );
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) {
    resumeShutdown();
    throw failure.reason;
  }
};
if (process.isMainFrame) {
  ipcRenderer.on('files:workspace-file', receiveWorkspaceFiles);
  ipcRenderer.on('files:quick-open', receiveQuickFiles);
  ipcRenderer.on('application:create-workspace', receiveWorkspaceCreation);
  ipcRenderer.on('files:resume', resumeShutdown);
  ipcRenderer.on('workspace:flush-request', (_event, requestId: number) => {
    pendingShutdown ??= flushForShutdown().finally(() => {
      pendingShutdown = undefined;
    });
    void pendingShutdown.then(
      () => ipcRenderer.send('workspace:flush-result', { requestId, ok: true }),
      (error) =>
        ipcRenderer.send('workspace:flush-result', {
          requestId,
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        }),
    );
  });
}

if (process.isMainFrame)
  contextBridge.exposeInMainWorld('electronAPI', {
    readBundledPdfAsset: (kind: string, name: string) =>
      ipcRenderer.invoke('pdf:asset', kind, name),
    openExternal: (url: string) => ipcRenderer.invoke('link:external', url),
    whenFullscreenReady: () => ipcRenderer.invoke('window:fullscreen-ready'),
    localAgent: {
      request: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:agent', handle, request),
      openHandoff: (url: string) =>
        ipcRenderer.invoke('workspace-host:agent-open', url),
      chooseExecutable: (provider?: unknown) =>
        ipcRenderer.invoke('workspace-host:agent-choose', provider),
      readSettings: () =>
        ipcRenderer.invoke('workspace-host:agent-settings-read'),
      writeSettings: (patch: unknown) =>
        ipcRenderer.invoke('workspace-host:agent-settings-write', patch),
      listProviderStatuses: () =>
        ipcRenderer.invoke('workspace-host:agent-status-list'),
      testProvider: (provider: unknown) =>
        ipcRenderer.invoke('workspace-host:agent-provider-test', provider),
      readMcpSetup: (handle?: unknown) =>
        ipcRenderer.invoke('workspace-host:agent-mcp-setup', handle),
    },
    onShutdown: (flush: () => Promise<void>, onCancelled?: () => void) => {
      const handler = { flush, resume: onCancelled };
      shutdownHandlers.add(handler);
      if (shutdownHandlers.size === 1)
        ipcRenderer.send('workspace:flush-ready', true);
      return () => {
        if (shutdownHandlers.delete(handler) && !shutdownHandlers.size)
          ipcRenderer.send('workspace:flush-ready', false);
      };
    },
    files: {
      binding: () => ipcRenderer.invoke('files:binding'),
      quickTabs: {
        restore: () => ipcRenderer.invoke('files:quick-tabs'),
        select: (key: string | null) =>
          ipcRenderer.invoke('files:quick-select', key),
        close: (key: string) => ipcRenderer.invoke('files:quick-close', key),
        subscribeOpen: (
          listener: (binding: ExternalFileBinding) => Promise<void>,
        ) => {
          quickFileListeners.add(listener);
          void receiveQuickFiles();
          return () => quickFileListeners.delete(listener);
        },
      },
      agent: {
        request: (key: string, request: LocalAgentRequest) =>
          ipcRenderer.invoke('files:agent', key, request),
        openHandoff: (key: string, url: string) =>
          ipcRenderer.invoke('files:agent-open', key, url),
      },
      product: {
        startup: () => ipcRenderer.invoke('application:startup'),
        workspaceIdle: () => ipcRenderer.invoke('application:workspace-idle'),
        quickFiles: {
          listQuickFiles: (directory: string) =>
            ipcRenderer.invoke('files:list-quick-edit', directory),
          listRecentFiles: () => ipcRenderer.invoke('files:recent'),
          createQuickFile: (kind: QuickFileKind) =>
            ipcRenderer.invoke('files:create', kind),
          revealQuickDirectory: (directory: string) =>
            ipcRenderer.invoke('files:reveal-quick-edit', directory),
          openFile: (ref: IndependentFileRef) =>
            ipcRenderer.invoke('files:open-independent', ref),
          renameFile: (ref: IndependentFileRef, stem: string) =>
            ipcRenderer.invoke('files:rename-independent', ref, stem),
          trashFile: (ref: IndependentFileRef) =>
            ipcRenderer.invoke('files:trash-independent', ref),
          forgetRecentFile: (id: string) =>
            ipcRenderer.invoke('files:forget-recent', id),
          subscribe: (listener: () => void) =>
            subscribe('files:independent-changed', listener),
        },
        onCreateWorkspace: (listener: () => void) => {
          workspaceCreationListeners.add(listener);
          deliverWorkspaceCreation();
          receiveWorkspaceCreation();
          return () => {
            workspaceCreationListeners.delete(listener);
          };
        },
      },
      rename: (stem: string, key?: string) =>
        ipcRenderer.invoke('files:rename', stem, key),
      onRenamed: (listener: (name: string) => void) =>
        subscribe('files:renamed', listener),
      warnings: (key?: string) => ipcRenderer.invoke('files:warnings', key),
      readImage: (href: string, key?: string) =>
        ipcRenderer.invoke('files:image', href, key),
      openLink: (href: string, key?: string) =>
        ipcRenderer.invoke('files:link', href, key),
      setDefaults: () => ipcRenderer.invoke('files:defaults'),
      resolve: (action: string, files: unknown, key?: string) =>
        ipcRenderer.invoke('files:resolve', action, files, key),
      onOpenWorkspaceFile: (
        listener: (target: WorkspaceFileOpenTarget) => Promise<void>,
      ) => {
        workspaceFileListeners.add(listener);
        void receiveWorkspaceFiles();
        return () => {
          workspaceFileListeners.delete(listener);
        };
      },
      host: {
        readSnapshot: (h: unknown) =>
          ipcRenderer.invoke('file-host:snapshot', h),
        readFile: (h: unknown, path: string) =>
          ipcRenderer.invoke('file-host:read-file', h, path),
        readResource: (h: unknown, key: string) =>
          ipcRenderer.invoke('file-host:read-resource', h, key),
        commit: (h: unknown, request: unknown) =>
          ipcRenderer.invoke('file-host:commit', h, request),
        resolveConflict: (h: unknown, request: unknown) =>
          ipcRenderer.invoke('file-host:resolve-conflict', h, request),
        closeWorkspace: (h: unknown) =>
          ipcRenderer.invoke('file-host:close', h),
        subscribe: (h: unknown, listener: (hint: unknown) => void) => {
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const channel = `file-host:change:${id}`;
          const wrapped = (_event: Electron.IpcRendererEvent, hint: unknown) =>
            listener(hint);
          ipcRenderer.on(channel, wrapped);
          ipcRenderer.send('file-host:subscribe', h, id);
          return () => {
            ipcRenderer.removeListener(channel, wrapped);
            ipcRenderer.send('file-host:unsubscribe', h, id);
          };
        },
      },
    },
    storage: {
      keys: () => ipcRenderer.invoke('storage:keys'),
      get: (key: string) => ipcRenderer.invoke('storage:get', key),
      set: (key: string, value: unknown) =>
        ipcRenderer.invoke('storage:set', key, value),
      remove: (key: string) => ipcRenderer.invoke('storage:remove', key),
      clear: () => ipcRenderer.invoke('storage:clear'),
      reset: (record: Record<string, unknown>) =>
        ipcRenderer.invoke('storage:reset', record),
    },
    presence: (h: unknown, req: unknown) =>
      ipcRenderer.invoke('workspace-host:presence', h, req),
    remoteDraft: (h: unknown, writes: unknown) =>
      ipcRenderer.invoke('workspace-host:draft', h, writes),
    sharing: (cmd: unknown) =>
      ipcRenderer.invoke('workspace-host:sharing', cmd),
    workspaceHost: {
      readWorkspaceLocation: (h: unknown) =>
        ipcRenderer.invoke('workspace-host:location', h),
      revealWorkspaceLocation: (h: unknown) =>
        ipcRenderer.invoke('workspace-host:reveal-location', h),
      readBuiltinUpdate: (h: unknown) =>
        ipcRenderer.invoke('workspace-host:builtin-info', h),
      updateBuiltinWorkspace: (
        h: unknown,
        id: string,
        options?: { backup: boolean },
      ) => ipcRenderer.invoke('workspace-host:builtin-update', h, id, options),
      revealBuiltinBackups: (h: unknown) =>
        ipcRenderer.invoke('workspace-host:builtin-backups', h),
      readGlobalConfig: () =>
        ipcRenderer.invoke('workspace-host:read-global-config'),
      writeGlobalConfig: (
        value: Record<string, unknown>,
        expectedVersion: number,
      ) =>
        ipcRenderer.invoke(
          'workspace-host:write-global-config',
          value,
          expectedVersion,
        ),
      openWorkspace: (request: unknown) =>
        ipcRenderer.invoke('workspace-host:open', request),
      activateWorkspace: (handle: unknown) =>
        ipcRenderer.invoke('workspace-host:activate', handle),
      pickWorkspaceParent: () =>
        ipcRenderer.invoke('workspace-host:pick-parent'),
      createWorkspace: (request: { name: string; parentPath?: string }) =>
        ipcRenderer.invoke('workspace-host:create', request),
      updateWorkspaceHistory: (request: {
        id: string;
        pinned?: boolean;
        remove?: boolean;
      }) => ipcRenderer.invoke('workspace-host:update-history', request),
      listWorkspaceHistory: () => ipcRenderer.invoke('workspace-host:history'),
      readSnapshot: (handle: unknown) =>
        ipcRenderer.invoke('workspace-host:snapshot', handle),
      editLock: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:edit-lock', handle, request),
      initializeAgent: (handle: unknown) =>
        ipcRenderer.invoke('workspace-host:initialize-agent', handle),
      readFile: (handle: unknown, path: string) =>
        ipcRenderer.invoke('workspace-host:read-file', handle, path),
      readResource: (handle: unknown, key: string) =>
        ipcRenderer.invoke('workspace-host:read-resource', handle, key),
      openResourceExternal: (handle: unknown, path: string) =>
        ipcRenderer.invoke('workspace-host:open-resource', handle, path),
      commit: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:commit', handle, request),
      versions: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:versions', handle, request),
      git: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:git', handle, request),
      resolveConflict: (handle: unknown, request: unknown) =>
        ipcRenderer.invoke('workspace-host:resolve-conflict', handle, request),
      closeWorkspace: (handle: unknown) =>
        ipcRenderer.invoke('workspace-host:close', handle),
      subscribe: (
        handle: { key: string },
        listener: (hint: unknown) => void,
      ) => {
        const subId = `sub-${Math.random().toString(36).slice(2)}-${Date.now()}`;
        const channel = `workspace-host:change:${subId}`;
        const wrapped = (_event: Electron.IpcRendererEvent, hint: unknown) =>
          listener(hint);
        ipcRenderer.on(channel, wrapped);
        ipcRenderer.send('workspace-host:subscribe', handle, subId);
        return () => {
          ipcRenderer.send('workspace-host:unsubscribe', handle, subId);
          ipcRenderer.removeListener(channel, wrapped);
        };
      },
    },
  });
