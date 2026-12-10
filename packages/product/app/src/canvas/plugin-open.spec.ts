import { createCellRegistry } from '@w-sue/board-core';
import {
  createUmlPlugin,
  createUmlSequenceFrameSnapshot,
} from '@w-sue/board-uml';
import { expect, it, vi } from 'vitest';
import { frameFileFor } from '@w-sue/verd-board-workspace';
import { createMemoryWorkspaceHost } from '@w-sue/verd-board-workspace';
import { openWorkspaceSession } from '@w-sue/verd-board-workspace';
import { createCanvasSession } from './canvas-session';
it('refuses a missing domain with diagnostics and zero writes, then opens the same native bytes after installation', async () => {
  const host = createMemoryWorkspaceHost(),
    handle = (await host.openWorkspace({ path: 'plugin-open' }))!;
  const value = createUmlSequenceFrameSnapshot('uml-file', 'sequence-root');
  const source = JSON.stringify(frameFileFor(value.store, 'uml-file'));
  await host.commit(handle, {
    transactionId: 'seed',
    writes: [{ path: 'uml.verd', content: source, expectedVersion: null }],
  });
  const commits = vi.spyOn(host, 'commit');
  const registry = createCellRegistry({ plugins: [] });
  const session = await openWorkspaceSession(host, handle, { registry });
  const canvas = createCanvasSession({ session, registry });
  const result = canvas.openFile('uml-file');
  expect(result.ok).toBe(false);
  // Workspace validation now isolates unavailable plugins before an editor opens.
  expect(session.getState().failedFiles.get('uml.verd')).toMatchObject({
    fileId: 'uml-file',
    diagnostics: expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringContaining('uml-sequence-root'),
      }),
    ]),
  });
  expect(canvas.active()).toBeUndefined();
  await session.flush();
  expect(commits).not.toHaveBeenCalled();
  expect(
    new TextDecoder().decode((await host.readFile(handle, 'uml.verd')).content),
  ).toBe(source);
  canvas.dispose();
  session.dispose();
  const installed = createCellRegistry({ plugins: [createUmlPlugin()] });
  const reopened = await openWorkspaceSession(host, handle, {
    registry: installed,
  });
  const editor = createCanvasSession({
    session: reopened,
    registry: installed,
  });
  expect(editor.openFile('uml-file')).toMatchObject({ ok: true });
  expect(commits).not.toHaveBeenCalled();
  expect(
    new TextDecoder().decode((await host.readFile(handle, 'uml.verd')).content),
  ).toBe(source);
  editor.dispose();
  reopened.dispose();
});
