import {
  deriveBoardTextPlainText,
  isBoardTextDocument,
  type BoardTextDocument,
  type BoardTextNode,
} from '@w-sue/board-common';
import {
  applyCellOperations,
  collectLayoutPlacementBlocks,
  groupAncestors,
  isDocumentCell,
  isDocumentReferenceCell,
  isEdgeCell,
  isFrameCell,
  isFrameReferenceCell,
  isNodeCell,
  planGeometryLayout,
  resolveCellArrangementScope,
  selectionAllows,
  type CellLayoutPosition,
  type CellOperation,
  type CellStore,
} from '@w-sue/board-core';
import {
  createDocumentSchema,
  reconcileTextComments,
} from '@w-sue/board-react-text/schema';
import {
  createWorkspaceCellRegistry,
  isWorkspaceContentPath,
  isWorkspaceFile,
  validateNativeWorkspace,
  workspaceFileId,
  type LocalOptimizationTarget,
  type WorkspaceFile,
} from '@w-sue/verd-board-workspace';
import type { NativeSnapshot } from './workspace-lock';

const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 1024;

const validIds = (ids: unknown): ids is string[] =>
  Array.isArray(ids) &&
  ids.length <= 128 &&
  ids.every(validId) &&
  new Set(ids).size === ids.length;

export function checkedOptimizationTarget(
  target: LocalOptimizationTarget,
): LocalOptimizationTarget {
  if (!target || !validId(target.fileId) || !validId(target.version))
    throw new Error('INVALID_TARGET');
  const { fileId, version } = target;
  if (target.kind === 'document') {
    const range = target.range;
    if (
      !range ||
      !Number.isSafeInteger(range.from) ||
      !Number.isSafeInteger(range.to) ||
      range.from < 0 ||
      range.from >= range.to
    )
      throw new Error('INVALID_TARGET');
    return {
      kind: 'document',
      fileId,
      version,
      range: { from: range.from, to: range.to },
    };
  }
  if (target.kind === 'nodes' && validIds(target.ids) && target.ids.length)
    return { kind: 'nodes', fileId, version, ids: [...target.ids] };
  if (
    target.kind === 'layout' &&
    validIds(target.selection?.focus) &&
    validIds(target.selection?.ids)
  )
    return {
      kind: 'layout',
      fileId,
      version,
      selection: {
        focus: [...target.selection.focus],
        ids: [...target.selection.ids],
      },
    };
  throw new Error('INVALID_TARGET');
}

type TextSlot = {
  id: string;
  owner: string;
  text: string;
  replace(text: string): void;
};

function collectText(
  slots: TextSlot[],
  owner: string,
  document: BoardTextDocument,
  range?: { from: number; to: number },
) {
  const schema = range && createDocumentSchema();
  if (
    range &&
    schema &&
    range.to > schema.nodeFromJSON(document.content).content.size
  )
    throw new Error('TARGET_CHANGED');
  const visit = (node: BoardTextNode, at: number, code: boolean): number => {
    if (node.type === 'text') {
      const original = node.text ?? '';
      const from = range ? Math.max(0, range.from - at) : 0;
      const to = range
        ? Math.min(original.length, range.to - at)
        : original.length;
      if (
        !code &&
        !node.marks?.some((mark) => mark.type === 'code') &&
        from < to &&
        original.slice(from, to).trim()
      ) {
        slots.push({
          id: String(slots.length),
          owner,
          text: original.slice(from, to),
          replace: (text) => {
            const replacement =
              original.slice(0, from) + text + original.slice(to);
            if (
              !replacement.trim() &&
              node.marks?.some((mark) => mark.type === 'link')
            )
              throw new Error('CODEX_INVALID_OPERATIONS');
            node.text = replacement;
          },
        });
      }
      return at + original.length;
    }
    if (schema?.nodes[node.type]?.isLeaf) return at + 1;
    let offset = at + 1;
    for (const child of node.content ?? [])
      offset = visit(child, offset, code || node.type === 'codeBlock');
    return offset + 1;
  };
  visit(document.content, -1, false);
}

function refreshText(document: BoardTextDocument) {
  const pruneEmpty = (node: BoardTextNode) => {
    if (node.content?.some((child) => child.type === 'text' && !child.text))
      node.content = node.content.filter(
        (child) => child.type !== 'text' || child.text,
      );
    node.content?.forEach(pruneEmpty);
  };
  pruneEmpty(document.content);
  document.plainText = deriveBoardTextPlainText(document.content);
}

