import {
  availablePorts,
  facingSides,
  findPort,
  EdgeUtil,
  groupLeafMembers,
  indexCells,
  memoizeCellValidationRead,
  isEdgeCell,
  isFrameCell,
  lockedByAncestor,
  isNodeCell,
  NodeUtil,
  type Cell,
  type CellCapabilities,
  type CellOperation,
  type CellRegistry,
  type CellStore,
  type EdgeCell,
  type FrameMount,
  type NodeCell,
  type NodeGeometry,
  type Point,
  type Port,
} from '@w-sue/board-core';
import { WorkflowKind, type WorkflowStartData } from './public-api';

export const workflowCellPorts = (start = false): Port[] =>
  (['top', 'right', 'bottom', 'left'] as const).map((side) => ({
    id: side,
    side,
    direction: start ? 'output' : 'both',
    offset: 0.5,
  }));
const preferredWorkflowPortSide = (
  node: NodeGeometry,
  other: NodeGeometry,
  end: 'source' | 'target',
) =>
  end === 'source'
    ? facingSides(node, other).sourceSide
    : facingSides(other, node).targetSide;

export function defaultWorkflowPort(
  store: CellStore,
  node: NodeCell,
  other: NodeCell,
  end: 'source' | 'target',
  edgeId?: string,
) {
  const side = preferredWorkflowPortSide(node.geometry, other.geometry, end);
  const ports = availablePorts(store, node, end, edgeId);
  return (ports.find((port) => port.side === side) ?? ports[0])?.id;
}

const isFinitePoint = (value: unknown): value is [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((item) => typeof item === 'number' && Number.isFinite(item));
const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === 'string');
/** Reads workflow anchor fields only after their shapes are known. */
export const workflowStartData = (
  cell: Cell | undefined,
): WorkflowStartData | undefined => {
  if (!isNodeCell(cell) || cell.kind !== WorkflowKind.workflowStart) return;
  const data = cell.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const record = data as Partial<WorkflowStartData>;
  if (record.graphMode !== 'dag' && record.graphMode !== 'process') return;
  if (!isIdList(record.memberIds) || !isFinitePoint(record.origin)) return;
  return {
    graphMode: record.graphMode,
    origin: [record.origin[0], record.origin[1]],
    memberIds: [...record.memberIds],
  };
};
const workflowOwnersRead = Symbol('workflow-owners');
const workflowOwners = (store: CellStore) =>
  memoizeCellValidationRead(store, workflowOwnersRead, () => {
    const owners = new Map<string, NodeCell<WorkflowStartData>[]>();
    for (const cell of Object.values(store.cells)) {
      const data = workflowStartData(cell);
      if (!data) continue;
      for (const id of new Set(data.memberIds)) {
        const list = owners.get(id) ?? [];
        list.push(cell as NodeCell<WorkflowStartData>);
        owners.set(id, list);
      }
    }
    return owners;
  });
export const workflowStartOf = (
  store: CellStore,
  memberId: string,
): NodeCell<WorkflowStartData> | undefined =>
  workflowOwners(store).get(memberId)?.[0];

export abstract class WorkflowNodeUtil extends NodeUtil {
  override validate(store: CellStore, cell: Cell): string | undefined {
    const owners = workflowOwners(store).get(cell.id) ?? [];
    if (owners.length !== 1)
      return 'Workflow nodes must belong to exactly one start';
    const index = indexCells(store);
    if (index.parentOf.get(owners[0].id) !== index.parentOf.get(cell.id))
      return 'Workflow membership crosses frame';
    return undefined;
  }
}
export class WorkflowStartNodeUtil extends WorkflowNodeUtil {
  readonly kind = WorkflowKind.workflowStart;
  // Ordinary dragging uses NodeUtil.move: the legacy layout origin and other
  // members stay fixed. Selection/group translation remains an explicit move.
  override capabilities(
    store: CellStore,
    cell: Cell,
    mount: FrameMount,
  ): CellCapabilities {
    return { ...super.capabilities(store, cell, mount), delete: false };
  }
  override validate(store: CellStore, cell: Cell) {
    if (!isNodeCell(cell)) return 'Invalid workflow anchor';
    const data = cell.data;
    if (!data || typeof data !== 'object' || Array.isArray(data))
      return 'Invalid workflow anchor';
    const record = data as Partial<WorkflowStartData>;
    if (record.graphMode !== 'dag' && record.graphMode !== 'process')
      return 'Invalid workflow anchor';
    if (!isIdList(record.memberIds)) return 'Invalid workflow members';
    if (!isFinitePoint(record.origin)) return 'Invalid workflow origin';
    if (!record.memberIds.includes(cell.id)) return 'Invalid workflow anchor';
    const error = super.validate(store, cell);
    if (error) return error;
    if (
      new Set(record.memberIds).size !== record.memberIds.length ||
      record.memberIds.some((id) => {
        const member = store.cells[id];
        return (
          !isNodeCell(member) ||
          ![
            WorkflowKind.workflowStart,
            WorkflowKind.workflowTask,
            WorkflowKind.workflowDecision,
          ].includes(member.kind as never)
        );
      })
    )
      return 'Invalid workflow members';
    const index = indexCells(store);
    if (
      record.memberIds.some(
        (id) => index.parentOf.get(id) !== index.parentOf.get(cell.id),
      )
    )
      return 'Workflow membership crosses frame';
    return undefined;
  }
  adjustPastedCell(cell: Cell, context: { nested: boolean; offset: Point }) {
    if (context.nested || !isNodeCell(cell)) return cell;
    const data = workflowStartData(cell);
    if (!data) return cell;
    return {
      ...cell,
      data: {
        ...(cell.data as object),
        origin: [
          data.origin[0] + context.offset[0],
          data.origin[1] + context.offset[1],
        ] as Point,
      },
    };
  }
}
const fragmentOwnsWorkflowCell = (
  cell: Cell,
  fragment: { cells: Record<string, Cell> },
) =>
  Object.values(fragment.cells).some((candidate) =>
    workflowStartData(candidate)?.memberIds.includes(cell.id),
  );
