import type { BoardTextNode } from '@w-sue/board-common';
import {
  isFrameCell,
  validateCellStore,
  type CellStore,
  type FrameSnapshot,
} from '@w-sue/board-core';
import { parseMarkdownToFrameSnapshot } from '@w-sue/board-markdown-to-board';
import {
  parseMermaidToArchitectureFrame,
  parseMermaidToWorkflowFrame,
} from '@w-sue/board-mermaid-to-board';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createTestCellRegistry } from '../../../../../tests/fixtures/plugins/registry';
import { isDocumentFileV1 } from '@w-sue/verd-board-workspace';
import {
  assembleWorkspaceStore,
  isFrameFileV2,
  parseFrameExport,
  partitionCellStore,
  remapImportedFiles,
  validateFrameFiles,
  type FrameFileV2,
} from '@w-sue/verd-board-workspace';

/**
 * The native AI specification embeds every import fixture as a real codeBlock.
 * Each fixture must match one block byte-for-byte (modulo trailing whitespace)
 * and pass the real validators/parsers used at import time. No Markdown fence
 * metadata or exported documentation is needed.
 */
const examplesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../tests/fixtures/ai-canvas',
);
const specPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../workspace/文档/指南/AI画布数据规范.verd-doc.json',
);

const readExample = (name: string) =>
  readFileSync(path.join(examplesDir, name), 'utf8');
const readJson = (name: string) => JSON.parse(readExample(name)) as unknown;

const registry = () => {
  const next = createTestCellRegistry();

  return next;
};

const isSnapshot = (value: unknown): value is FrameSnapshot => {
  const store = (value as FrameSnapshot | undefined)?.store;
  return (
    !!value &&
    typeof value === 'object' &&
    !!store &&
    typeof store.rootId === 'string' &&
    isFrameCell(store.cells?.[store.rootId])
  );
};

const frameFiles = [
  'whiteboard-basic.verd.json',
  'whiteboard-advanced.verd.json',
  'mind-map.verd.json',
  'workflow-dag.verd.json',
  'workflow-process.verd.json',
  'architecture.verd.json',
  'uml-class.verd.json',
  'uml-sequence.verd.json',
];
const bundleFile = 'bundle-multi-canvas.verd.json';
const snapshotFile = 'snapshot-nested-frames.frame.json';
const textFiles = [
  'mind-map.md',
  'workflow-dag.mmd',
  'architecture.mmd',
  'uml-class.mmd',
  'uml-sequence.mmd',
];
const documentFile = 'document-rich-resources.verd-doc.json';
const allFiles = [
  ...frameFiles,
  bundleFile,
  snapshotFile,
  ...textFiles,
  documentFile,
];

describe('native AI specification embedded blocks', () => {
  it('embeds every example file exactly', () => {
    const spec: unknown = JSON.parse(readFileSync(specPath, 'utf8'));
    expect(isDocumentFileV1(spec)).toBe(true);
    if (!isDocumentFileV1(spec))
      throw new Error('Invalid native specification');
    expect(spec.id).toBe('project-doc:guides/ai-canvas-data-spec');
    expect(spec.text.id).toBe(spec.id);
    expect(readdirSync(examplesDir).sort()).toEqual([...allFiles].sort());

    const blocks: string[] = [];
    const textOf = (node: BoardTextNode): string =>
      node.text ?? (node.content ?? []).map(textOf).join('');
    const collect = (node: BoardTextNode) => {
      if (node.type === 'codeBlock') blocks.push(textOf(node).trimEnd());
      else node.content?.forEach(collect);
    };
    collect(spec.text.content);
    for (const file of allFiles) {
      const content = readExample(file).trimEnd();
      expect(
        blocks.filter((block) => block === content),
        file,
      ).toHaveLength(1);
    }
  });
});

describe('standalone document example', () => {
  it('preserves document-only resource nodes in native JSON', () => {
    const value = readJson(documentFile);
    expect(isDocumentFileV1(value)).toBe(true);
    if (!isDocumentFileV1(value)) throw new Error('Invalid document fixture');
    expect(value.text.id).toBe(value.id);
    expect(value.text.content.content?.map((node) => node.type)).toEqual([
      'heading',
      'paragraph',
      'details',
      'attachment',
      'webEmbed',
    ]);
  });
});

