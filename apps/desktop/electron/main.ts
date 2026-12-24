import { createSharing, type SharingCommand } from './sharing';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createExternalFileHost } from './external-file-host';
import { createQuickEditFile, quickEditDirectory } from './quick-edit';
import {
  independentFileIdentity,
  listQuickFiles,
  resolveQuickPath,
} from '@w-sue/verd-board-app/node';
import type {
  IndependentFileRef,
  WorkspaceFileOpenTarget,
} from '@w-sue/verd-board-app';
import { createRecentIndependentFiles } from './recent-independent-files';
import {
  launchFiles,
  supportedDesktopFile,
  setDefaultFileApplications,
} from './file-associations';
import type {
  AgentProviderId,
  AgentProvidersSettingsPatch,
  CliAgentProviderId,
  LocalAgentRequest,
  QuickFileKind,
  WorkspaceFile,
} from '@w-sue/verd-board-app/headless';
import {
  agentProviderLabel,
  isAgentProviderId,
  isCliAgentProviderId,
} from '@w-sue/verd-board-app/headless';
import {
  createFileSecretStore,
  createGlobalConfigAgentSettingsStore,
  createLocalAgentRunner,
  createWorkspaceEditClientBindings,
  withWorkspaceLock,
  type NativeSnapshot,
} from '@w-sue/verd-board-agent/node';
import { realpath, stat } from 'node:fs/promises';
import {
  normalizeWorkspacePath,
  isCanvasPath,
  isMarkdownPath,
  isWorkspaceContentPath,
  quickDiagramKinds,
  workspaceFileDisplayName,
} from '@w-sue/verd-board-app/headless';
import { createBuiltinWorkspaceUpdater } from './builtin-workspace-update';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  session,
  shell,
  Tray,
} from 'electron';
import * as path from 'path';
import { configureApplicationIdentity } from './application-identity';
import {
  contentSecurityPolicy,
  shouldAttachContentSecurityPolicy,
} from './content-security-policy';
import { createFullscreenTransition } from './fullscreen-transition';
import { resolveStoragePath, STORAGE_FILE } from './migrate-storage';
import { createShutdownCoordinator } from './shutdown';
import {
  archiveAndReplaceStorage,
  clearStorage,
  createSerialQueue,
  getStorageValue,
  listStorageKeys,
  removeStorageValue,
  setStorageValue,
} from './storage-file';
import {
  createFsWorkspaceHost,
  deployAgentResources,
} from './workspace-host-fs';
import { createDesktopWorkspaceManager } from './workspace-startup';

const packageRoot = app.isPackaged
  ? app.getAppPath()
  : path.resolve(__dirname, '..');
const packageMetadata = JSON.parse(
  readFileSync(path.join(packageRoot, 'package.json'), 'utf8'),
) as { version: string; verdboardPackageChannel?: string };
const testPackage =
  app.isPackaged && packageMetadata.verdboardPackageChannel === 'test';
const canSetDefaultApplications = app.isPackaged && !testPackage;
const { legacyUserDataRoot } = configureApplicationIdentity(
  app,
  process.env,
  testPackage,
);
const interactiveDev =
  !app.isPackaged && process.env['VERDBOARD_INTERACTIVE_DEV'] === '1';
if (interactiveDev || app.isPackaged) {
  if (!app.requestSingleInstanceLock()) {
    if (interactiveDev)
      console.error('[VerdBoard Dev] 该开发数据目录已有实例，请先退出原实例。');
    process.exit(0);
  }

  // A stopped or crashed Vite owner closes the inherited IPC channel.
  // Use the regular quit path so the renderer can flush pending edits.
  if (interactiveDev && process.connected)
    process.once('disconnect', () => app.quit());
}
const iconName = !app.isPackaged
  ? 'icon-dev.png'
  : testPackage
    ? 'icon-test.png'
    : 'icon.png';
const applicationIcon = path.join(__dirname, '../build', iconName);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | undefined;
let pendingCreateWorkspace = false;
type ExternalHost = Awaited<ReturnType<typeof createExternalFileHost>>;
const quickTabSources: string[] = [];
let activeQuickSource: string | null = null;
interface WindowRecord {
  id: number;
  window: BrowserWindow;
  external?: ExternalHost;
  quickFiles: Map<string, ExternalHost>;
  fileSubscriptions: Map<string, { key: string; unsubscribe(): void }>;
  rendererGeneration: number;
  handles: Set<string>;
  activeHandle?: string;
  pendingWorkspaceFile?: {
    target: WorkspaceFileOpenTarget;
    finish(message?: string): void;
  };
  pendingQuickFile?: {
    id: string;
    source: string;
    finish(message?: string): void;
  };
  closeAfterFlush?: boolean;
  renaming?: Promise<string>;
  initialWorkspace?: Promise<void>;
  completeWorkspaceOpen?(): void;
  fullscreenReady(): Promise<void>;
  ready: boolean;
  pendingQuit?: {
    id: number;
    purpose: 'quit' | 'pause';
    complete(ok: boolean, message?: string): void;
  };
}
const windows = new Map<number, WindowRecord>();
const workspaceEditClients = createWorkspaceEditClientBindings();
const workspaceEditScope = (senderId: number, handleKey: string) =>
  JSON.stringify([senderId, handleKey]);
const agentHandoffs = new Map<number, { key: string; url: string }>();
let codexExecutable: string | undefined;
const codexSettingsPath = () =>
  path.join(app.getPath('userData'), 'codex-executable.json');
const agentSecretsPath = () =>
  path.join(app.getPath('userData'), 'agent-secrets.json');
const canUseSafeStorage = () =>
  Boolean(
    safeStorage &&
    typeof safeStorage.isEncryptionAvailable === 'function' &&
    safeStorage.isEncryptionAvailable(),
  );
const agentSecretStore = createFileSecretStore(agentSecretsPath(), {
  encrypt: (plaintext) => {
    if (!canUseSafeStorage())
      throw new Error('AGENT_SECRET_ENCRYPTION_UNAVAILABLE');
    return safeStorage.encryptString(plaintext).toString('base64');
  },
  decrypt: (ciphertext) => {
    if (!canUseSafeStorage())
      throw new Error('AGENT_SECRET_DECRYPTION_UNAVAILABLE');
    return safeStorage.decryptString(Buffer.from(ciphertext, 'base64'));
  },
  requireEncryption: true,
});
const agentSettingsStore = createGlobalConfigAgentSettingsStore({
  readGlobalConfig: async () =>
    (await workspaceHost.readGlobalConfig())?.value ?? {},
  writeGlobalConfig: async (value) => {
    const current = await workspaceHost.readGlobalConfig();
    await workspaceHost.writeGlobalConfig(value, current?.version);
  },
  secretStore: agentSecretStore,
  legacyCodexExecutablePath: codexSettingsPath,
  legacyCodexExecutable: () =>
    codexExecutable ?? process.env['VERDBOARD_CODEX_PATH'],
});
const codex = createLocalAgentRunner({
  settingsStore: agentSettingsStore,
  secretStore: agentSecretStore,
  executable: () => codexExecutable ?? process.env['VERDBOARD_CODEX_PATH'],
});
const codexScope = (windowId: number, key: string) => windowId + ':' + key;
const pendingFiles: string[] = [];
let fileQueue: Promise<unknown> = Promise.resolve();
let allowQuit = false;
let quitSequence = -1;
const focusWindow = (window: BrowserWindow) => {
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
};

let quitting = false;
app.on('before-quit', (event) => {
  if (allowQuit) return;
  const records = [...windows.values()];
  event.preventDefault();
  if (quitting || records.some((record) => record.pendingQuit)) return;
  quitting = true;
  void Promise.all(
    records.map(async (record) => {
      try {
        await record.renaming;
      } catch (cause) {
        return String(cause);
      }
      if (record.ready && !record.window.isDestroyed()) {
        return new Promise<string | null>((resolve) => {
          const id = quitSequence--;
          record.pendingQuit = {
            id,
            purpose: 'quit',
            complete(ok, message) {
              record.pendingQuit = undefined;
              resolve(ok ? null : message || '文件保存失败');
            },
          };
          record.window.webContents.send('workspace:flush-request', id);
        });
      }
      return null;
    }),
  ).then(async (results) => {
    const failures = results.filter((result) => result !== null);
    if (failures.length) {
      quitting = false;
      for (const record of windows.values())
        record.window.webContents.send('files:resume');
      await dialog.showMessageBox({
        type: 'error',
        title: '保存失败',
        message: '仍有文件尚未保存，窗口保持打开。',
        detail: failures.join('\n'),
      });
    } else {
      await codex.close();
      allowQuit = true;
      app.quit();
    }
  });
});
let storagePath: string;
const enqueueStorageWrite = createSerialQueue();

/**
 * File-per-workspace host shared by every window; the renderer only ever
 * holds opaque handle keys and workspace-relative paths.
 */
const defaultWorkspaceRoot = () =>
  path.join(app.getPath('userData'), 'workspaces', 'default');
const quickEditRoot = () =>
  process.env['VERDBOARD_QUICK_EDIT_PATH']
    ? path.resolve(process.env['VERDBOARD_QUICK_EDIT_PATH'])
    : quickEditDirectory(app.getPath('userData'), interactiveDev);
