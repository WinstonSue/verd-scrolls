import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  frameSnapshotToImage,
  type FrameDocumentReferences,
} from '@w-sue/board-react';
import { DocumentPreview } from '@w-sue/board-react-text';
import { FrameCanvasPreview, createFramePluginSet } from '@w-sue/board-react';
import { createDrawUIPlugin } from '@w-sue/board-react-draw';
import { createMindUIPlugin } from '@w-sue/board-react-mind';
import { createWorkflowUIPlugin } from '@w-sue/board-react-workflow';
import { createArchitectureUIPlugin } from '@w-sue/board-react-architecture';
import { createUmlUIPlugin } from '@w-sue/board-react-uml';
import {
  assembleWorkspaceStore,
  type WorkspaceFile,
} from '@w-sue/verd-board-workspace';
import { isNodeCell } from '@w-sue/board-core';
import { collectTextOverflowWarnings } from './preview-diagnostics';
import '@w-sue/board-react/style.css';
import '@w-sue/board-react-text/style.css';
import '@w-sue/board-react-draw/style.css';
import '@w-sue/board-react-mind/style.css';
import '@w-sue/board-react-workflow/style.css';
import '@w-sue/board-react-architecture/style.css';
import '@w-sue/board-react-uml/style.css';

declare global {
  interface Window {
    renderAgentPreview: (
      files: WorkspaceFile[],
      fileId: string,
      format: 'svg' | 'png',
    ) => Promise<{ data?: string; document?: boolean; warnings: unknown[] }>;
  }
}
window.renderAgentPreview = async (files, fileId, format) => {
  const file = files.find(
    (f) => (f.format === 'verd-document' ? f.id : f.frame.id) === fileId,
  );
  if (!file) throw new Error('Unknown preview target');
  const pluginSet = createFramePluginSet([
    createDrawUIPlugin(),
    createMindUIPlugin(),
    createWorkflowUIPlugin(),
    createArchitectureUIPlugin(),
    createUmlUIPlugin(),
  ]);
  const { store, diagnostics } = assembleWorkspaceStore(
    files.filter((f) => f.format === 'verd-frame'),
    pluginSet.registry,
  );
  if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
  const snapshot = { store };
  const documents = new Map(
    files.filter((f) => f.format === 'verd-document').map((d) => [d.id, d]),
  );
  const renderDocument = (id: string, seen: string[]): React.ReactNode => {
    const doc = documents.get(id);
    if (!doc) return <div>Missing document: {id}</div>;
    if (seen.includes(id)) return <div>Referenced document: {doc.title}</div>;
    const next = [...seen, id];
    return (
      <DocumentPreview
        value={doc.text}
        renderFrameReference={({ targetFrameId }) =>
          renderReference(targetFrameId, next)
        }
      />
    );
  };
  const renderReference = (
    targetFrameId: string,
    seen: string[],
  ): React.ReactNode => {
    if (targetFrameId.startsWith('excerpt:')) {
      const [, encodedId, encodedBlock] = targetFrameId.split(':');
      const id = decodeURIComponent(encodedId ?? ''),
        blockId = decodeURIComponent(encodedBlock ?? '');
      const token = id + '#' + blockId;
      const source = documents.get(id);
      let block: import('@w-sue/board-common').BoardTextNode | undefined;
      const find = (node: import('@w-sue/board-common').BoardTextNode) => {
        if (node.attrs?.['blockId'] === blockId) block = node;
        else node.content?.forEach(find);
      };
      if (source) find(source.text.content);
      if (!source || !block)
        return (
          <div>
            Missing excerpt: {id} / {blockId}
          </div>
        );
      if (seen.includes(token))
        return <div>Referenced excerpt: {source.title}</div>;
      return (
        <blockquote>
          <DocumentPreview
            value={{
              ...source.text,
              content: { type: 'doc', content: [block] },
            }}
            renderFrameReference={(props) =>
              renderReference(props.targetFrameId, [...seen, token])
            }
          />
        </blockquote>
      );
    }
    return seen.includes(targetFrameId) ? (
      <div>Referenced canvas: {targetFrameId}</div>
    ) : (
      <div style={{ width: '100%', height: 480 }}>
        <FrameCanvasPreview
          pluginSet={pluginSet}
          appearance="light"
          value={snapshot}
          frameId={targetFrameId}
          documentReferences={makeReferences([...seen, targetFrameId])}
          exporting
        />
      </div>
    );
  };
  const makeReferences = (seen: string[]): FrameDocumentReferences => ({
    title: (id) => documents.get(id)?.title,
    render: (props) => renderDocument(props.targetDocumentId, seen),
  });
  const references = makeReferences([fileId]);
  const warnings: { code: string; cellId?: string; message: string }[] = [];
  if (file.format === 'verd-document') {
    if (format !== 'png') throw new Error('Document preview supports PNG');
    const host = document.getElementById('root')!;
    host.style.cssText =
      'width:1000px;min-height:200px;padding:32px;box-sizing:border-box;background:white;color:#172033;';
    flushSync(() => createRoot(host).render(renderDocument(file.id, [])));
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const started = performance.now();
    while (host.querySelector('[data-reference-pending="true"]')) {
      if (performance.now() - started > 10000)
        throw new Error('Document reference preview timed out');
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    await Promise.all(
      [...host.querySelectorAll('img')].map((img) => img.decode()),
    );
    return { document: true, warnings };
  }
  const blob = await frameSnapshotToImage(snapshot, {
    frameId: file.frame.id,
    pluginSet,
    documentReferences: references,
    format,
    ratio: 1.5,
    background: '#fff',
  });
  const svg = format === 'svg' ? await blob.text() : undefined;
  // Re-export SVG for measurable bounds when the requested artifact is PNG.
  const measured =
    svg ??
    (await (
      await frameSnapshotToImage(snapshot, {
        frameId: file.frame.id,
        pluginSet,
        documentReferences: references,
        format: 'svg',
      })
    ).text());
  const box = document.createElement('div');
  box.innerHTML = measured;
  document.body.append(box);
  await document.fonts.ready;
  const records = Object.values(file.cells)
    .filter(isNodeCell)
    .filter(
      (c) =>
        !c.hidden &&
        !['architecture-layer', 'swimlane', 'uml-fragment'].includes(c.kind),
    )
    .map((c) => {
      const element = [
        ...box.querySelectorAll<SVGElement>('[data-cell-id]'),
      ].find((n) => n.getAttribute('data-cell-id') === c.id);
      const rect = element?.getBoundingClientRect();
      return { c, rect };
    });
  warnings.push(
    ...collectTextOverflowWarnings(
      box,
      new Set(
        Object.values(store.cells)
          .filter(isNodeCell)
          .filter((cell) => !cell.hidden)
          .map((cell) => cell.id),
      ),
    ),
  );
  for (let i = 0; i < records.length; i++)
    for (let j = i + 1; j < records.length; j++) {
      const a = records[i],
        b = records[j];
      if (!a.rect || !b.rect) continue;
      const x = a.rect,
        y = b.rect;
      const contains = (l: DOMRect, r: DOMRect) =>
        l.left <= r.left &&
        l.top <= r.top &&
        l.right >= r.right &&
        l.bottom >= r.bottom;
      if (
        Math.min(x.right, y.right) - Math.max(x.left, y.left) > 3 &&
        Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3 &&
        !contains(x, y) &&
        !contains(y, x)
      )
        warnings.push({
          code: 'visual.overlap',
          cellId: a.c.id,
          message: 'Possible overlap with ' + b.c.id,
        });
    }
  box.remove();
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return { data, warnings };
};
