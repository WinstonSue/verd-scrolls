import { createFsWorkspaceHost } from './workspace-host-fs';
import { readWorkspaceProjectContext } from './workspace-project';
import type { WorkspaceEditCredential } from '@w-sue/verd-board-workspace';
import { checkedAuthoringLease } from './authoring-lease';
import {
  withWorkspaceLock,
  assertWorkspaceEditAccessUnlocked,
} from '@w-sue/verd-board-file-workspace';
import { migrateWorkspaceMetadataUnlocked } from './workspace-metadata';

/** Explicitly mutating counterpart of context/doctor; Desktop uses the same host open path. */
export async function initializeWorkspaceProject(
  root: string,
  options: {
    name?: string;
    resources?: string;
    editCredential?: WorkspaceEditCredential;
  } = {},
) {
  await checkedAuthoringLease(root, options.editCredential);
  await withWorkspaceLock(root, async () => {
    await assertWorkspaceEditAccessUnlocked(
      root,
      { credential: options.editCredential },
      'agent',
    );
    await migrateWorkspaceMetadataUnlocked(root);
  });
  const host = createFsWorkspaceHost({
    defaultRoot: () => root,
    sharedResources: options.resources ? () => options.resources! : undefined,
    initializeAgent: true,
    editActor: 'agent',
    editLease: () => options.editCredential,
  });
  const handle = await host.openWorkspace({
    path: root,
    create: true,
    name: options.name,
  });
  if (!handle) throw new Error('Workspace could not be initialized');
  try {
    const context = await readWorkspaceProjectContext(root);
    const snapshot = await host.readSnapshot(handle);
    return { ...context, agent: snapshot.agent ?? context.agent };
  } finally {
    await host.closeWorkspace(handle);
  }
}