const pickWorkspaceDirectory = async (title = '导入工作区') => {
  const options: Electron.OpenDialogOptions = {
    properties: ['openDirectory', 'createDirectory'],
    title,
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
};
let agentResources: Promise<string> | undefined;
const workspaceHost = createFsWorkspaceHost({
  defaultRoot: defaultWorkspaceRoot,
  resolveReadonly: (root): Promise<boolean> =>
    builtinUpdater.resolveReadonly(root),
  globalConfigPath: () =>
    path.join(app.getPath('userData'), 'verdboard-global-config.json'),
  pickDirectory: pickWorkspaceDirectory,
  sharedResources: () => {
    agentResources ??= deployAgentResources(
      app.isPackaged
        ? path.join(process.resourcesPath, 'agent-tools')
        : (process.env['VERD_AGENT_RESOURCES'] ??
            path.resolve(
              __dirname,
              `../build/agent-resources/${process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux'}-${process.arch}`,
            )),
      path.join(app.getPath('userData'), 'agent-resources'),
    ).catch((error) => {
      agentResources = undefined;
      throw error;
    });
    return agentResources;
  },
});
const sharing = createSharing(
  workspaceHost,
  path.join(app.getPath('userData'), 'desktop-sharing'),
  {
    approve: async (name, workspace, editable) =>
      (
        await dialog.showMessageBox({
          type: 'question',
          buttons: ['拒绝', '允许'],
          defaultId: 0,
          cancelId: 0,
          message: '允许这台电脑访问工作区？',
          detail: [
            name,
            workspace,
            editable ? '可以查看和编辑' : '仅查看',
          ].join(' · '),
        })
      ).response === 1,
    encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
    decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
    exportDraft: async (req) => {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
        title: '导出草稿到新文件夹',
      });
      if (result.canceled) return;
      const folder = await fs.mkdtemp(
        path.join(result.filePaths[0], 'VerdBoard-'),
      );
      for (const op of [...(req.writes ?? []), ...(req.resourceWrites ?? [])]) {
        const dest = path.join(folder, normalizeWorkspacePath(op.path));
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, op.content, { flag: 'wx' });
      }
      await fs.writeFile(
        path.join(folder, 'transaction.json'),
        JSON.stringify(req),
        { flag: 'wx' },
      );
      await shell.openPath(folder);
    },
  },
);
app.on('will-quit', () => sharing.stop());
const patternWorkspaceRoot = () =>
  path.join(app.getPath('userData'), 'workspaces', 'agent-patterns');

const contentSource = (kind: 'project' | 'agent-patterns') =>
  kind === 'project' &&
  !app.isPackaged &&
  process.env['VERDBOARD_BUILTIN_WORKSPACE_PATH']
    ? path.resolve(process.env['VERDBOARD_BUILTIN_WORKSPACE_PATH'])
    : app.isPackaged
      ? path.join(
          process.resourcesPath,
          kind === 'project' ? 'workspace' : kind,
        )
      : path.resolve(
          __dirname,
          kind === 'project'
            ? '../../../workspace'
            : '../../../packages/agent/patterns/workspace',
        );
const productVersion = packageMetadata.version;
const separateBuiltinProjectRoot = () =>
  path.join(app.getPath('userData'), 'workspaces', 'system-introduction');
let builtinProjectLocation: Promise<string> | undefined;
const builtinProjectRoot = () =>
  (builtinProjectLocation ??= (async () => {
    const fallback = defaultWorkspaceRoot();
    const separate = separateBuiltinProjectRoot();
    if (
      await stat(separate).then(
        (entry) => entry.isDirectory(),
        () => false,
      )
    )
      return separate;
    const readValue = (relative: string) =>
      fs
        .readFile(path.join(fallback, relative), 'utf8')
        .then(JSON.parse, (error) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
    if ((await readValue('.verdscrolls/instance.json'))?.kind === 'project')
      return fallback;
    const config =
      (await readValue('.verdscrolls/config.json')) ??
      (await readValue('.verdboard/config.json'));
    const entryIds = config?.value?.project?.entryDocumentIds;
    if (
      config?.value?.migratedFromLegacy === true ||
      (config?.value?.workspaceInitialized === true &&
        !(Array.isArray(entryIds) && entryIds.includes('project-doc:README')))
    )
      return separate;
    if (
      !app.isPackaged &&
      process.env['VERDBOARD_WORKSPACE_PATH'] &&
      (await realpath(process.env['VERDBOARD_WORKSPACE_PATH']).catch(() =>
        path.resolve(process.env['VERDBOARD_WORKSPACE_PATH']!),
      )) === (await realpath(fallback).catch(() => path.resolve(fallback)))
    )
      return separate;
    if (
      !config?.value?.workspaceInitialized &&
      (await listStorageKeys(storagePath)).some(
        (key) => key !== 'legacy_workspace_backup',
      ) &&
      (
        await fs.readdir(fallback).catch((error) => {
          if (error.code === 'ENOENT') return [];
          throw error;
        })
      ).every(
        (name) =>
          name === '.verdscrolls' ||
          name === '.verdboard' ||
          name === 'AGENTS.md',
      )
    )
      return separate;
    return fallback;
  })().catch((error) => {
    builtinProjectLocation = undefined;
    throw error;
  }));
const builtinUpdater = createBuiltinWorkspaceUpdater({
  host: workspaceHost,
  userData: () => app.getPath('userData'),
  appVersion: () => productVersion,
  source: contentSource,
  projectRoot: builtinProjectRoot,
  readonly: true,
  registerBackup: (root): Promise<void> =>
    workspaceManager.rememberBackup(root),
});

const workspaceManager = createDesktopWorkspaceManager({
  patternRoot: patternWorkspaceRoot,
  managedBuiltins: builtinUpdater,
  host: workspaceHost,
  defaultRoot: defaultWorkspaceRoot,
  builtinSource: () =>
    !app.isPackaged && process.env['VERDBOARD_BUILTIN_WORKSPACE_PATH']
      ? path.resolve(process.env['VERDBOARD_BUILTIN_WORKSPACE_PATH'])
      : app.isPackaged
        ? path.join(process.resourcesPath, 'workspace')
        : path.resolve(__dirname, '../../../workspace'),
  legacyStorage: () => storagePath,
  legacyUserDataRoot,
  appVersion: () => productVersion,
  explicitRoot: process.env['VERDBOARD_WORKSPACE_PATH'],
  pickDirectory: (purpose) =>
    pickWorkspaceDirectory(purpose === 'create' ? '选择父目录' : '导入工作区'),
});

function trustedSender(
  event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent,
) {
  const record = windows.get(event.sender.id);
  return !!record && event.senderFrame === record.window.webContents.mainFrame;
}
const handleTrusted: typeof ipcMain.handle = (channel, listener) =>
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trustedSender(event)) throw new Error('Untrusted IPC frame');
    const record = windows.get(event.sender.id)!;
    if (record.external && channel.startsWith('storage:'))
      throw new Error(
        'External windows cannot access legacy workspace storage',
      );
    if (channel.startsWith('workspace-host:')) {
      if (record.external)
        throw new Error('External windows cannot access workspace hosts');
      const handle = args[0] as { key?: string } | undefined;
      if (handle?.key && !record.handles.has(handle.key))
        throw new Error('Workspace handle not issued to this window');
    }
    let result;
    try {
      const key = args[0]?.key;
      const remote =
        channel.startsWith('workspace-host:') &&
        typeof key === 'string' &&
        key.startsWith('remote:');
      result = remote
        ? await sharing.remote(
            channel.slice('workspace-host:'.length),
            key,
            args[1],
          )
        : await listener(event, ...args);
      if (
        remote &&
        channel === 'workspace-host:close' &&
        record.activeHandle === key
      )
        record.activeHandle = undefined;
    } catch (error) {
      if (channel === 'workspace-host:open') record.completeWorkspaceOpen?.();
      throw error;
    }
    if (channel === 'workspace-host:activate')
      record.activeHandle = (args[0] as { key: string }).key;
    if (channel === 'workspace-host:close')
      record.handles.delete((args[0] as { key: string }).key);
    if (
      channel.startsWith('workspace-host:') &&
      result &&
      typeof result === 'object' &&
      'key' in result
    )
      record.handles.add(String(result.key));
    if (channel === 'workspace-host:open') {
      if (result && typeof result === 'object' && 'key' in result)
        record.activeHandle ??= String(result.key);
      record.completeWorkspaceOpen?.();
    }
    return result;
  });

const workspaceSubscriptions = new Map<number, Map<string, () => void>>();

async function configureDefaultApplications() {
  if (!canSetDefaultApplications)
    throw new Error('请在已安装的正式应用中设置默认打开方式');
  await setDefaultFileApplications({
    platform: process.platform,
    executable: process.execPath,
    resources: process.resourcesPath,
    home: app.getPath('home'),
    openSettings: (url) => shell.openExternal(url),
  });
}

