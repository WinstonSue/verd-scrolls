import { useMemo, useEffect, useState } from 'react';
import {
  WorkspaceApp,
  ExternalFileApp,
  type ExternalFileActions,
  type ExternalFileBinding,
  type ProductNavigationHost,
  type WorkspaceHost,
  createDesktopWorkspaceHost,
  migrateLegacyCellWorkspace,
  type StorageAdapter,
} from '@sue/verd-board-app';
import { storage } from '../storage';

function DesktopFileEditor({
  binding,
  onDialogClosed,
}: {
  binding: ExternalFileBinding;
  onDialogClosed?(): void;
}) {
  const files = window.electronAPI.files;
  const key = binding.handle.key;
  const host = useMemo<WorkspaceHost>(
    () => ({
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
    }),
    [binding, files],
  );
  const inDialog = !!onDialogClosed;
  const actions = useMemo<ExternalFileActions>(
    () =>
      inDialog
        ? {
            rename: (stem) => files.rename(stem, key),
            warnings: () => files.warnings(key),
            readImage: (href) => files.readImage(href, key),
            openLink: (href) => files.openLink(href, key),
            resolve: (action, local) => files.resolve(action, local, key),
          }
        : files,
    [files, inDialog, key],
  );
  return (
    <ExternalFileApp
      host={host}
      binding={binding}
      actions={actions}
      closeDialog={
        onDialogClosed &&
        (async () => {
          await files.releaseQuickDocument(key);
          onDialogClosed();
        })
      }
    />
  );
}

export function App() {
  const [binding, setBinding] = useState<
    ExternalFileBinding | null | undefined
  >();
  const [quickDocument, setQuickDocument] = useState<ExternalFileBinding>();
  const [error, setError] = useState('');
  useEffect(() => {
    void window.electronAPI.files
      .binding()
      .then(setBinding, (cause) => setError(String(cause)));
  }, []);
  const productNavigation = useMemo<ProductNavigationHost>(() => {
    const files = window.electronAPI.files;
    const quickFiles = files.product.quickFiles;
    if (!quickFiles) return files.product;
    return {
      ...files.product,
      quickFiles: {
        ...quickFiles,
        async createQuickFile(kind) {
          if (kind !== 'document') return quickFiles.createQuickFile(kind);
          const document = await files.createQuickDocument();
          setQuickDocument(document);
          return document.displayName;
        },
      },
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
      <WorkspaceApp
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
      {quickDocument && (
        <DesktopFileEditor
          key={quickDocument.handle.key}
          binding={quickDocument}
          onDialogClosed={() => setQuickDocument(undefined)}
        />
      )}
    </>
  );
}

export default App;
