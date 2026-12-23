import { SharingDialog } from './sharing-dialog';
import { useMemo, useEffect, useState } from 'react';
import {
  WorkspaceApp,
  ExternalFileApp,
  type ExternalFileBinding,
  type QuickFileTabsHost,
  type ProductNavigationHost,
  type WorkspaceHost,
  createDesktopWorkspaceHost,
  migrateLegacyCellWorkspace,
  type StorageAdapter,
} from '@w-sue/verd-board-app';
import { storage } from '../storage';

function fileHost(binding: ExternalFileBinding): WorkspaceHost {
  const files = window.electronAPI.files;
  return {
    ...files.host,
    storageKind: 'filesystem',
    capabilities: {
      pickWorkspace: false,
      openBuiltinWorkspace: false,
      openPatternWorkspace: false,
    },
    readGlobalConfig: async () => ({ version: 0, value: {} }),
    writeGlobalConfig: async () => {
      throw new Error('独立文件不提供全局设置');
    },
    openWorkspace: async () => binding.handle,
    onShutdown: window.electronAPI.onShutdown,
  };
}

function fileAgent(
  binding: ExternalFileBinding,
): ReturnType<QuickFileTabsHost['editor']>['agent'] {
  const { files, localAgent } = window.electronAPI;
  return {
    request: (handle, request) => files.agent.request(handle.key, request),
    openHandoff: (url) => files.agent.openHandoff(binding.handle.key, url),
    chooseExecutable: localAgent.chooseExecutable,
  };
}

function quickFileEditor(
  binding: ExternalFileBinding,
): ReturnType<QuickFileTabsHost['editor']> {
  const { files } = window.electronAPI;
  const key = binding.handle.key;
  return {
    host: fileHost(binding),
    actions: {
      rename: (stem) => files.rename(stem, key),
      warnings: () => files.warnings(key),
      readImage: (href) => files.readImage(href, key),
      openLink: (href) => files.openLink(href, key),
      resolve: (action, local) => files.resolve(action, local, key),
    },
    agent: fileAgent(binding),
  };
}

function DesktopFileEditor({ binding }: { binding: ExternalFileBinding }) {
  const host = useMemo(() => fileHost(binding), [binding]);
  const agent = useMemo(() => fileAgent(binding), [binding]);
  return (
    <ExternalFileApp
      host={host}
      binding={binding}
      actions={window.electronAPI.files}
      agent={agent}
    />
  );
}

export function App() {
  const [sharing, setSharing] = useState(false);
  const [binding, setBinding] = useState<
    ExternalFileBinding | null | undefined
  >();
  const [error, setError] = useState('');
  useEffect(() => {
    void window.electronAPI.files
      .binding()
      .then(setBinding, (cause) => setError(String(cause)));
  }, []);
  const productNavigation = useMemo<ProductNavigationHost>(() => {
    const files = window.electronAPI.files;
    return {
      ...files.product,
      quickFileTabs: { ...files.quickTabs, editor: quickFileEditor },
    };
  }, []);
  const host = useMemo(() => createDesktopWorkspaceHost(), []);
  const legacyAdapter = useMemo<StorageAdapter>(
    () => ({
      onShutdown: (flush) => storage.onShutdown(flush),
      listKeys: () => storage.listKeys(),
      getItem: (key) => storage.getItem(key),
      setItem: async (key, value) => {
        await storage.setItem(key, value);
      },
      removeItem: (key) => storage.removeItem(key),
    }),
    [],
  );
  if (error) return <div role="alert">{error}</div>;
  if (binding === undefined) return null;
  if (binding) return <DesktopFileEditor binding={binding} />;
  return (
    <>
      {sharing && <SharingDialog close={() => setSharing(false)} />}
      <WorkspaceApp
        filePresence={window.electronAPI.presence}
        saveRemoteDraft={window.electronAPI.remoteDraft}
        onSharing={() => setSharing(true)}
        host={host}
        localAgent={window.electronAPI.localAgent}
        onSetDefaultFileApplications={window.electronAPI.files.setDefaults}
        subscribeOpenFile={window.electronAPI.files.onOpenWorkspaceFile}
        productNavigation={productNavigation}
        allowWorkspaceSwitching
        importLegacy={async () => {
          if (!(await legacyAdapter.listKeys()).length) return null;
          return migrateLegacyCellWorkspace(legacyAdapter);
        }}
      />
    </>
  );
}

export default App;
