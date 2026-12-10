import type {
  LocalAgentClient,
  QuickFileTabsHost,
  ProductNavigationHost,
  WorkspaceFile,
  WorkspaceFileOpenTarget,
  WorkspaceHost,
} from '@w-sue/verd-board-app';

export type { ExternalFileBinding } from '@w-sue/verd-board-app';
import type { ExternalFileBinding } from '@w-sue/verd-board-app';
export interface DesktopFilesApi {
  binding(): Promise<ExternalFileBinding | null>;
  quickTabs: Omit<QuickFileTabsHost, 'editor'>;
  agent: {
    request(
      key: string,
      request: Parameters<LocalAgentClient['request']>[1],
    ): ReturnType<LocalAgentClient['request']>;
    openHandoff(key: string, url: string): Promise<void>;
  };
  product: ProductNavigationHost & { startup(): Promise<boolean> };
  host: Pick<
    WorkspaceHost,
    | 'readSnapshot'
    | 'readFile'
    | 'readResource'
    | 'commit'
    | 'resolveConflict'
    | 'closeWorkspace'
    | 'subscribe'
  >;
  rename(stem: string, key?: string): Promise<string>;
  onRenamed(listener: (name: string) => void): () => void;
  warnings(key?: string): Promise<string[]>;
  readImage(href: string, key?: string): Promise<Uint8Array>;
  openLink(href: string, key?: string): Promise<void>;
  resolve(
    action: 'load-disk' | 'keep-local' | 'save-copy',
    files: { file: WorkspaceFile; path: string }[],
    key?: string,
  ): Promise<boolean>;
  setDefaults(): Promise<void>;
  onOpenWorkspaceFile(
    listener: (target: WorkspaceFileOpenTarget) => Promise<void>,
  ): () => void;
}