async function promptDefaultApplications() {
  if (!canSetDefaultApplications) return;
  const marker = path.join(app.getPath('userData'), 'file-associations.json');
  try {
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(marker, JSON.stringify({ prompted: true }), {
      flag: 'wx',
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return;
    console.error('Unable to record file association prompt', error);
    return;
  }
  const result = await dialog.showMessageBox({
    type: 'question',
    title: '默认打开方式',
    message: '使用 VerdBoard 打开 Markdown 和 .verd 画布文件？',
    detail: '系统可能要求你确认默认应用。也可以稍后在设置或文件窗口中设置。',
    buttons: ['设置默认打开方式', '暂不设置'],
    defaultId: 0,
    cancelId: 1,
  });
  if (result.response === 0) {
    try {
      await configureDefaultApplications();
    } catch (error) {
      await dialog.showMessageBox({
        type: 'error',
        message: '未能设置默认打开方式',
        detail: String(error),
      });
    }
  }
}

function relativeChild(root: string, filename: string) {
  const relative = path.relative(root, filename);
  return relative &&
    relative !== '..' &&
    !relative.startsWith('..' + path.sep) &&
    !path.isAbsolute(relative)
    ? relative.split(path.sep).join('/')
    : null;
}

const recentFiles = createRecentIndependentFiles(() => app.getPath('userData'));
const externalStateRoot = () =>
  path.join(app.getPath('userData'), 'external-files');

function notifyIndependentFiles() {
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.webContents.send('files:independent-changed');
}

async function isQuickFile(source: string) {
  const root = await realpath(quickEditRoot()).catch(() => null);
  return !!root && !!relativeChild(root, source);
}

async function findCanvasWorkspace(source: string) {
  if (
    (!isCanvasPath(source) && !isMarkdownPath(source)) ||
    (await isQuickFile(source))
  )
    return null;
  const record = mainWindow && windows.get(mainWindow.webContents.id);
  if (record?.initialWorkspace) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        record.initialWorkspace,
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(
            () => reject(new Error('工作区仍在启动，请稍后重试打开文件')),
            30_000,
          ).unref();
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
  const root =
    record?.activeHandle &&
    workspaceHost.workspaces.get(record.activeHandle)?.root;
  const owner = await workspaceManager.findFileOwner(source, root || undefined);
  if (owner && isMarkdownPath(source) && !isWorkspaceContentPath(owner.path))
    return null;
  return owner;
}

function enqueueFileOperation<T>(task: () => T | Promise<T>): Promise<T> {
  const result = fileQueue.then(task, task);
  fileQueue = result.catch(() => {});
  return result;
}

function independentEditor(source: string) {
  for (const record of windows.values()) {
    if (record.external?.source === source)
      return { record, host: record.external, quick: false };
    for (const host of record.quickFiles.values()) {
      if (host.source === source) return { record, host, quick: true };
    }
  }
  return undefined;
}

function releaseFileSubscriptions(record: WindowRecord, key?: string) {
  for (const [id, subscription] of record.fileSubscriptions) {
    if (key !== undefined && subscription.key !== key) continue;
    subscription.unsubscribe();
    record.fileSubscriptions.delete(id);
  }
}

function releaseQuickBinding(record: WindowRecord, key: string) {
  record.quickFiles.delete(key);
  releaseFileSubscriptions(record, key);
  const id = record.id;
  if (agentHandoffs.get(id)?.key === key) agentHandoffs.delete(id);
  void codex.release(codexScope(id, key));
}

async function bindQuickFile(record: WindowRecord, source: string) {
  const existing = independentEditor(source);
  if (existing?.record === record && existing.quick) return existing.host;
  if (existing) throw new Error('文件已在另一个编辑器中打开');
  const generation = record.rendererGeneration;
  const root = await realpath(quickEditRoot());
  const relative = relativeChild(root, source);
  if (!relative || (await resolveQuickPath(root, relative)) !== source)
    throw new Error('文件不在快速创建目录内');
  await builtinUpdater.assertWritableLocation(source);
  const host = await createExternalFileHost(source, externalStateRoot(), root);
  if (
    quitting ||
    record.window.isDestroyed() ||
    record.rendererGeneration !== generation
  )
    throw new Error('主窗口暂时无法打开文件');
  // Restoration and a native open can resolve the same source concurrently.
  const current = independentEditor(source);
  if (current?.record === record && current.quick) return current.host;
  if (current) throw new Error('文件已在另一个编辑器中打开');
  record.quickFiles.set(host.binding.handle.key, host);
  return host;
}

async function openQuickFile(source: string) {
  const main = openPrimaryWindow();
  if (!main) throw new Error('应用正在退出');
  const record = windows.get(main.webContents.id)!;
  await new Promise<void>((resolve, reject) => {
    const id = `quick-file-${--quitSequence}`;
    const timeout = setTimeout(
      () => record.pendingQuickFile?.finish('主窗口未能打开快速创建文件'),
      60_000,
    ).unref();
    record.pendingQuickFile = {
      id,
      source,
      finish(message) {
        clearTimeout(timeout);
        record.pendingQuickFile = undefined;
        if (!message) return resolve();
        const editor = independentEditor(source);
        if (
          editor?.quick &&
          editor.record === record &&
          !quickTabSources.includes(source)
        )
          releaseQuickBinding(record, editor.host.binding.handle.key);
        reject(new Error(message));
      },
    };
    main.webContents.send('files:quick-open');
  });
}

async function openWorkspaceFile(target: Omit<WorkspaceFileOpenTarget, 'id'>) {
  const main = openPrimaryWindow();
  if (!main) throw new Error('应用正在退出');
  const record = windows.get(main.webContents.id)!;
  await new Promise<void>((resolve, reject) => {
    const id = `workspace-file-${--quitSequence}`;
    const timeout = setTimeout(
      () => record.pendingWorkspaceFile?.finish('主窗口未能打开所选画布'),
      60_000,
    ).unref();
    record.pendingWorkspaceFile = {
      target: { ...target, id },
      finish(message) {
        clearTimeout(timeout);
        record.pendingWorkspaceFile = undefined;
        if (message) reject(new Error(message));
        else resolve();
      },
    };
    main.webContents.send('files:workspace-file');
  });
}

function openDesktopFiles(paths: string[], fallback = false, report = true) {
  return enqueueFileOperation(async () => {
    const failures: string[] = [];
    for (const input of paths) {
      try {
        if (!supportedDesktopFile(input)) throw new Error('不支持的文件类型');
        const source = await realpath(input);
        await independentFileIdentity(source);
        if (await isQuickFile(source)) {
          await openQuickFile(source);
          continue;
        }
        const owner = await findCanvasWorkspace(source);
        if (owner) {
          await openWorkspaceFile({
            path: owner.path,
            workspace: owner.request,
          });
          continue;
        }
        await builtinUpdater.assertWritableLocation(source);
        const existing = independentEditor(source);
        if (existing) focusWindow(existing.record.window);
        else
          createWindow(
            await createExternalFileHost(source, externalStateRoot()),
          );
        await recentFiles.remember(source);
        notifyIndependentFiles();
      } catch (error) {
        failures.push(`${path.basename(input)}: ${String(error)}`);
      }
    }
    if (fallback && !windows.size) openPrimaryWindow();
    if (failures.length) {
      if (!report) throw new Error(failures.join('\n'));
      void dialog
        .showMessageBox({
          type: 'error',
          title: '打开文件失败',
          message: '部分文件未能打开，其他文件已继续处理。',
          detail: failures.join('\n'),
        })
        .catch((error) => console.error('Unable to show file errors', error));
    }
  });
}

async function pauseExternalWindow(record: WindowRecord) {
  if (!record.ready || record.pendingQuit || record.renaming || quitting)
    throw new Error('编辑器正在处理另一项操作，请稍后重试');
  await new Promise<void>((resolve, reject) => {
    const id = quitSequence--;
    const timeout = setTimeout(
      () => record.pendingQuit?.complete(false, '等待文件保存超时'),
      15_000,
    ).unref();
    record.pendingQuit = {
      id,
      purpose: 'pause',
      complete(ok, message) {
        clearTimeout(timeout);
        record.pendingQuit = undefined;
        if (ok) resolve();
        else {
          if (!record.window.isDestroyed())
            record.window.webContents.send('files:resume');
          reject(new Error(message ?? '文件未能保存'));
        }
      },
    };
    record.window.webContents.send('workspace:flush-request', id);
  });
}

async function handOffWorkspaceFiles(root: string) {
  const canonical = await realpath(root);
  const owned = (
    await Promise.all(
      [...windows.values()].map(async (record) => {
        const source = record.external?.source;
        if (
          !source ||
          (!isCanvasPath(source) && !isMarkdownPath(source)) ||
          !relativeChild(canonical, source)
        )
          return null;
        if (await isQuickFile(source)) return null;
        const owner = await workspaceManager.findFileOwner(source, canonical);
        if (
          owner &&
          isMarkdownPath(source) &&
          !isWorkspaceContentPath(owner.path)
        )
          return null;
        return owner?.root === canonical ? record : null;
      }),
    )
  ).filter((record) => record !== null);
  const results = await Promise.allSettled(owned.map(pauseExternalWindow));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure) {
    results.forEach((result, index) => {
      if (result.status === 'fulfilled' && !owned[index].window.isDestroyed())
        owned[index].window.webContents.send('files:resume');
    });
    throw failure.reason;
  }
  for (const record of owned) {
    record.closeAfterFlush = true;
    record.window.close();
  }
}

async function resolveIndependentFile(ref: IndependentFileRef) {
  const source =
    ref?.kind === 'directory-entry'
      ? await resolveQuickPath(quickEditRoot(), ref.path)
      : ref?.kind === 'recent'
        ? await recentFiles.resolve(ref.id)
        : undefined;
  if (!source || !supportedDesktopFile(source))
    throw new Error('不支持的文件类型');
  if ((await realpath(source)) !== source)
    throw new Error('文件位置已变化，请重新打开');
  await independentFileIdentity(source);
  await builtinUpdater.assertWritableLocation(source);
  if (await findCanvasWorkspace(source))
    throw new Error('该文件已属于工作区，请在工作区操作');
  return source;
}

function updateExternalWindowTitle(record: WindowRecord) {
  const name = record.external?.binding.displayName;
  const title = name && workspaceFileDisplayName(name);
  if (title) record.window.setTitle(app.isPackaged ? title : `[DEV] ${title}`);
}

async function renameIndependentFile(
  source: string,
  stem: string,
  paused?: WindowRecord,
  key?: string,
) {
  const editor = independentEditor(source);
  const record = editor?.record;
  if (
    editor?.quick &&
    (record !== paused || key !== editor.host.binding.handle.key)
  )
    throw new Error('请在已打开的文件标签内重命名文件');
  const external =
    editor?.host ?? (await createExternalFileHost(source, externalStateRoot()));
  const editorQuitFlush =
    record && record === paused && record.pendingQuit?.purpose === 'quit';
  if (
    record?.closeAfterFlush ||
    record?.renaming ||
    ((record?.pendingQuit || quitting) && !editorQuitFlush)
  )
    throw new Error('编辑器正在处理另一项操作，请稍后重试');
  if (record && record !== paused) await pauseExternalWindow(record);
  const rename = (async () => {
    if (external.source !== source)
      throw new Error('文件位置已变化，请重新打开');
    const name = await external.rename(stem);
    const tabIndex = quickTabSources.indexOf(source);
    if (tabIndex >= 0) quickTabSources[tabIndex] = external.source;
    if (activeQuickSource === source) activeQuickSource = external.source;
    if (record?.external) {
      updateExternalWindowTitle(record);
      record.window.webContents.send('files:renamed', name);
    }
    await recentFiles.rename(source, external.source).catch(console.error);
    notifyIndependentFiles();
    return name;
  })();
  if (record) record.renaming = rename;
  try {
    return await rename;
  } finally {
    if (record) {
      record.renaming = undefined;
      if (record !== paused && !record.window.isDestroyed())
        record.window.webContents.send('files:resume');
    }
  }
}

let openFilePicker: Promise<void> | undefined;

function pickDesktopFiles(window?: Electron.BaseWindow) {
  if (openFilePicker) return openFilePicker;
  const pick = async () => {
    const options: Electron.OpenDialogOptions = {
      title: '打开文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Markdown / VerdBoard',
          // The native picker filters by the final extension of legacy .verd.json files.
          extensions: ['md', 'markdown', 'verd', 'json'],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    };
    const parent = window ?? BrowserWindow.getFocusedWindow();
    const result = await (parent && !parent.isDestroyed()
      ? dialog.showOpenDialog(parent, options)
      : dialog.showOpenDialog(options));
    if (!result.canceled && result.filePaths.length)
      await openDesktopFiles(result.filePaths);
  };
  openFilePicker = pick().finally(() => {
    openFilePicker = undefined;
  });
  return openFilePicker;
}

function requestOpenFiles(window?: Electron.BaseWindow) {
  void pickDesktopFiles(window).catch((error) => {
    console.error('打开文件失败', error);
    dialog.showErrorBox('打开文件失败', String(error));
  });
}

async function createDesktopFile(kind: unknown) {
  if (
    kind !== 'document' &&
    !quickDiagramKinds.some((entry) => entry.kind === kind)
  )
    throw new Error('不支持的新建文件类型');
  await builtinUpdater.assertWritableLocation(quickEditRoot());
  const filename = await createQuickEditFile(
    quickEditRoot(),
    kind as QuickFileKind,
  );
  notifyIndependentFiles();
  await openDesktopFiles([filename], false, false);
  return path.basename(filename);
}

async function revealQuickEditDirectory(relative = '') {
  if (relative === '') {
    await builtinUpdater.assertWritableLocation(quickEditRoot());
    await fs.mkdir(quickEditRoot(), { recursive: true });
  }
  const directory = await resolveQuickPath(quickEditRoot(), relative);
  if (!(await stat(directory)).isDirectory()) throw new Error('请选择文件夹');
  const error = await shell.openPath(directory);
  if (error) throw new Error(error);
}

function openPrimaryWindow() {
  if (quitting) return;
  if (mainWindow) focusWindow(mainWindow);
  else createWindow();
  return mainWindow;
}

function requestWorkspaceCreation() {
  if (quitting) return;
  pendingCreateWorkspace = true;
  openPrimaryWindow();
  const window = mainWindow;
  window?.webContents.send('application:create-workspace');
}

function installTray() {
  const create = (kind: QuickFileKind) => () => {
    if (!quitting)
      void createDesktopFile(kind).catch((error) => {
        dialog.showErrorBox('新建失败', String(error));
      });
  };
  try {
    const macOS = process.platform === 'darwin';
    const image = macOS
      ? nativeImage.createFromPath(
          path.join(
            __dirname,
            app.isPackaged
              ? '../build/trayTemplate.png'
              : '../build/trayDev.png',
          ),
        )
      : nativeImage
          .createFromPath(applicationIcon)
          .resize({ width: 18, height: 18 });
    if (macOS && app.isPackaged) image.setTemplateImage(true);
    tray = new Tray(image);
    tray.setToolTip(interactiveDev ? 'VerdScrolls [DEV]' : 'VerdScrolls');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          id: 'tray-new-document',
          label: '新建文档',
          click: create('document'),
        },
        {
          id: 'tray-new-diagram',
          label: '新建图',
          submenu: quickDiagramKinds.map(({ kind, zh }) => ({
            id: `tray-${kind}`,
            label: zh,
            click: create(kind),
          })),
        },
        {
          id: 'tray-new-workspace',
          label: '新建工作区',
          click: requestWorkspaceCreation,
        },
        { type: 'separator' },
        {
          id: 'tray-open',
          label: '打开 VerdScrolls',
          click: openPrimaryWindow,
        },
        { id: 'tray-quit', label: 'Quit VerdScrolls', click: () => app.quit() },
      ]),
    );
  } catch (error) {
    tray?.destroy();
    tray = undefined;
    console.error('Unable to create application tray', error);
  }
}

