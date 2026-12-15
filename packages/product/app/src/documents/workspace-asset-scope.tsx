import {
  createDocumentFoldingRegistry,
  DocumentResourcesContext,
  type DocumentAttachment,
} from '@w-sue/board-react-text';
import {
  createRelativeWorkspaceLink,
  parseAssetLink,
  resolveRelativeWorkspaceLink,
} from '@w-sue/board-common';
import { storeAttachment } from '@w-sue/verd-board-workspace';
import { AttachmentCard, ResourceReader, WebResource } from './resource-reader';
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import { DocumentAssetContext } from '@w-sue/board-react-text';
import type { WorkspaceSession } from '@w-sue/verd-board-workspace';

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
};

const IMAGE_EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
};

async function shortDigestHex(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle?.digest) {
    const hash = await globalThis.crypto.subtle.digest(
      'SHA-256',
      bytes as BufferSource,
    );
    return [...new Uint8Array(hash)]
      .slice(0, 4)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (const byte of bytes) h = Math.imul(h ^ byte, 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Stores a pasted/inserted image for a workspace `.md` file into workspace root
 * `assets/<stem>-<hash8>.<ext>` and returns a clean relative Markdown path
 * (e.g. `./assets/diagram-1a2b3c4d.png` or `../assets/diagram-1a2b3c4d.png`).
 */
export async function storeWorkspaceMarkdownImage(
  session: WorkspaceSession,
  sourcePath: string,
  file: File,
): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new Error('图片超过 10 MiB 大小限制');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const rawName = file.name || 'image';
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(rawName);
  const extFromName = extMatch?.[1]?.toLowerCase();
  const ext =
    (extFromName && IMAGE_MIME_BY_EXT[extFromName] ? extFromName : undefined) ??
    IMAGE_EXT_BY_MIME[file.type.toLowerCase()] ??
    'png';
  const stemRaw = rawName.replace(/\.[^.]+$/, '');
  const stem =
    stemRaw
      .trim()
      .replace(/[/\\:*?"<>|#%]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'image';
  const digest = await shortDigestHex(bytes);
  const targetPath = `assets/${stem}-${digest}.${ext}`;
  const receipt = await session.writeWorkspaceFiles([
    { path: targetPath, content: bytes, expectedVersion: null },
  ]);
  if (receipt.outcome !== 'applied' && receipt.reason !== 'target-exists') {
    throw new Error(`保存图片失败: ${receipt.reason ?? 'unknown'}`);
  }
  return createRelativeWorkspaceLink(sourcePath, targetPath);
}

/**
 * Per-document asset scope that resolves relative Markdown image paths
 * (e.g. `./assets/foo.png`, `../assets/bar.png`) against `sourcePath` via
 * `session.readRawFile`, while delegating `verd-asset:` & external URLs to
 * the parent `WorkspaceAssetScope`.
 */
export function DocumentRelativeAssetScope({
  session,
  sourcePath,
  children,
}: {
  session: WorkspaceSession;
  sourcePath: string;
  children: ReactNode;
}) {
  const parentResolve = useContext(DocumentAssetContext);
  const cache = useMemo(
    () => ({ session, sourcePath, urls: new Map<string, Promise<string>>() }),
    [session, sourcePath],
  ).urls;
  useEffect(
    () => () => {
      for (const promise of cache.values())
        void promise.then(
          (url) => URL.revokeObjectURL(url),
          () => {},
        );
      cache.clear();
    },
    [cache],
  );
  const resolve = useCallback(
    async (source: string): Promise<string> => {
      if (
        !source ||
        source.startsWith('verd-asset:') ||
        source.startsWith('data:') ||
        source.startsWith('blob:') ||
        /^https?:\/\//i.test(source)
      ) {
        return parentResolve ? parentResolve(source) : source;
      }
      const rel = resolveRelativeWorkspaceLink(source, sourcePath);
      if (!rel) return parentResolve ? parentResolve(source) : source;
      let pending = cache.get(rel.path);
      if (!pending) {
        pending = (async () => {
          const raw = await session.readRawFile(rel.path);
          const ext = rel.path.split('.').pop()?.toLowerCase() ?? '';
          const mime = IMAGE_MIME_BY_EXT[ext] ?? 'application/octet-stream';
          return URL.createObjectURL(
            new Blob([raw.content as BlobPart], { type: mime }),
          );
        })();
        cache.set(rel.path, pending);
      }
      return pending;
    },
    [cache, parentResolve, session, sourcePath],
  );
  return (
    <DocumentAssetContext.Provider value={resolve}>
      {children}
    </DocumentAssetContext.Provider>
  );
}
export function WorkspaceAssetScope({
  session,
  children,
  onResolver,
}: {
  session: WorkspaceSession;
  children: ReactNode;
  onResolver?(
    resolve: import('@w-sue/board-react-text').DocumentAssetResolver,
  ): void;
}) {
  const [reading, setReading] = useState<{
    value: DocumentAttachment;
    page?: number;
  } | null>(null);
  // Each workspace owns its blob URLs, even when the component is reused.
  const cache = useMemo(
    () => ({ session, urls: new Map<string, Promise<string>>() }),
    [session],
  ).urls;
  useEffect(
    () => () => {
      for (const promise of cache.values())
        void promise.then(
          (url) => URL.revokeObjectURL(url),
          () => {},
        );
      cache.clear();
    },
    [cache],
  );
  const resolve = useMemo(
    () => async (source: string) => {
      if (!source.startsWith('verd-asset:')) return source;
      let pending = cache.get(source);
      if (!pending) {
        pending = (async () => {
          const path = source.slice(11);
          if (!/^\.verd-resources\/assets\/[a-z0-9]+\.[a-z0-9]+$/.test(path))
            throw new Error('Invalid attachment address');
          const raw = await session.readRawFile(path);
          const extension = path.split('.').pop();
          const mime =
            extension === 'jpg' || extension === 'jpeg'
              ? 'image/jpeg'
              : `image/${extension}`;
          return URL.createObjectURL(
            new Blob([raw.content as BlobPart], { type: mime }),
          );
        })();
        cache.set(source, pending);
      }
      return pending;
    },
    [cache, session],
  );
  const foldingFor = useMemo(() => {
    const pending = new Map<string, ReadonlyMap<string, boolean>>();
    return createDocumentFoldingRegistry({
      read(key) {
        const folds = session.getState().session.documentFolds;
        return Object.entries(
          folds && Object.hasOwn(folds, key) ? folds[key] : {},
        );
      },
      write(key, values) {
        const first = !pending.size;
        pending.set(key, values);
        if (!first) return;
        queueMicrotask(() => {
          const state = session.getState().session;
          const documentFolds = {
            ...state.documentFolds,
            ...Object.fromEntries(
              [...pending].map(([id, view]) => [id, Object.fromEntries(view)]),
            ),
          };
          pending.clear();
          session.setSessionState({ ...state, documentFolds });
        });
      },
    });
  }, [session]);
  const resourceHost = useMemo(
    () => ({
      foldingFor,
      acquire: async (value: DocumentAttachment) => {
        if (
          !/^verd-asset:\.verd-resources\/assets\/[a-f0-9]{64}\.[a-z0-9]+$/.test(
            value.src,
          )
        )
          throw new Error('Invalid attachment');
        const raw = await session.readRawFile(value.src.slice(11));
        const url = URL.createObjectURL(
          new Blob([raw.content as BlobPart], { type: value.mime }),
        );
        let released = false;
        return {
          url,
          mime: value.mime,
          size: raw.content.byteLength,
          release() {
            if (!released) {
              released = true;
              URL.revokeObjectURL(url);
            }
          },
        };
      },
      store: (file: File) => storeAttachment(session, file),
      renderAttachment: (value: DocumentAttachment) => (
        <AttachmentCard value={value} onOpen={() => setReading({ value })} />
      ),
      renderWebEmbed: (
        value: {
          url: string;
          title: string;
          caption?: string;
          width?: number;
          height?: number;
        },
        preview: boolean,
      ) => <WebResource {...value} preview={preview} />,
    }),
    [session, foldingFor],
  );
  useEffect(() => {
    setReading(null);
  }, [session]);
  const resourceResolve = useCallback(
    async (source: string) => {
      const raw = await session.readRawFile(source.slice(11));
      const ext = source.split('.').pop();
      const mime =
        reading?.value.mime ||
        (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream');
      return URL.createObjectURL(
        new Blob([raw.content as BlobPart], { type: mime }),
      );
    },
    [session, reading?.value.mime],
  );
  const resolveReading = resourceResolve;
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if ((event.target as Element)?.closest?.('[data-version-preview]'))
        return;
      const link = (event.target as Element)?.closest?.('a');
      const target = link && parseAssetLink(link.getAttribute('href') || '');
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setReading({
        value: {
          src: 'verd-asset:.verd-resources/assets/' + target.assetId,
          name: target.assetId,
          mime: target.assetId.endsWith('.pdf')
            ? 'application/pdf'
            : 'application/octet-stream',
          size: 0,
        },
        page: target.page,
      });
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [session]);
  onResolver?.(resolve);
  return (
    <DocumentAssetContext.Provider value={resolve}>
      <DocumentResourcesContext.Provider value={resourceHost}>
        {children}
        {reading && (
          <ResourceReader
            key={reading.value.src + ':' + reading.page}
            value={reading.value}
            page={reading.page}
            resolve={resolveReading}
            onClose={() => {
              setReading(null);
            }}
          />
        )}
      </DocumentResourcesContext.Provider>
    </DocumentAssetContext.Provider>
  );
}
