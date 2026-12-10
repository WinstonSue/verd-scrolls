import {
  topLevelPaths,
  type WorkspaceSession,
  type WorkspaceTrashMeta,
} from '@w-sue/verd-board-workspace';

const moves = new WeakMap<WorkspaceSession, Promise<unknown>>();

/** Confirm staged file moves and correlate durable entries with the selected roots. */
export function captureTrashMove<Result extends { ok: boolean }>(
  session: WorkspaceSession,
  paths: readonly string[],
  move: () => Promise<Result>,
  report: (session: WorkspaceSession, entries: WorkspaceTrashMeta[]) => void,
): Promise<Result> {
  const previous = moves.get(session);
  const task = (async () => {
    await previous?.catch(() => {});
    const before = new Set(
      session.getState().trash.map(({ entryId }) => entryId),
    );
    const result = await move();
    if (!result.ok || !(await session.flush())) return result;
    const additions = session
      .getState()
      .trash.filter(({ entryId }) => !before.has(entryId));
    const roots = topLevelPaths([...paths]);
    const matched = roots.flatMap((path) => {
      const entries = additions.filter(
        ({ originalPath }) => originalPath === path,
      );
      return entries.length === 1 ? entries : [];
    });
    if (matched.length && matched.length === roots.length)
      report(session, matched);
    return result;
  })();
  moves.set(session, task);
  return task;
}
