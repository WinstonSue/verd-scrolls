import { createHash, randomUUID } from 'node:crypto';
import {
  collectWorkspaceAssetIds,
  parseWorkspaceMarkdownFile,
  type WorkspaceFile,
  isCanvasPath,
  isDocumentPath,
  isMarkdownPath,
  isWorkspaceContentPath,
  normalizeWorkspacePath,
  normalizeResourceKey,
  type WorkspaceHostSnapshot,
  type CommitRequest,
} from '@w-sue/verd-board-app/headless';

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('共享请求无效或未获授权');
}
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function visible(path: string, dir = false) {
  return (
    typeof path === 'string' &&
    !!path &&
    !path
      .split('/')
      .some(
        (part) =>
          !part ||
          part.startsWith('.') ||
          /^(skills|node_modules|agents?\.md|skill\.md)$/i.test(part),
      ) &&
    !/[\\:]/.test(path) &&
    Array.from(path).every((c) => c.charCodeAt(0) >= 32) &&
    normalizeWorkspacePath(path) === path &&
    isWorkspaceContentPath(path) &&
    (dir || isCanvasPath(path) || isDocumentPath(path) || isMarkdownPath(path))
  );
}
export function project(s: WorkspaceHostSnapshot): WorkspaceHostSnapshot {
  const entries = s.entries.filter((e) =>
    visible(e.path, e.kind === 'directory'),
  );
  const paths = new Set(
    entries.filter((e) => e.kind === 'file').map((e) => e.path),
  );
  const valid = (p: { path: string }) => paths.has(p.path);
  const files: WorkspaceFile[] = [];
  for (const row of [...s.canvases, ...(s.documents ?? [])])
    if (valid(row) && row.file) files.push(row.file);
  for (const row of s.markdowns ?? [])
    if (valid(row) && row.content?.includes('verd'))
      files.push(parseWorkspaceMarkdownFile(row.path, row.content));
  const assets = collectWorkspaceAssetIds(files);
  return {
    entries,
    config: { version: 0, value: { workspaceInitialized: true } },
    session: null,
    trash: [],
    diagnostics: [],
    canvases: s.canvases
      .filter(valid)
      .map(({ path, file, version }) => ({ path, file, version })),
    documents: s.documents
      ?.filter(valid)
      .map(({ path, file, version }) => ({ path, file, version })),
    markdowns: s.markdowns
      ?.filter(valid)
      .map(({ path, content, version }) => ({ path, content, version })),
    resources: s.resources?.filter(
      (r) => r.key.startsWith('assets/') && assets.has(r.key.slice(7)),
    ),
  };
}
export function contentRequest(input: CommitRequest, grant: string) {
  check(
    input &&
      typeof input.transactionId === 'string' &&
      input.transactionId.length < 256,
  );
  check(
    Object.keys(input).every(
      (k) =>
        [
          'transactionId',
          'writes',
          'resourceWrites',
          'mkdirs',
          'moves',
          'trash',
        ].includes(k) || input[k as keyof CommitRequest] === undefined,
    ),
  );
  const req: CommitRequest = {
    transactionId: hash(grant + '\0' + input.transactionId),
  };
  for (const kind of ['writes', 'resourceWrites'] as const) {
    if (input[kind])
      req[kind] = input[kind].map(({ path, content, expectedVersion }) => {
        check(
          kind === 'writes'
            ? visible(path)
            : normalizeResourceKey(path) === path &&
                path.startsWith('assets/') &&
                expectedVersion === null,
        );
        check(typeof content === 'string' || content instanceof Uint8Array);
        check(expectedVersion === null || typeof expectedVersion === 'string');
        return { path, content, expectedVersion };
      });
  }
  req.mkdirs = input.mkdirs?.map((path) => {
    check(visible(path, true));
    return path;
  });
  req.moves = input.moves?.map(({ from, to, expectedVersion }) => {
    check(visible(from) && visible(to) && typeof expectedVersion === 'string');
    return { from, to, expectedVersion };
  });
  req.trash = input.trash?.map(({ path, expectedVersion }) => {
    check(visible(path) && typeof expectedVersion === 'string');
    return { path, expectedVersion };
  });
  return req;
}

export class FileOwners {
  private requests = new Map<
    string,
    { ticket: string; owner: string; client: string; until: number }
  >();
  private continuation?: { path: string; by: string; until: number };
  presence(
    id: string,
    req: PresenceRequest,
    editable: boolean,
    now = Date.now(),
  ): Presence {
    const { path, action } = req;
    const result: Presence = { shared: true };
    const link = this.continuation;
    if (link && link.by !== id && link.until > now) result.target = link.path;
    if (!path) return result;
    check(visible(path));
    if (action === 'publish') {
      check(editable);
      this.continuation = { by: id, path, until: now + 600000 };
    }
    let held = this.owners.get(path);
    if (held && held.until <= now) {
      this.owners.delete(path);
      held = undefined;
    }
    let pending = this.requests.get(path);
    if (pending && (pending.until <= now || pending.owner !== held?.id)) {
      this.requests.delete(path);
      pending = undefined;
    }
    if (!editable) return result;
    if (held?.id === id) {
      if (action === 'accept' || action === 'decline') {
        check(pending && pending.ticket === req.ticket);
        if (action === 'accept')
          this.owners.set(path, { id: pending.client, until: now + 45000 });
        this.requests.delete(path);
      } else if (action === 'release') {
        this.owners.delete(path);
        this.requests.delete(path);
      } else {
        held.until = now + 45000;
        result.ticket = pending?.ticket;
      }
    } else if (held && action === 'request' && !pending) {
      this.requests.set(path, {
        ticket: newId(),
        owner: held.id,
        client: id,
        until: now + 45000,
      });
    }
    const current = this.owners.get(path);
    result.blocked = !!current && current.id !== id;
    result.waiting = this.requests.get(path)?.client === id;
    return result;
  }
  private owners = new Map<string, { id: string; until: number }>();
  acquire(id: string, req: CommitRequest, now = Date.now()) {
    const paths = [
      ...(req.writes ?? []).map((w) => w.path),
      ...(req.moves ?? []).flatMap((m) => [m.from, m.to]),
      ...(req.trash ?? []).map((t) => t.path),
    ];
    for (const [key, v] of this.owners)
      if (v.until <= now) this.owners.delete(key);
    if (
      paths.some((p) => {
        const owner = this.owners.get(p);
        return owner && owner.id !== id;
      })
    )
      return false;
    for (const p of paths) this.owners.set(p, { id, until: now + 45000 });
    return true;
  }
  release(id: string) {
    for (const [path, r] of this.requests)
      if (r.client === id || r.owner === id) this.requests.delete(path);
    for (const [key, v] of this.owners)
      if (v.id === id) this.owners.delete(key);
  }
}
export const newId = () => randomUUID();

export interface PresenceRequest {
  path?: string;
  action: 'poll' | 'request' | 'accept' | 'decline' | 'publish' | 'release';
  ticket?: string;
}
export interface Presence {
  blocked?: boolean;
  waiting?: boolean;
  ticket?: string;
  target?: string;
  shared?: boolean;
  offline?: boolean;
}