export const workflowPasteOwner = (
  store: CellStore,
  frameId: string,
  selectionIds: readonly string[],
) => {
  const frame = store.cells[frameId];
  if (!isFrameCell(frame)) return undefined;
  const owners = new Set<string>();
  if (!selectionIds.length) {
    for (const id of frame.children) {
      if (
        workflowStartData(store.cells[id]) &&
        !store.cells[id].locked &&
        !lockedByAncestor(store, id)
      )
        owners.add(id);
    }
  } else {
    for (const id of selectionIds.flatMap((id) =>
      groupLeafMembers(store, id),
    )) {
      const cell = store.cells[id];
      if (!cell || !frame.children.includes(id)) return undefined;
      const owner = workflowStartData(cell)
        ? cell.id
        : workflowStartOf(store, id)?.id;
      if (!owner || !frame.children.includes(owner)) return undefined;
      owners.add(owner);
    }
  }
  return owners.size === 1 ? [...owners][0] : undefined;
};
const requireWorkflowPasteOwner = (
  ...args: Parameters<typeof workflowPasteOwner>
) => {
  const owner = workflowPasteOwner(...args);
  if (!owner) throw new Error('Select a workflow start before pasting');
  return owner;
};
const workflowPasteExtras = (
  store: CellStore,
  _frameId: string,
  mapping: ReadonlyMap<string, string>,
  cells: Record<string, Cell>,
  ownerId: string | undefined,
): CellOperation[] => {
  if (!ownerId || Object.values(cells).some((cell) => workflowStartData(cell)))
    return [];
  const start = store.cells[ownerId];
  const data = workflowStartData(start);
  if (!isNodeCell(start) || !data) return [];
  const added = Object.values(cells).flatMap((cell) =>
    cell.kind === WorkflowKind.workflowTask ||
    cell.kind === WorkflowKind.workflowDecision
      ? [mapping.get(cell.id) ?? cell.id]
      : [],
  );
  if (!added.length) return [];
  return [
    {
      type: 'replace_cell',
      cell: {
        ...start,
        data: { ...data, memberIds: [...data.memberIds, ...added] },
      },
    },
  ];
};
const placeDerivedWorkflowNode = (
  cell: Cell,
  context: {
    sourceId: string;
    nested: boolean;
    offset: Point;
    geometry?: ReadonlyMap<string, NodeGeometry>;
    ownerId?: string;
  },
) => {
  if (!context.ownerId || context.nested || !isNodeCell(cell)) return cell;
  const displayed = context.geometry?.get(context.sourceId);
  if (!displayed)
    return { ...cell, geometry: { ...cell.geometry, derived: false } };
  return {
    ...cell,
    geometry: {
      ...cell.geometry,
      x: displayed.x + context.offset[0],
      y: displayed.y + context.offset[1],
      derived: false,
    },
  };
};
export class WorkflowTaskNodeUtil extends WorkflowNodeUtil {
  readonly kind = WorkflowKind.workflowTask;
  requiresPasteOwner(cell: Cell, fragment: { cells: Record<string, Cell> }) {
    return !fragmentOwnsWorkflowCell(cell, fragment);
  }
  preferSelectedPasteOwner = true;
  pasteOwner = requireWorkflowPasteOwner;
  adjustPastedCell = placeDerivedWorkflowNode;
  completePaste = workflowPasteExtras;
}
export class WorkflowDecisionNodeUtil extends WorkflowNodeUtil {
  readonly kind = WorkflowKind.workflowDecision;
  requiresPasteOwner(cell: Cell, fragment: { cells: Record<string, Cell> }) {
    return !fragmentOwnsWorkflowCell(cell, fragment);
  }
  preferSelectedPasteOwner = true;
  pasteOwner = requireWorkflowPasteOwner;
  adjustPastedCell = placeDerivedWorkflowNode;
  completePaste = workflowPasteExtras;
}
const rejectWorkflowCycle = (
  store: CellStore,
  _frameId: string,
  cells: Record<string, Cell>,
  ownerId: string | undefined,
) => {
  const owner = ownerId ? workflowStartData(store.cells[ownerId]) : undefined;
  if (!owner || owner.graphMode !== 'dag') return undefined;
  if (Object.values(cells).some((cell) => workflowStartData(cell))) return;
  const ids = new Set(
    Object.values(cells)
      .filter(
        (cell) =>
          cell.kind === WorkflowKind.workflowTask ||
          cell.kind === WorkflowKind.workflowDecision,
      )
      .map((cell) => cell.id),
  );
  const next = new Map<string, string[]>();
  Object.values(cells).forEach((cell) => {
    if (
      !isEdgeCell(cell) ||
      cell.kind !== WorkflowKind.workflowEdge ||
      !('cellId' in cell.source) ||
      !('cellId' in cell.target) ||
      !ids.has(cell.source.cellId) ||
      !ids.has(cell.target.cellId)
    )
      return;
    next.set(cell.source.cellId, [
      ...(next.get(cell.source.cellId) ?? []),
      cell.target.cellId,
    ]);
  });
  const visit = (id: string, stack: Set<string>): boolean => {
    if (stack.has(id)) return true;
    stack.add(id);
    if ((next.get(id) ?? []).some((target) => visit(target, stack)))
      return true;
    stack.delete(id);
    return false;
  };
  return [...ids].some((id) => visit(id, new Set()))
    ? 'Cycle in DAG workflow'
    : undefined;
};
const workflowEdgesRead = Symbol('workflow-edges');
const workflowEdges = (store: CellStore) =>
  memoizeCellValidationRead(store, workflowEdgesRead, () =>
    Object.values(store.cells).filter(
      (cell): cell is EdgeCell =>
        isEdgeCell(cell) && cell.kind === WorkflowKind.workflowEdge,
    ),
  );