function installFileMenu() {
  const run =
    (
      title: string,
      action: (window: Electron.BaseWindow | undefined) => Promise<unknown>,
    ): NonNullable<Electron.MenuItemConstructorOptions['click']> =>
    (_item, window) => {
      void action(window).catch((error) => {
        console.error(title, error);
        dialog.showErrorBox(title, String(error));
      });
    };
  const macOS = process.platform === 'darwin';
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(macOS ? [{ role: 'appMenu' as const }] : []),
      {
        label: '文件',
        submenu: [
          {
            id: 'open-file',
            label: '打开文件…',
            accelerator: 'CommandOrControl+O',
            click: (_item, window) => requestOpenFiles(window),
          },
          { type: 'separator' },
          {
            id: 'new-document',
            label: '新建文档',
            click: run('新建文档失败', () => createDesktopFile('document')),
          },
          {
            id: 'new-canvas',
            label: '新建画布',
            click: run('新建画布失败', () => createDesktopFile('canvas')),
          },
          {
            id: 'show-quick-edit-directory',
            label: '显示轻量编辑目录',
            click: run('无法显示轻量编辑目录', () =>
              revealQuickEditDirectory(),
            ),
          },
          { type: 'separator' },
          { role: macOS ? 'close' : 'quit' },
        ],
      },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      {
        label: '窗口',
        submenu: [
          {
            id: 'show-primary-window',
            label: '显示主窗口',
            click: openPrimaryWindow,
          },
          { type: 'separator' },
          { role: 'minimize' },
          { role: 'zoom' },
          ...(macOS ? [{ role: 'front' as const }] : []),
        ],
      },
      { role: 'help' },
    ]),
  );
}

let filesReady = false;
app.on('open-file', (event, filename) => {
  event.preventDefault();
  if (filesReady) void openDesktopFiles([filename]);
  else pendingFiles.push(filename);
});
app.on('second-instance', (_event, argv, workingDirectory) => {
  const paths = launchFiles(
    argv.slice(app.isPackaged ? 1 : 2),
    workingDirectory,
  );
  if (!filesReady) pendingFiles.push(...paths);
  else if (paths.length) void openDesktopFiles(paths);
  else openPrimaryWindow();
});

