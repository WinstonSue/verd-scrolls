/** Workspace identities are opaque; links never contain filesystem paths. */
export type WorkspaceFileTarget =
  | { kind: 'file'; fileId: string }
  | { kind: 'heading'; fileId: string; slug: string }
  | { kind: 'cell'; fileId: string; cellId: string };

export type WorkspaceTarget =
  WorkspaceFileTarget | { kind: 'folder'; folderId: string };

const valid = (value: string) =>
  !!value &&
  ![...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
const decode = (value: string): string | null => {
  try {
    const decoded = decodeURIComponent(value);
    return decoded && !valid(decoded) ? null : decoded;
  } catch {
    return null;
  }
};

export function createWorkspaceLink(target: WorkspaceTarget): string {
  if (target.kind === 'folder') {
    if (!valid(target.folderId))
      throw new Error('Invalid workspace folder identity');
    return `verd://folder/${encodeURIComponent(target.folderId)}`;
  }
  if (!valid(target.fileId)) throw new Error('Invalid workspace file identity');
  const anchor =
    target.kind === 'cell'
      ? `cell:${target.cellId}`
      : target.kind === 'heading'
        ? target.slug
        : '';
  if (
    target.kind !== 'file' &&
    !valid(target.kind === 'cell' ? target.cellId : target.slug)
  )
    throw new Error('Invalid workspace link target');
  return `verd://file/${encodeURIComponent(target.fileId)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;
}

export function parseWorkspaceLink(
  href: string,
  sourceFileId?: string,
): WorkspaceTarget | null {
  if (!href || href.trim() !== href || !valid(href)) return null;
  const folder = /^verd:\/\/folder\/([^/?#]+)$/i.exec(href);
  if (folder) {
    const folderId = decode(folder[1]);
    return folderId ? { kind: 'folder', folderId } : null;
  }
  let fileId: string | null, fragment: string | null;
  if (href.startsWith('#')) {
    fileId = sourceFileId && valid(sourceFileId) ? sourceFileId : null;
    fragment = decode(href.slice(1));
  } else {
    const match = /^verd:\/\/file\/([^/?#]+)(?:#(.*))?$/i.exec(href);
    if (!match) return null;
    fileId = decode(match[1]);
    fragment = decode(match[2] ?? '');
  }
  if (!fileId || fragment === null) return null;
  if (!fragment) return { kind: 'file', fileId };
  if (fragment.startsWith('cell:')) {
    const cellId = fragment.slice(5);
    return valid(cellId) ? { kind: 'cell', fileId, cellId } : null;
  }
  return { kind: 'heading', fileId, slug: fragment };
}

export interface WorkspaceLinkRemapContext {
  idMap: ReadonlyMap<string, string>;
  sourceFileId?: string;
  targetFileId?: string;
  targetOwnerOf?(cellId: string): string | undefined;
}
export function remapWorkspaceLink(
  href: string,
  context: WorkspaceLinkRemapContext,
): string {
  const target = parseWorkspaceLink(href, context.sourceFileId);
  if (!target || target.kind === 'folder') return href;
  let next: WorkspaceFileTarget;
  if (target.kind === 'cell') {
    // A copied link to a target outside the copied fragment still points at
    // the original target, even when its containing file was duplicated.
    if (!context.idMap.has(target.cellId))
      return href.startsWith('#') &&
        context.sourceFileId &&
        (context.targetFileId
          ? context.targetFileId !== context.sourceFileId
          : context.idMap.has(context.sourceFileId))
        ? createWorkspaceLink(target)
        : href;
    const cellId = context.idMap.get(target.cellId) ?? target.cellId;
    next = {
      ...target,
      cellId,
      fileId: context.idMap.has(target.cellId)
        ? (context.targetOwnerOf?.(cellId) ??
          context.idMap.get(target.fileId) ??
          target.fileId)
        : (context.idMap.get(target.fileId) ?? target.fileId),
    };
  } else
    next = {
      ...target,
      fileId: context.idMap.get(target.fileId) ?? target.fileId,
    };
  if (
    (!href.startsWith('#') ||
      !context.sourceFileId ||
      !(context.targetFileId
        ? context.targetFileId !== context.sourceFileId
        : context.idMap.has(context.sourceFileId))) &&
    next.fileId === target.fileId &&
    (target.kind !== 'cell' ||
      (next.kind === 'cell' && next.cellId === target.cellId))
  )
    return href;
  return createWorkspaceLink(next);
}

/** External navigation stays separate from workspace target parsing. */
export function parseExternalLink(href: string): string | null {
  if (!href || href.trim() !== href || !valid(href)) return null;
  try {
    const url = new URL(href);
    return ['http:', 'https:'].includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export interface RelativeWorkspaceLink {
  /** Normalized workspace-relative POSIX path (e.g. "docs/design.md"). */
  path: string;
  /** Optional decoded heading slug without leading "#". */
  slug?: string;
}

const SCHEME_PREFIX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const INTERNAL_ROOT_SEGMENTS = new Set([
  '.git',
  '.verdscrolls',
  '.verdboard',
  '.verd-resources',
]);

/**
 * Resolves a standard relative Markdown href (e.g. `./design.md#overview`,
 * `../diagrams/arch.verd`, `assets/pic.png`) relative to `sourcePath` inside
 * a workspace. Returns null for URLs with schemes, pure `#hash` anchors,
 * query-only links, or paths escaping the workspace root / entering internal dirs.
 */
export function resolveRelativeWorkspaceLink(
  href: string,
  sourcePath: string,
): RelativeWorkspaceLink | null {
  if (!href || href.trim() !== href || !valid(href)) return null;
  if (
    href.startsWith('#') ||
    href.startsWith('//') ||
    href.startsWith('/') ||
    SCHEME_PREFIX.test(href)
  )
    return null;
  const hashIndex = href.indexOf('#');
  const rawPath = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const rawFragment = hashIndex >= 0 ? href.slice(hashIndex + 1) : '';
  const queryIndex = rawPath.indexOf('?');
  const pathWithoutQuery =
    queryIndex >= 0 ? rawPath.slice(0, queryIndex) : rawPath;
  if (!pathWithoutQuery) return null;
  const decodedPath = decode(pathWithoutQuery);
  if (!decodedPath || decodedPath.includes('\\')) return null;
  const fragment = rawFragment ? decode(rawFragment) : '';
  if (fragment === null) return null;

  const baseSegments = sourcePath.split('/').filter(Boolean);
  baseSegments.pop(); // drop source file name
  const combined = [...baseSegments];
  for (const part of decodedPath.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!combined.length) return null;
      combined.pop();
      continue;
    }
    if (part.includes('\0') || part.includes('\\')) return null;
    combined.push(part);
  }
  if (!combined.length) return null;
  if (
    combined.some((seg) => INTERNAL_ROOT_SEGMENTS.has(seg.toLowerCase())) ||
    combined[0].includes(':')
  )
    return null;
  const resolved = combined.join('/');
  return fragment ? { path: resolved, slug: fragment } : { path: resolved };
}

const encodeRelativeSegment = (segment: string) =>
  segment.replace(/[\s%#?()<>"'\\]/g, (char) => encodeURIComponent(char));

/**
 * Computes a clean POSIX relative Markdown link from `sourcePath` to
 * `targetPath` (e.g. `./guide.md#intro`, `../assets/diagram.png`).
 */
export function createRelativeWorkspaceLink(
  sourcePath: string,
  targetPath: string,
  slug?: string,
): string {
  const fromDir = sourcePath.split('/').filter(Boolean);
  fromDir.pop();
  const toParts = targetPath.split('/').filter(Boolean);
  let common = 0;
  while (
    common < fromDir.length &&
    common < toParts.length &&
    fromDir[common] === toParts[common]
  )
    common += 1;
  const up = Array.from({ length: fromDir.length - common }, () => '..');
  const down = toParts.slice(common).map(encodeRelativeSegment);
  const rel = [...up, ...down];
  const joined = up.length ? rel.join('/') : `./${down.join('/')}`;
  return slug ? `${joined}#${encodeRelativeSegment(slug)}` : joined;
}