describe('FrameFileV2 examples', () => {
  it.each(frameFiles)('%s validates as a file and round-trips', (name) => {
    const file = readJson(name);
    expect(isFrameFileV2(file)).toBe(true);
    const typed = file as FrameFileV2;
    expect(validateFrameFiles([typed], registry())).toEqual([]);
    const { store, diagnostics } = assembleWorkspaceStore([typed], registry());
    expect(diagnostics).toEqual([]);
    const partitioned = partitionCellStore(store).files;
    expect(partitioned).toHaveLength(1);
    expect(partitioned[0]).toEqual(typed);
  });
});

describe('bundle and snapshot examples', () => {
  it('bundle parses, validates and assembles both canvases', () => {
    const files = parseFrameExport(readJson(bundleFile));
    expect(files).not.toBeNull();
    expect(files).toHaveLength(2);
    expect(validateFrameFiles(files!, registry())).toEqual([]);
    const { store, diagnostics } = assembleWorkspaceStore(files!, registry());
    expect(diagnostics).toEqual([]);
    expect(isFrameCell(store.cells['canvas-overview'])).toBe(true);
    expect(isFrameCell(store.cells['canvas-detail'])).toBe(true);
  });

  it('remaps imported bundle ids on collision without breaking references', () => {
    const files = parseFrameExport(readJson(bundleFile))!;
    const existing = new Set(
      files.flatMap((file) => [file.frame.id, ...Object.keys(file.cells)]),
    );
    const remapped = remapImportedFiles(
      files,
      (id) => existing.has(id),
      (() => {
        let sequence = 0;
        return () => `imported-${++sequence}`;
      })(),
    );
    expect(remapped[0].frame.id).not.toBe('canvas-overview');
    expect(validateFrameFiles(remapped, registry())).toEqual([]);
    const reference = Object.values(remapped[0].cells).find(
      (cell) => cell.kind === 'frame-reference',
    );
    expect(
      reference &&
        'targetFrameId' in (reference.data as Record<string, unknown>) &&
        (reference.data as { targetFrameId: string }).targetFrameId ===
          remapped[1].frame.id,
    ).toBe(true);
  });

  it('snapshot validates and partitions nested frames into a bundle', () => {
    const snapshot = readJson(snapshotFile);
    expect(isSnapshot(snapshot)).toBe(true);
    const { store } = snapshot as FrameSnapshot;
    expect(validateCellStore(store as CellStore, registry())).toEqual([]);
    const files = partitionCellStore(store as CellStore).files;
    expect(files).toHaveLength(2);
    expect(validateFrameFiles(files, registry())).toEqual([]);
    expect(
      Object.values(files[0].cells).some(
        (cell) => cell.kind === 'frame-reference',
      ) ||
        Object.values(files[1].cells).some(
          (cell) => cell.kind === 'frame-reference',
        ),
    ).toBe(true);
  });
});

describe('text examples run through the real converters', () => {
  it('markdown becomes a valid mind frame', () => {
    const snapshot = parseMarkdownToFrameSnapshot(readExample('mind-map.md'));
    expect(validateCellStore(snapshot.store, registry())).toEqual([]);
    const kinds = Object.values(snapshot.store.cells).map((cell) => cell.kind);
    expect(kinds).toContain('mind-root');
    expect(kinds).toContain('mind-branch');
  });

  it('mermaid flowchart becomes a valid workflow frame', () => {
    const snapshot = parseMermaidToWorkflowFrame(
      readExample('workflow-dag.mmd'),
    );
    expect(validateCellStore(snapshot.store, registry())).toEqual([]);
    const kinds = Object.values(snapshot.store.cells).map((cell) => cell.kind);
    expect(kinds).toContain('workflow-start');
    expect(kinds).toContain('workflow-edge');
  });

  it('mermaid flowchart with subgraphs becomes a valid architecture frame', () => {
    const snapshot = parseMermaidToArchitectureFrame(
      readExample('architecture.mmd'),
    );
    expect(validateCellStore(snapshot.store, registry())).toEqual([]);
    const layers = Object.values(snapshot.store.cells).filter(
      (cell) => cell.kind === 'architecture-layer',
    );
    expect(layers).toHaveLength(3);
  });
});
