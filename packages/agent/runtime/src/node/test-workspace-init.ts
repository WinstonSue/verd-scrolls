import { editWorkspaceLease } from './authoring-lease';
import { initializeWorkspaceProject as initializeProject } from './workspace-init';
import { initializePatternWorkspace as initializePatterns } from './pattern-workspace';

/** Test fixture setup follows the same explicit ownership contract as external SDK callers. */
export async function initializeWorkspaceProject(
  root: string,
  options: Parameters<typeof initializeProject>[1] = {},
) {
  if (options.editCredential) return initializeProject(root, options);
  const { credential } = await editWorkspaceLease(root, {
    type: 'acquire',
    ownerId: 'test-fixture-init',
  });
  if (!credential) throw new Error('Missing fixture credential');
  try {
    return await initializeProject(root, {
      ...options,
      editCredential: credential,
    });
  } finally {
    await editWorkspaceLease(root, { type: 'release', credential });
  }
}

export async function initializePatternWorkspace(
  root: string,
  options: Parameters<typeof initializePatterns>[1] = {},
) {
  const { credential } = await editWorkspaceLease(root, {
    type: 'acquire',
    ownerId: 'test-fixture-patterns',
  });
  if (!credential) throw new Error('Missing fixture credential');
  try {
    return await initializePatterns(root, {
      ...options,
      editCredential: credential,
    });
  } finally {
    await editWorkspaceLease(root, { type: 'release', credential });
  }
}