function registerExternalFileIpc() {
  const externalForKey = (record: WindowRecord, key?: string) => {
    if (key === undefined) return record.external;
    if (record.external?.binding.handle.key === key) return record.external;
    return record.quickFiles.get(key);
  };
  const quickRecord = (event: Electron.IpcMainInvokeEvent) => {
    const record = windows.get(event.sender.id)!;
    if (record.window !== mainWindow || record.external)
      throw new Error('Quick files require the primary window');
    return record;
  };
  const quickFor = (record: WindowRecord, key: string) => {
    const file = record.quickFiles.get(key);
    if (!file) throw new Error('Unknown external file handle');
    return file;
  };
  const externalFor = (event: Electron.IpcMainInvokeEvent, key?: string) => {
    const external = externalForKey(windows.get(event.sender.id)!, key);
    if (!external) throw new Error('Unknown external file handle');
    return external;
  };
  handleTrusted(
    'files:binding',
    (event) => windows.get(event.sender.id)?.external?.binding ?? null,
  );
  handleTrusted('files:pick', (event) =>
    pickDesktopFiles(windows.get(event.sender.id)!.window),
  );
  handleTrusted('files:create', (_event, kind: unknown) =>
    createDesktopFile(kind),
  );
  handleTrusted('files:quick-tabs', async (event) => {
    const record = quickRecord(event);
    const generation = record.rendererGeneration;
    const tabs = [];
    for (const source of [...quickTabSources]) {
      try {
        tabs.push(await bindQuickFile(record, source));
      } catch {
        if (
          record.window.isDestroyed() ||
          record.rendererGeneration !== generation ||
          quitting
        )
          throw new Error('主窗口暂时无法恢复文件标签');
        const index = quickTabSources.indexOf(source);
        if (index >= 0) quickTabSources.splice(index, 1);
        if (activeQuickSource === source) activeQuickSource = null;
      }
    }
    return {
      tabs: tabs.map((host) => host.binding),
      activeKey:
        tabs.find((host) => host.source === activeQuickSource)?.binding.handle
          .key ?? null,
    };
  });
  handleTrusted('files:quick-pending', async (event) => {
    const record = quickRecord(event);
    const pending = record.pendingQuickFile;
    if (!pending) return undefined;
    try {
      const host = await bindQuickFile(record, pending.source);
      if (record.pendingQuickFile !== pending) {
        if (!quickTabSources.includes(host.source))
          releaseQuickBinding(record, host.binding.handle.key);
        return undefined;
      }
      return { id: pending.id, binding: host.binding };
    } catch (cause) {
      if (record.pendingQuickFile === pending) pending.finish(String(cause));
      return undefined;
    }
  });
  handleTrusted('files:quick-result', (event, id: string, message?: string) => {
    const pending = quickRecord(event).pendingQuickFile;
    if (pending?.id === id) pending.finish(message);
  });
  handleTrusted('files:quick-select', (event, key: string | null) => {
    const record = quickRecord(event);
    if (key === null) {
      activeQuickSource = null;
      return;
    }
    const { source } = quickFor(record, key);
    if (!quickTabSources.includes(source)) quickTabSources.push(source);
    activeQuickSource = source;
  });
  handleTrusted('files:quick-close', (event, key: string) => {
    const record = quickRecord(event);
    const { source } = quickFor(record, key);
    if (record.renaming || record.pendingQuit || quitting)
      throw new Error('编辑器正在处理另一项操作，请稍后重试');
    const index = quickTabSources.indexOf(source);
    if (index >= 0) quickTabSources.splice(index, 1);
    if (activeQuickSource === source)
      activeQuickSource =
        quickTabSources[index] ?? quickTabSources[index - 1] ?? null;
    releaseQuickBinding(record, key);
  });
  handleTrusted(
    'files:agent',
    async (event, key: string, request: LocalAgentRequest) => {
      const record = windows.get(event.sender.id)!;
      if (typeof key !== 'string')
        throw new Error('Unknown external file handle');
      const external = externalFor(event, key);
      const generation = record.rendererGeneration;
      const isActive = () =>
        record.external === external || activeQuickSource === external.source;
      if (
        quitting ||
        ((request?.type === 'handoff' || request?.type === 'optimize') &&
          !isActive())
      )
        throw new Error('WORKSPACE_CHANGED');
      const source = external.source;
      const readSnapshot = async (): Promise<NativeSnapshot> => {
        const snapshot = await external.host.readSnapshot(
          external.binding.handle,
        );
        if (
          record.rendererGeneration !== generation ||
          externalForKey(record, key) !== external ||
          external.source !== source
        )
          throw new Error('TARGET_CHANGED');
        const entries = [
          ...snapshot.canvases,
          ...(snapshot.documents ?? []),
        ].map(({ path, version, file }) => ({
          path,
          version,
          file,
          source: JSON.stringify(file),
        }));
        return {
          root: path.dirname(source),
          version: JSON.stringify(
            entries.map(({ path, version }) => [path, version]),
          ),
          entries,
          diagnostics: [],
        };
      };
      const result = await codex.request(
        codexScope(record.id, key),
        source,
        request,
        readSnapshot,
      );
      if (
        request.type === 'handoff' &&
        'prompt' in result &&
        record.rendererGeneration === generation
      ) {
        agentHandoffs.delete(record.id);
        if (
          result.url &&
          externalForKey(record, key) === external &&
          external.source === source &&
          isActive()
        )
          agentHandoffs.set(record.id, { key, url: result.url });
      }
      return result;
    },
  );
  handleTrusted('files:agent-open', async (event, key: string, url: string) => {
    const record = windows.get(event.sender.id)!;
    if (typeof key !== 'string')
      throw new Error('Unknown external file handle');
    const file = externalFor(event, key);
    const handoff = agentHandoffs.get(record.id);
    if (
      !handoff ||
      handoff.key !== key ||
      handoff.url !== url ||
      (record.external !== file && activeQuickSource !== file.source)
    )
      throw new Error('WORKSPACE_CHANGED');
    await shell.openExternal(handoff.url);
  });
  handleTrusted('files:list-quick-edit', (_event, directory: string) =>
    listQuickFiles(quickEditRoot(), directory),
  );
  handleTrusted('files:reveal-quick-edit', (_event, directory?: string) =>
    revealQuickEditDirectory(directory),
  );
  handleTrusted('files:recent', () =>
    recentFiles.list(
      async (source) => !!(await findCanvasWorkspace(source).catch(() => null)),
    ),
  );
  handleTrusted(
    'files:open-independent',
    async (_event, ref: IndependentFileRef) => {
      await openDesktopFiles([await resolveIndependentFile(ref)], false, false);
    },
  );
  handleTrusted(
    'files:rename-independent',
    (_event, ref: IndependentFileRef, stem: string) =>
      enqueueFileOperation(async () =>
        renameIndependentFile(await resolveIndependentFile(ref), stem),
      ),
  );
  handleTrusted('files:forget-recent', async (_event, id: string) => {
    await recentFiles.forget(id);
    notifyIndependentFiles();
  });
  handleTrusted(
    'files:trash-independent',
    async (event, ref: IndependentFileRef) => {
      const source = await resolveIndependentFile(ref);
      const identity = await independentFileIdentity(source);
      if (independentEditor(source))
        throw new Error('文件正在编辑，请先关闭编辑器');
      const result = await dialog.showMessageBox(
        windows.get(event.sender.id)!.window,
        {
          type: 'warning',
          message: `将「${path.basename(source)}」移到废纸篓？`,
          detail: source,
          buttons: ['取消', '移到废纸篓'],
          cancelId: 0,
          defaultId: 0,
        },
      );
      if (result.response !== 1) return;
      await enqueueFileOperation(async () => {
        if ((await resolveIndependentFile(ref)) !== source)
          throw new Error('文件位置已变化');
        await withWorkspaceLock(source, async () => {
          if (independentEditor(source))
            throw new Error('文件正在编辑，请先关闭编辑器');
          if ((await independentFileIdentity(source)) !== identity)
            throw new Error('文件已变化，请重新确认');
          await shell.trashItem(source);
        });
        await recentFiles.forgetSource(source);
        notifyIndependentFiles();
      });
    },
  );
  handleTrusted('files:rename', (event, stem: string, key?: string) => {
    const record = windows.get(event.sender.id)!;
    // Native opens wait for the renderer to finish editing. The bound editor
    // must be able to rename its file while acknowledging one of those opens.
    return renameIndependentFile(
      externalFor(event, key).source,
      stem,
      record,
      key,
    );
  });
  // Desktop always has a workspace, including a clean installation.
  handleTrusted('application:startup', () => true);
  handleTrusted('application:workspace-idle', (event) => {
    windows.get(event.sender.id)?.completeWorkspaceOpen?.();
  });
  handleTrusted('application:take-create-workspace', (event) => {
    if (windows.get(event.sender.id)?.window !== mainWindow) return false;
    const pending = pendingCreateWorkspace;
    pendingCreateWorkspace = false;
    return pending;
  });
  handleTrusted(
    'files:workspace-pending',
    (event) => windows.get(event.sender.id)?.pendingWorkspaceFile?.target,
  );
  handleTrusted(
    'files:workspace-result',
    (event, id: string, message?: string) => {
      const pending = windows.get(event.sender.id)?.pendingWorkspaceFile;
      if (pending?.target.id === id) pending.finish(message);
    },
  );
  handleTrusted('files:defaults', configureDefaultApplications);
  handleTrusted('files:warnings', (event, key?: string) =>
    externalFor(event, key).warnings(),
  );
  handleTrusted('files:image', (event, href: string, key?: string) =>
    externalFor(event, key).readImage(href),
  );
  handleTrusted('files:link', async (event, href: string, key?: string) => {
    const external = externalFor(event, key);
    const target = new URL(href, pathToFileURL(external.source));
    if (target.protocol === 'file:') {
      const filename = fileURLToPath(target);
      if (!supportedDesktopFile(filename))
        throw new Error('不支持的本地链接类型');
      await openDesktopFiles([filename]);
    } else if (
      ['https:', 'http:'].includes(target.protocol) &&
      !target.username &&
      !target.password
    )
      await shell.openExternal(target.href);
    else throw new Error('不支持的链接');
  });
  handleTrusted(
    'files:resolve',
    async (
      event,
      action: string,
      local: { file: WorkspaceFile; path: string }[],
      key?: string,
    ) => {
      const external = externalFor(event, key);
      if (action === 'load-disk') {
        await external.loadDisk();
        return true;
      }
      if (action === 'keep-local') {
        const receipt = await external.overwrite(local);
        if (receipt.outcome !== 'applied')
          throw new Error('原文件再次发生变化，请重试');
        return true;
      }
      if (action !== 'save-copy') throw new Error('Unknown conflict action');
      const result = await dialog.showSaveDialog(
        windows.get(event.sender.id)!.window,
        {
          defaultPath: path.join(
            path.dirname(external.source),
            external.binding.kind === 'markdown'
              ? path
                  .basename(external.source)
                  .replace(/(\.(?:md|markdown))$/i, ' 副本$1')
              : path
                  .basename(external.source)
                  .replace(/\.verd(?:\.json)?$/i, ' 副本.verd'),
          ),
          filters: [
            {
              name:
                external.binding.kind === 'markdown'
                  ? 'Markdown'
                  : 'VerdBoard canvas',
              extensions:
                external.binding.kind === 'markdown'
                  ? [path.extname(external.source).slice(1)]
                  : ['verd'],
            },
          ],
        },
      );
      if (result.canceled || !result.filePath) return false;
      await builtinUpdater.assertWritableLocation(result.filePath);
      await external.saveCopy(result.filePath, local);
      return true;
    },
  );
  handleTrusted('file-host:snapshot', (event, h) =>
    externalFor(event, h?.key).host.readSnapshot(h),
  );
  handleTrusted('file-host:read-file', (event, h, p) =>
    externalFor(event, h?.key).host.readFile(h, p),
  );
  handleTrusted('file-host:read-resource', (event, h, p) =>
    externalFor(event, h?.key).host.readResource(h, p),
  );
  handleTrusted('file-host:commit', (event, h, request) =>
    externalFor(event, h?.key).host.commit(h, request),
  );
  handleTrusted('file-host:resolve-conflict', (event, h, request) =>
    externalFor(event, h?.key).host.resolveConflict(h, request),
  );
  handleTrusted('file-host:close', (event, h) =>
    externalFor(event, h?.key).host.closeWorkspace(h),
  );
  ipcMain.on('file-host:subscribe', (event, h, subId: string) => {
    if (!trustedSender(event) || typeof subId !== 'string' || !h?.key) return;
    const record = windows.get(event.sender.id)!;
    const external = externalForKey(record, h.key);
    if (!external) return;
    const unsubscribe = external.host.subscribe(h, (hint) => {
      if (!event.sender.isDestroyed())
        event.sender.send(`file-host:change:${subId}`, hint);
    });
    record.fileSubscriptions.get(subId)?.unsubscribe();
    record.fileSubscriptions.set(subId, { key: h.key, unsubscribe });
  });
  ipcMain.on('file-host:unsubscribe', (event, h, subId: string) => {
    if (!trustedSender(event) || typeof subId !== 'string' || !h?.key) return;
    const record = windows.get(event.sender.id)!;
    const subscription = record.fileSubscriptions.get(subId);
    if (!subscription || subscription.key !== h.key) return;
    subscription.unsubscribe();
    record.fileSubscriptions.delete(subId);
  });
}