export class WorkflowEdgeUtil extends EdgeUtil {
  readonly kind = WorkflowKind.workflowEdge;
  readonly orthogonalRoute = true;
  readonly preferredPortSide = preferredWorkflowPortSide;
  rejectPaste = rejectWorkflowCycle;
  override validateEdge(store: CellStore, edge: EdgeCell): string | undefined {
    if (!('cellId' in edge.source) || !('cellId' in edge.target))
      return 'Workflow endpoints must be nodes';
    const sourceId = edge.source.cellId,
      targetId = edge.target.cellId;
    if (sourceId === targetId) return 'Workflow self connection';
    const source = store.cells[sourceId],
      target = store.cells[targetId];
    if (!isNodeCell(source) || !isNodeCell(target))
      return 'Invalid workflow endpoints';
    if (target.kind === WorkflowKind.workflowStart)
      return 'Cannot connect to a start';
    const graph = workflowStartOf(store, sourceId);
    if (!graph || workflowStartOf(store, targetId)?.id !== graph.id)
      return 'Workflow edges must stay in one graph';
    const sourcePort = findPort(source, edge.source.portId);
    const targetPort = findPort(target, edge.target.portId);
    if (
      !sourcePort ||
      !targetPort ||
      sourcePort.direction === 'input' ||
      targetPort.direction === 'output'
    )
      return 'Incompatible workflow ports';
    const edges = workflowEdges(store).filter((cell) => cell.id !== edge.id);
    if (
      edges.some(
        (cell) =>
          'cellId' in cell.source &&
          'cellId' in cell.target &&
          cell.source.cellId === sourceId &&
          cell.target.cellId === targetId,
      )
    )
      return 'Duplicate workflow connection';
    if (graph.data?.graphMode === 'dag') {
      const visit = (id: string, seen: Set<string>): boolean => {
        if (id === sourceId) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return edges.some(
          (cell) =>
            'cellId' in cell.source &&
            'cellId' in cell.target &&
            cell.source.cellId === id &&
            visit(cell.target.cellId, seen),
        );
      };
      if (visit(targetId, new Set())) return 'Cycle in DAG workflow';
    }
    return undefined;
  }
}
export const registerWorkflowCells = (registry: CellRegistry) => {
  [
    new WorkflowStartNodeUtil(),
    new WorkflowTaskNodeUtil(),
    new WorkflowDecisionNodeUtil(),
    new WorkflowEdgeUtil(),
  ].forEach((util) => registry.register(util));
};
