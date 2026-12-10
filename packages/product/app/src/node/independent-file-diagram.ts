import { constants, type Stats } from 'node:fs';
import { open } from 'node:fs/promises';
import {
  diagramKindOf,
  isCanvasPath,
  isFrameFileV2,
  WORKSPACE_PACKAGE_MAX_JSON_BYTES,
  type DiagramKind,
} from '@w-sue/verd-board-workspace';

function rootDiagram(value: unknown): DiagramKind | undefined {
  if (isFrameFileV2(value)) return diagramKindOf(value);
  if (!value || typeof value !== 'object') return undefined;
  const bundle = value as Record<string, unknown>;
  if (
    bundle['format'] !== 'verd-canvas-bundle' ||
    (bundle['version'] !== 1 && bundle['version'] !== 2) ||
    !Array.isArray(bundle['files'])
  )
    return undefined;
  const rootId = bundle['rootFileId'];
  const files: unknown[] = bundle['files'];
  const root =
    typeof rootId === 'string'
      ? files.find((file) => isFrameFileV2(file) && file.frame.id === rootId)
      : bundle['version'] === 1
        ? files[0]
        : undefined;
  return isFrameFileV2(root) ? diagramKindOf(root) : undefined;
}

const fingerprint = ({ dev, ino, size, mtimeMs, ctimeMs }: Stats) =>
  `${dev}:${ino}:${size}:${mtimeMs}:${ctimeMs}`;
const cache = new Map<
  string,
  { version: string; diagram: Promise<DiagramKind | undefined> }
>();
let lastRead = Promise.resolve();

export function readIndependentFileDiagram(source: string, stat: Stats) {
  if (
    !isCanvasPath(source) ||
    !stat.isFile() ||
    stat.size > WORKSPACE_PACKAGE_MAX_JSON_BYTES
  )
    return Promise.resolve(undefined);
  const version = fingerprint(stat);
  const previous = cache.get(source);
  if (previous?.version === version) return previous.diagram;

  // Packages may be large. Read one at a time and inspect only the root file.
  const diagram = lastRead.then(async () => {
    try {
      const file = await open(
        source,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
      );
      try {
        const current = await file.stat();
        if (!current.isFile() || fingerprint(current) !== version) return;
        const content = await file.readFile('utf8');
        if (fingerprint(await file.stat()) !== version) return;
        return rootDiagram(JSON.parse(content));
      } finally {
        await file.close();
      }
    } catch {
      return undefined;
    }
  });
  lastRead = diagram.then(() => undefined);
  cache.delete(source);
  cache.set(source, { version, diagram });
  if (cache.size > 256) cache.delete(cache.keys().next().value!);
  return diagram;
}