// Preserve legacy migration and the existing read-only system introduction.
async function hasPreviousWorkspace() {
  const locations = [defaultWorkspaceRoot(), storagePath];
  if (legacyUserDataRoot)
    locations.push(path.join(legacyUserDataRoot, 'workspaces/default'));
  for (const location of locations) {
    try {
      await fs.access(location);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return false;
}

function registerWorkspaceHostIpc() {
  handleTrusted('link:external', async (_event, href: string) => {
    const url = new URL(href);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error('Invalid external URL');
    await shell.openExternal(url.href);
  });
  handleTrusted('pdf:asset', async (_event, kind: string, filename: string) => {
    const folders: Record<string, string> = {
      worker: '',
      cMapUrl: 'cmaps',
      standardFontDataUrl: 'standard_fonts',
      wasmUrl: 'wasm',
    };
    if (
      !(kind in folders) ||
      !/^[a-zA-Z0-9_.-]+$/.test(filename) ||
      filename.includes('..') ||
      (kind === 'worker' && filename !== 'pdf.worker.min.mjs')
    )
      throw new Error('Invalid PDF asset');
    const root = !process.env['VITE_DEV_SERVER_URL']
      ? path.join(__dirname, '../dist/pdf-assets')
      : path.dirname(
          require.resolve('pdfjs-dist/package.json', {
            paths: [path.resolve(__dirname, '../../../packages/product/app')],
          }),
        );
    const folder =
      !!process.env['VITE_DEV_SERVER_URL'] && kind === 'worker'
        ? 'legacy/build'
        : folders[kind];
    return new Uint8Array(readFileSync(path.join(root, folder, filename)));
  });
  const workspaceRoot = (handle: { key: string }) => {
    const workspace = workspaceHost.workspaces.get(handle.key);
    if (!workspace) throw new Error('Workspace unavailable');
    return workspace.root;
  };
  handleTrusted('workspace-host:location', (_, h) => workspaceRoot(h));
  handleTrusted(
    'workspace-host:agent',
    async (event, handle, input: LocalAgentRequest) => {
      const record = windows.get(event.sender.id)!;
      if (quitting || !handle?.key || record.activeHandle !== handle.key)
        throw new Error('WORKSPACE_CHANGED');
      workspaceHost.assertWritable(handle);
      const result = await codex.request(
        codexScope(event.sender.id, handle.key),
        workspaceRoot(handle),
        input,
      );
      if (input.type === 'handoff' && 'prompt' in result) {
        agentHandoffs.delete(event.sender.id);
        if (result.url && record.activeHandle === handle.key)
          agentHandoffs.set(event.sender.id, {
            key: handle.key,
            url: result.url,
          });
      }
      return result;
    },
  );
  handleTrusted('workspace-host:agent-open', async (event, url) => {
    const handoff = agentHandoffs.get(event.sender.id);
    if (
      !handoff ||
      url !== handoff.url ||
      windows.get(event.sender.id)?.activeHandle !== handoff.key
    )
      throw new Error('WORKSPACE_CHANGED');
    await shell.openExternal(handoff.url);
  });
  handleTrusted(
    'workspace-host:agent-choose',
    async (event, requested?: CliAgentProviderId) => {
      const provider: CliAgentProviderId = isCliAgentProviderId(requested)
        ? requested
        : 'codex';
      const result = await dialog.showOpenDialog(
        windows.get(event.sender.id)!.window,
        {
          properties: ['openFile'],
          title: agentProviderLabel(provider, 'en'),
        },
      );
      if (result.canceled || !result.filePaths[0]) return false;
      const chosen = result.filePaths[0];
      if (provider === 'codex') {
        codexExecutable = chosen;
        await fs.writeFile(codexSettingsPath(), JSON.stringify(chosen), {
          mode: 0o600,
        });
      }
      await codex.writeSettings({
        providers: { [provider]: { executablePath: chosen } },
      });
      return true;
    },
  );
  handleTrusted('workspace-host:agent-settings-read', () =>
    codex.readSettings(),
  );
  handleTrusted(
    'workspace-host:agent-settings-write',
    (_event, patch: AgentProvidersSettingsPatch) => codex.writeSettings(patch),
  );
  handleTrusted('workspace-host:agent-status-list', (event) => {
    const active = windows.get(event.sender.id)?.activeHandle;
    const root = active
      ? workspaceHost.workspaces.get(active)?.root
      : undefined;
    return codex.listProviderStatuses(root);
  });
  handleTrusted(
    'workspace-host:agent-provider-test',
    (event, provider: AgentProviderId) => {
      if (!isAgentProviderId(provider))
        throw new Error('INVALID_AGENT_PROVIDER');
      const active = windows.get(event.sender.id)?.activeHandle;
      const root = active
        ? workspaceHost.workspaces.get(active)?.root
        : undefined;
      return codex.testProvider(provider, root);
    },
  );
  handleTrusted('workspace-host:agent-mcp-setup', (event, handle) => {
    const active = handle?.key ?? windows.get(event.sender.id)?.activeHandle;
    const root = active
      ? workspaceHost.workspaces.get(active)?.root
      : undefined;
    return codex.readMcpSetup(root);
  });
  handleTrusted('workspace-host:reveal-location', async (_, h) => {
    const error = await shell.openPath(workspaceRoot(h));
    if (error) throw new Error(error);
  });
  handleTrusted('workspace-host:builtin-info', (_, h) =>
    builtinUpdater.info(h),
  );
  handleTrusted('workspace-host:builtin-update', async (_, h, id, options) => {
    let backupParent: string | undefined;
    if (options?.backup === true) {
      const picked = await pickWorkspaceDirectory('选择备份文件夹');
      if (!picked) return null;
      backupParent = picked;
    }
    const next = await builtinUpdater.update(h, id, { backupParent });
    return workspaceManager.open({ path: workspaceRoot(next) });
  });
  handleTrusted('workspace-host:builtin-backups', async (_, h) => {
    const error = await shell.openPath(await builtinUpdater.backups(h));
    if (error) throw new Error(error);
  });
  handleTrusted('workspace-host:read-global-config', () =>
    workspaceHost.readGlobalConfig(),
  );
  handleTrusted(
    'workspace-host:write-global-config',
    (_, value: Record<string, unknown>, expectedVersion: number) =>
      workspaceHost.writeGlobalConfig(value, expectedVersion),
  );
  handleTrusted(
    'workspace-host:presence',
    (event, h, req) =>
      sharing.rooms
        .get(h.key)
        ?.owners.presence('local:' + event.sender.id, req, true) ?? {},
  );
  handleTrusted('workspace-host:draft', () => {
    throw new Error('Remote workspace required');
  });
  handleTrusted('workspace-host:sharing', (event, cmd: SharingCommand) =>
    sharing.management(windows.get(event.sender.id)?.activeHandle, cmd),
  );
  handleTrusted('workspace-host:open', async (_, request) => {
    if (request?.historyId?.startsWith('remote:'))
      return sharing.open(request.historyId);
    await builtinUpdater.recover();
    if (!request && !process.env['VERDBOARD_WORKSPACE_PATH']) {
      const { value } = await workspaceHost.readGlobalConfig();
      if (!value['desktopWorkspace'] && !(await hasPreviousWorkspace())) {
        const name = app.getLocale().startsWith('zh')
          ? '我的工作区'
          : 'My workspace';
        return workspaceManager.open({
          path: path.join(app.getPath('userData'), 'workspaces', 'personal'),
          name,
          create: true,
        });
      }
    }
    return workspaceManager.open(request);
  });
  handleTrusted('workspace-host:activate', async (_, handle) => {
    await handOffWorkspaceFiles(workspaceRoot(handle));
    await workspaceManager.activate(handle);
    notifyIndependentFiles();
  });
  handleTrusted('workspace-host:pick-parent', () =>
    pickWorkspaceDirectory('选择父目录'),
  );
  handleTrusted('workspace-host:create', (_, request) =>
    workspaceManager.create(request),
  );
  handleTrusted('workspace-host:update-history', (_, request) =>
    request.id.startsWith('remote:')
      ? sharing.update(request)
      : workspaceManager.updateHistory(request),
  );
  handleTrusted('workspace-host:history', async () => [
    ...(await workspaceManager.listHistory()),
    ...(await sharing.history()),
  ]);
  handleTrusted('workspace-host:snapshot', (_, handle) =>
    workspaceHost.readSnapshot(handle),
  );
  handleTrusted('workspace-host:edit-lock', (event, handle, request) =>
    workspaceEditClients.edit(
      workspaceEditScope(event.sender.id, handle.key),
      request,
      () => workspaceHost.editLock!(handle, request),
    ),
  );
  handleTrusted('workspace-host:initialize-agent', (_, handle) =>
    workspaceHost.initializeAgent!(handle),
  );
  handleTrusted('workspace-host:read-file', (_, handle, path: string) =>
    workspaceHost.readFile(handle, path),
  );
  handleTrusted('workspace-host:read-resource', (_, handle, key: string) =>
    workspaceHost.readResource(handle, key),
  );
  handleTrusted(
    'workspace-host:open-resource',
    async (_, handle, relative: string) => {
      workspaceHost.assertWritable(handle);
      const root = await realpath(workspaceRoot(handle));
      const target = await realpath(
        path.join(root, normalizeWorkspacePath(relative)),
      );
      const location = path.relative(root, target);
      if (
        !location ||
        location === '..' ||
        location.startsWith('..' + path.sep) ||
        path.isAbsolute(location) ||
        !(await stat(target)).isFile()
      )
        throw new Error('Invalid resource path');
      normalizeWorkspacePath(location.split(path.sep).join('/'));
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
    },
  );
  handleTrusted('workspace-host:commit', (event, handle, request) => {
    workspaceEditClients.assertCommit(
      workspaceEditScope(event.sender.id, handle.key),
      request,
    );
    const room = sharing.rooms.get(handle.key);
    if (room && !room.owners.acquire('local:' + event.sender.id, request))
      return {
        transactionId: request.transactionId,
        outcome: 'rejected',
        reason: 'edit-locked',
      };
    return workspaceHost.commit(handle, request);
  });
  handleTrusted('workspace-host:versions', async (_, handle, request) => {
    try {
      return await workspaceHost.versions!(handle, request);
    } catch (error) {
      return {
        versionError: {
          code:
            error && typeof error === 'object' && 'code' in error
              ? error.code
              : 'unsupported',
          diagnostic:
            error && typeof error === 'object' && 'diagnostic' in error
              ? String(error.diagnostic)
              : String(error),
        },
      };
    }
  });
  handleTrusted('workspace-host:git', (_, handle, request) => {
    if (!workspaceHost.git)
      throw new Error('Git workspace host is unavailable');
    return workspaceHost.git(handle, request);
  });
  handleTrusted('workspace-host:resolve-conflict', (_, handle, request) =>
    workspaceHost.resolveConflict(handle, request),
  );
  handleTrusted('workspace-host:close', async (event, handle) => {
    const record = windows.get(event.sender.id)!;
    record.handles.delete(handle.key);
    workspaceEditClients.forget(
      workspaceEditScope(event.sender.id, handle.key),
    );
    if (record.activeHandle === handle.key) record.activeHandle = undefined;
    if (agentHandoffs.get(event.sender.id)?.key === handle.key)
      agentHandoffs.delete(event.sender.id);
    await codex.release(codexScope(event.sender.id, handle.key));
    if (sharing.shared(handle.key)) {
      sharing.rooms.get(handle.key)?.owners.release('local:' + event.sender.id);
      return;
    }
    return workspaceHost.closeWorkspace(handle);
  });
  ipcMain.on(
    'workspace-host:subscribe',
    (event, handle: { key: string }, subId: string) => {
      if (typeof subId !== 'string' || !handle?.key) return;
      if (!trustedSender(event)) return;
      const record = windows.get(event.sender.id)!;
      if (record.external || !record.handles.has(handle.key)) return;
      const sender = event.sender;
      const connection = sharing.connections.get(handle.key);
      const listener = (
        hint: import('@w-sue/verd-board-app/headless').ChangeHint,
      ) => {
        if (!sender.isDestroyed())
          sender.send(`workspace-host:change:${subId}`, hint);
      };
      if (connection) connection.listeners.add(listener);
      const unsub = connection
        ? () => connection.listeners.delete(listener)
        : workspaceHost.subscribe(handle as never, listener);
      let subs = workspaceSubscriptions.get(sender.id);
      if (!subs) {
        subs = new Map();
        workspaceSubscriptions.set(sender.id, subs);
        sender.once('destroyed', () => {
          workspaceSubscriptions.get(sender.id)?.forEach((fn) => fn());
          workspaceSubscriptions.delete(sender.id);
        });
      }
      subs.set(subId, unsub);
    },
  );
  ipcMain.on(
    'workspace-host:unsubscribe',
    (event, _handle: { key: string }, subId: string) => {
      if (!trustedSender(event)) return;
      const subs = workspaceSubscriptions.get(event.sender.id);
      subs?.get(subId)?.();
      subs?.delete(subId);
    },
  );
}

function installContentSecurityPolicy(devServerUrl?: string) {
  const policy = contentSecurityPolicy(devServerUrl);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (
      !shouldAttachContentSecurityPolicy(
        details.url,
        details.resourceType,
        devServerUrl,
      )
    ) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const responseHeaders = { ...details.responseHeaders };
    for (const key of Object.keys(responseHeaders)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete responseHeaders[key];
      }
    }
    responseHeaders['Content-Security-Policy'] = [policy];
    callback({ responseHeaders });
  });
}

