import {
  groupLeafMembers,
  isEdgeCell,
  isGroupCell,
  type Cell,
  type CellStore,
} from '@w-sue/board-core';

/** Interaction ordering is derived; persisted sibling order remains untouched. */
export function framePaintOrder(
  store: CellStore,
  children: readonly string[],
  selection: readonly string[],
  isBackground: (cell: Cell) => boolean,
  isForegroundEdge: (cell: Cell) => boolean = () => false,
  focus: readonly string[] = [],
) {
  const selected = new Set(
    selection.flatMap((id) =>
      isGroupCell(store.cells[id]) ? groupLeafMembers(store, id) : [id],
    ),
  );
  // Drill-down selects a member, but the entire stack must move together.
  // Raising only its backing shape would cover sibling text and hit targets.
  const group =
    selection.length && focus.find((id) => isGroupCell(store.cells[id]));
  const stack = group ? new Set(groupLeafMembers(store, group)) : selected;
  const backgrounds: string[] = [],
    edges: string[] = [],
    foregroundEdges: string[] = [],
    incidentEdges: string[] = [],
    nodes: string[] = [],
    raised: string[] = [];
  for (const id of children) {
    const cell = store.cells[id];
    if (!cell) continue;
    const band = isBackground(cell)
      ? backgrounds
      : isEdgeCell(cell)
        ? isForegroundEdge(cell)
          ? foregroundEdges
          : edges
        : nodes;
    band.push(id);
    if (band !== backgrounds && stack.has(id)) raised.push(id);
    else if (
      (band === edges || band === foregroundEdges) &&
      isEdgeCell(cell) &&
      (('cellId' in cell.source && selected.has(cell.source.cellId)) ||
        ('cellId' in cell.target && selected.has(cell.target.cellId)))
    )
      incidentEdges.push(id);
  }
  const normal = [...backgrounds, ...edges, ...nodes, ...foregroundEdges];
  const raisedIds = new Set(raised);
  const incidentIds = new Set(incidentEdges);
  return {
    normalRank: new Map(normal.map((id, index) => [id, index])),
    ids: [
      ...normal.filter((id) => !raisedIds.has(id) && !incidentIds.has(id)),
      ...incidentEdges,
      ...raised,
    ],
  };
}