function responseItems(value: unknown): Record<string, unknown>[] {
  if (
    !Array.isArray(value) ||
    value.some(
      (item) => !item || typeof item !== 'object' || Array.isArray(item),
    )
  )
    throw new Error('CODEX_INVALID_OPERATIONS');
  return value;
}

function textReplacements(slots: TextSlot[], value: unknown) {
  const byId = new Map(slots.map((slot) => [slot.id, slot]));
  let changed = false;
  for (const item of responseItems(value)) {
    const { id, text } = item;
    const slot = typeof id === 'string' ? byId.get(id) : undefined;
    if (
      !slot ||
      Object.keys(item).length !== 2 ||
      typeof text !== 'string' ||
      /[\r\n\0]/.test(text)
    )
      throw new Error('CODEX_INVALID_OPERATIONS');
    byId.delete(slot.id);
    if (text !== slot.text) {
      slot.replace(text);
      changed = true;
    }
  }
  return changed;
}

const nodeLabel = (cell: CellStore['cells'][string]) =>
  isNodeCell(cell)
    ? isBoardTextDocument(cell.content?.text)
      ? deriveBoardTextPlainText(cell.content.text.content)
      : (cell.content?.label ?? cell.name ?? '')
    : '';

export function prepareLocalOptimization(
  snapshot: NativeSnapshot,
  target: LocalOptimizationTarget,
) {
  const matches = snapshot.entries.filter(
    ({ file }) =>
      isWorkspaceFile(file) && workspaceFileId(file) === target.fileId,
  );
  const source = matches[0];
  if (
    matches.length !== 1 ||
    !source ||
    !isWorkspaceFile(source.file) ||
    !isWorkspaceContentPath(source.path)
  )
    throw new Error('TARGET_UNAVAILABLE');
  if (source.version !== target.version) throw new Error('TARGET_CHANGED');
  const before = { path: source.path, file: source.file };
  const file = structuredClone(before.file);

  const validate = (): WorkspaceFile | undefined => {
    if (file.format === 'verd-document' && file.comments)
      file.comments = reconcileTextComments(file.text.content, file.comments);
    if (JSON.stringify(file) === JSON.stringify(before.file)) return;
    const errors = (
      entries: NativeSnapshot['entries'] | { path: string; file: unknown }[],
    ) =>
      validateNativeWorkspace(entries, {
        folderIds: snapshot.folderIds,
        profile: 'runtime',
      }).filter((entry) => entry.severity === 'error');
    const baseline = new Set(
      errors(snapshot.entries).map((entry) => JSON.stringify(entry)),
    );
    const candidate = snapshot.entries.map((entry) =>
      entry === source ? { path: entry.path, file } : entry,
    );
    const invalid = errors(candidate).find(
      (entry) => !baseline.has(JSON.stringify(entry)),
    );
    if (invalid) throw new Error(invalid.message);
    return file;
  };

  if (target.kind === 'layout') {
    if (file.format !== 'verd-frame') throw new Error('INVALID_TARGET');
    const store = {
      rootId: file.frame.id,
      cells: { [file.frame.id]: file.frame, ...file.cells },
    };
    const registry = createWorkspaceCellRegistry();
    const { selection } = target;
    const scope = resolveCellArrangementScope(store, selection);
    if (
      scope.frameId !== file.frame.id ||
      selection.focus.some(
        (id) => id !== file.frame.id && file.cells[id]?.cellType !== 'group',
      )
    )
      throw new Error('INVALID_TARGET');
    const blocks = collectLayoutPlacementBlocks(store, selection, registry);
    if (blocks.length < 2) throw new Error('OPTIMIZATION_EMPTY_SCOPE');
    const frameIds = file.frame.children;
    const movable = new Set(blocks.flatMap((block) => block.members));
    return {
      before,
      instruction:
        'Improve the layout for readability and minimize crossing connections based on node meanings and relationships. Return a JSON array of {id,x,y} positions for the listed blocks. x and y refer to the top-left corner in the original coordinate system. Keep blocks, their members and obstacles separate. Use only block IDs, and omit blocks you leave in place.',
      context: {
        blocks: blocks.map(({ id, bounds, members }) => ({
          id,
          ...bounds,
          members: members.map((member) => ({
            id: member,
            label: nodeLabel(store.cells[member]),
          })),
        })),
        obstacles: frameIds.flatMap((id) => {
          const cell = store.cells[id];
          return isNodeCell(cell) && !cell.hidden && !movable.has(id)
            ? [{ id, ...cell.geometry }]
            : [];
        }),
        connections: frameIds.flatMap((id) => {
          const cell = store.cells[id];
          return isEdgeCell(cell) && !cell.hidden
            ? [{ source: cell.source, target: cell.target }]
            : [];
        }),
      },
      build(value: unknown) {
        const positions: CellLayoutPosition[] = responseItems(value).map(
          ({ id, x, y, ...rest }) => {
            if (
              Object.keys(rest).length ||
              typeof id !== 'string' ||
              typeof x !== 'number' ||
              typeof y !== 'number'
            )
              throw new Error('CODEX_INVALID_OPERATIONS');
            return { id, x, y };
          },
        );
        if (!positions.length) return;
        const plan = planGeometryLayout(store, selection, 'domain', registry, {
          positions,
          automatic: true,
        });
        if (plan.status !== 'success')
          throw new Error(
            plan.diagnostics[0]?.message ?? 'CODEX_INVALID_OPERATIONS',
          );
        const candidate = applyCellOperations(store, plan.operations, registry);
        const { [file.frame.id]: frame, ...cells } = candidate.cells;
        if (!isFrameCell(frame)) throw new Error('CODEX_INVALID_OPERATIONS');
        file.frame = frame;
        file.cells = cells;
        return validate();
      },
    };
  }

  const slots: TextSlot[] = [];
  const finish: (() => void)[] = [];
  if (target.kind === 'document') {
    if (file.format !== 'verd-document') throw new Error('INVALID_TARGET');
    collectText(slots, file.id, file.text, target.range);
    finish.push(() => refreshText(file.text));
  } else {
    if (file.format !== 'verd-frame') throw new Error('INVALID_TARGET');
    const store = {
      rootId: file.frame.id,
      cells: { [file.frame.id]: file.frame, ...file.cells },
    };
    const registry = createWorkspaceCellRegistry();
    if (!selectionAllows(store, target.ids, registry, 'edit'))
      throw new Error('INVALID_TARGET');
    const touched = new Set<string>();
    for (const id of target.ids) {
      const cell = file.cells[id];
      if (
        !isNodeCell(cell) ||
        cell.cellType !== 'node' ||
        cell.hidden ||
        isDocumentCell(cell) ||
        isDocumentReferenceCell(cell) ||
        isFrameReferenceCell(cell) ||
        groupAncestors(store, id).some((owner) => store.cells[owner]?.hidden)
      )
        throw new Error('INVALID_TARGET');
      const richText = cell.content?.text;
      if (isBoardTextDocument(richText)) {
        const count = slots.length;
        collectText(slots, id, richText);
        if (slots.length === count) continue;
        slots.slice(count).forEach((slot) => {
          const replace = slot.replace;
          slot.replace = (value) => {
            replace(value);
            touched.add(id);
          };
        });
        finish.push(() => {
          if (!touched.has(id)) return;
          refreshText(richText);
          if (cell.content?.label !== undefined)
            cell.content.label = richText.plainText;
        });
      } else {
        const label = cell.content?.label;
        if (!label?.trim()) continue;
        slots.push({
          id: String(slots.length),
          owner: id,
          text: label,
          replace: (value) => {
            cell.content = { ...cell.content, label: value };
            touched.add(id);
          },
        });
      }
    }
    finish.push(() => {
      const operations: CellOperation[] = [...touched].map((id) => ({
        type: 'replace_cell',
        cell: file.cells[id],
      }));
      // Validate against the original store so plugins can enforce their normal edits.
      if (before.file.format !== 'verd-frame')
        throw new Error('INVALID_TARGET');
      const original = {
        rootId: file.frame.id,
        cells: { [file.frame.id]: before.file.frame, ...before.file.cells },
      };
      const candidate = applyCellOperations(original, operations, registry);
      for (const [id, cell] of Object.entries(candidate.cells)) {
        if (
          !touched.has(id) &&
          JSON.stringify(cell) !== JSON.stringify(original.cells[id])
        )
          throw new Error('CODEX_INVALID_OPERATIONS');
      }
      for (const id of touched) file.cells[id] = candidate.cells[id];
    });
  }
  if (!slots.length) throw new Error('OPTIMIZATION_EMPTY_SCOPE');
  return {
    before,
    instruction:
      'Polish the supplied text for clarity, accuracy and brevity. Preserve its language, meaning, section order and formatting boundaries. Return a JSON array of {id,text} replacements using only the supplied IDs. Each replacement is text for that fragment, without line breaks. Omit unchanged fragments.',
    context: slots.map(({ id, text, owner }) => ({ id, text, owner })),
    build(value: unknown) {
      if (!textReplacements(slots, value)) return;
      finish.forEach((complete) => complete());
      return validate();
    },
  };
}