function createWindow(external?: ExternalHost) {
  const window = new BrowserWindow({
    title: app.isPackaged ? '青编' : '[DEV] 青编',
    icon: applicationIcon,
    width: 1200,
    minWidth: 800,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      nodeIntegrationInSubFrames: false,
      // Keep HTML fullscreen independent of the macOS Spaces animation. Electron
      // 28 can leave the renderer stuck while that native transition is pending.
      disableHtmlFullscreenWindowResize: process.platform === 'darwin',
    },
  });

  const windowId = window.webContents.id;
  if (!external) mainWindow = window;
  let completeWorkspaceOpen: (() => void) | undefined;
  const initialWorkspace = external
    ? undefined
    : new Promise<void>((resolve) => {
        completeWorkspaceOpen = resolve;
      });
  const record: WindowRecord = {
    id: windowId,
    window,
    external,
    quickFiles: new Map(),
    fileSubscriptions: new Map(),
    rendererGeneration: 0,
    handles: new Set(),
    fullscreenReady: () => Promise.resolve(),
    ready: false,
    initialWorkspace,
    completeWorkspaceOpen,
  };
  windows.set(windowId, record);
  const releaseRendererFiles = () => {
    record.rendererGeneration++;
    for (const key of record.quickFiles.keys())
      releaseQuickBinding(record, key);
    if (record.external) {
      const key = record.external.binding.handle.key;
      if (agentHandoffs.get(windowId)?.key === key)
        agentHandoffs.delete(windowId);
      void codex.release(codexScope(windowId, key));
    }
    releaseFileSubscriptions(record);
  };
  window.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) releaseRendererFiles();
  });
  if (external) {
    updateExternalWindowTitle(record);
    window.on('page-title-updated', (event) => {
      event.preventDefault();
      updateExternalWindowTitle(record);
    });
  } else if (!app.isPackaged) {
    window.on('page-title-updated', (event, title) => {
      event.preventDefault();
      window?.setTitle(`[DEV] ${title.replace(/^\[DEV\]\s*/, '')}`);
    });
  }

  const transition = createFullscreenTransition();
  let nativeFullscreen = window.isFullScreen();
  let ownsSimpleFullscreen = false;
  record.fullscreenReady = transition.ready;
  window.on('enter-html-full-screen', () => {
    if (
      process.platform === 'darwin' &&
      window &&
      !nativeFullscreen &&
      !window.isSimpleFullScreen()
    ) {
      transition.begin();
      ownsSimpleFullscreen = true;
      try {
        window.setSimpleFullScreen(true);
      } finally {
        transition.settle();
      }
    }
  });
  window.on('enter-full-screen', () => {
    nativeFullscreen = true;
    transition.settle();
  });
  window.on('leave-full-screen', () => {
    nativeFullscreen = false;
    transition.settle();
  });
  window.on('leave-html-full-screen', () => {
    if (ownsSimpleFullscreen) {
      ownsSimpleFullscreen = false;
      window?.setSimpleFullScreen(false);
    }
    transition.settle();
  });
  window.on('closed', transition.settle);

  if (process.env['VITE_DEV_SERVER_URL']) {
    window.loadURL(process.env['VITE_DEV_SERVER_URL']);
  } else {
    window.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  window.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });
  window.webContents.on('before-input-event', (event, input) => {
    const primaryModifier =
      process.platform === 'darwin'
        ? input.meta && !input.control
        : input.control && !input.meta;
    if (
      input.type !== 'keyDown' ||
      !primaryModifier ||
      input.alt ||
      input.shift ||
      input.isComposing
    )
      return;
    const key = input.key.toLowerCase();
    if (key !== 'o' && key !== '0') return;
    event.preventDefault();
    if (input.isAutoRepeat) return;
    if (key === 'o') requestOpenFiles(window);
    else window.webContents.setZoomLevel(0);
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url === window?.webContents.getURL()) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  window.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return;
    try {
      const url = new URL(event.url);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        (process.env['VITE_DEV_SERVER_URL'] &&
          url.origin === new URL(process.env['VITE_DEV_SERVER_URL']).origin)
      )
        event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  window.webContents.on(
    'will-redirect',
    (event, url, _inPlace, isMainFrame) => {
      if (isMainFrame) {
        event.preventDefault();
        return;
      }
      try {
        const target = new URL(url);
        if (
          target.protocol !== 'https:' ||
          target.username ||
          target.password ||
          (process.env['VITE_DEV_SERVER_URL'] &&
            target.origin ===
              new URL(process.env['VITE_DEV_SERVER_URL']).origin)
        )
          event.preventDefault();
      } catch {
        event.preventDefault();
      }
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_contents, _permission, _origin, details) => details.isMainFrame === true,
  );
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback, details) =>
      callback(details.isMainFrame === true),
  );
  const shutdown = createShutdownCoordinator(
    (requestId) =>
      window.webContents.send('workspace:flush-request', requestId),
    () => {
      window.close();
    },
    (message) => {
      const retryQuit = interactiveDev && quitting;
      quitting = false;
      if (window.isDestroyed()) return;
      void dialog
        .showMessageBox(window, {
          type: 'error',
          title: '工作区保存失败',
          message: '尚未保存的改动未能写入，窗口保持打开。',
          detail: message,
          buttons: ['重试保存并关闭', '继续编辑'],
          defaultId: 0,
          cancelId: 1,
        })
        .then((result) => {
          if (result.response !== 0 || window.isDestroyed()) return;
          if (retryQuit) app.quit();
          else window.close();
        });
    },
    // A Vite reload can replace the renderer before it acknowledges the save.
    interactiveDev ? 15_000 : undefined,
  );
  const ready = (event: Electron.IpcMainEvent, value: boolean) => {
    if (
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame
    ) {
      record.ready = value === true;
      shutdown.setReady(value === true);
    }
  };
  const flushed = (
    event: Electron.IpcMainEvent,
    result: { requestId?: number; ok?: boolean; message?: string },
  ) => {
    if (
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      !result ||
      typeof result.requestId !== 'number'
    )
      return;
    if (record.pendingQuit?.id === result.requestId) {
      record.pendingQuit.complete(result.ok === true, result.message);
      return;
    }
    shutdown.complete(
      result.requestId,
      result.ok === true,
      typeof result.message === 'string' ? result.message : undefined,
    );
  };
  ipcMain.on('workspace:flush-ready', ready);
  ipcMain.on('workspace:flush-result', flushed);
  window.webContents.on('render-process-gone', () => {
    releaseRendererFiles();
    for (const key of record.handles) {
      workspaceEditClients.forget(workspaceEditScope(windowId, key));
      void codex.release(codexScope(windowId, key));
    }
    record.ready = false;
    shutdown.setReady(false);
    record.pendingQuit?.complete(false, '编辑器进程已退出，无法确认保存');
    record.pendingWorkspaceFile?.finish('主窗口编辑器进程已退出');
    record.pendingQuickFile?.finish('主窗口编辑器进程已退出');
  });
  window.on('close', (event) => {
    if (allowQuit || record.closeAfterFlush) return;
    if (record.renaming && !record.pendingQuit && !quitting) {
      event.preventDefault();
      void record.renaming.then(
        () => {
          if (!window.isDestroyed() && !quitting) window.close();
        },
        () => {},
      );
      return;
    }
    if (record.pendingQuit || shutdown.shouldPreventClose())
      event.preventDefault();
  });
  window.on('closed', () => {
    releaseRendererFiles();
    agentHandoffs.delete(windowId);
    for (const key of record.handles) {
      workspaceEditClients.forget(workspaceEditScope(windowId, key));
      void codex.release(codexScope(windowId, key));
    }
    record.completeWorkspaceOpen?.();
    ipcMain.removeListener('workspace:flush-ready', ready);
    ipcMain.removeListener('workspace:flush-result', flushed);
    record.pendingQuit?.complete(false, '窗口已关闭');
    record.pendingWorkspaceFile?.finish('主窗口已关闭');
    record.pendingQuickFile?.finish('主窗口已关闭');
    workspaceSubscriptions
      .get(windowId)
      ?.forEach((unsubscribe) => unsubscribe());
    workspaceSubscriptions.delete(windowId);
    windows.delete(windowId);
    for (const key of record.handles) {
      if (sharing.connections.delete(key)) continue;
      if (sharing.shared(key)) {
        sharing.rooms.get(key)?.owners.release('local:' + windowId);
        continue;
      }
      if (
        ![...windows.values()].some((remaining) => remaining.handles.has(key))
      )
        void workspaceHost
          .closeWorkspace({ key, name: '' })
          .catch((error) => console.error('Unable to close workspace', error));
    }
    if (mainWindow === window) mainWindow = null;
  });
  return window;
}

app.whenReady().then(async () => {
  codexExecutable = await fs
    .readFile(codexSettingsPath(), 'utf8')
    .then((source) => {
      const value: unknown = JSON.parse(source);
      return typeof value === 'string' ? value : undefined;
    })
    .catch(() => undefined);
  // BrowserWindow.icon does not change the macOS Dock icon.
  app.dock?.setIcon(applicationIcon);
  storagePath = await resolveStoragePath(
    path.join(app.getPath('userData'), STORAGE_FILE),
  );

  console.log('Storage path:', storagePath);

  installContentSecurityPolicy(process.env['VITE_DEV_SERVER_URL']);
  registerWorkspaceHostIpc();
  registerExternalFileIpc();
  installFileMenu();
  installTray();
  filesReady = true;
  const initial = [
    ...pendingFiles,
    ...launchFiles(process.argv.slice(app.isPackaged ? 1 : 2), process.cwd()),
  ];
  pendingFiles.length = 0;
  if (initial.length) await openDesktopFiles(initial, true);
  else openPrimaryWindow();
  void promptDefaultApplications();

  app.on('activate', () => {
    openPrimaryWindow();
  });
});

app.on('window-all-closed', () => {
  if (!tray && process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => tray?.destroy());

handleTrusted('storage:get', async (_, key: string) => {
  return getStorageValue(storagePath, key);
});

handleTrusted('storage:set', async (_, key: string, value: unknown) => {
  await enqueueStorageWrite(() => setStorageValue(storagePath, key, value));
  return true;
});

handleTrusted('storage:remove', async (_, key: string) => {
  await enqueueStorageWrite(() => removeStorageValue(storagePath, key));
  return true;
});

handleTrusted('storage:clear', async () => {
  await enqueueStorageWrite(() => clearStorage(storagePath));
  return true;
});

handleTrusted('storage:keys', async () => listStorageKeys(storagePath));

handleTrusted('storage:reset', async (_, record: Record<string, unknown>) => {
  if (!record || typeof record !== 'object' || Array.isArray(record))
    throw new Error('Invalid workspace reset');
  await enqueueStorageWrite(() =>
    archiveAndReplaceStorage(storagePath, record),
  );
  return true;
});

handleTrusted('window:fullscreen-ready', (event) =>
  windows.get(event.sender.id)!.fullscreenReady(),
);
