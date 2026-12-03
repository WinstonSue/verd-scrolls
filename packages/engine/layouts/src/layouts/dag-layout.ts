export type Point = [number, number];

export type DagLayoutDirection = 'LR' | 'RL' | 'TB' | 'BT';

export interface DagLayoutNode {
  id: string;
  width: number;
  height: number;
}

export interface DagLayoutEdge {
  source: string;
  target: string;
}

export interface DagLayoutOptions {
  direction?: DagLayoutDirection;
  nodeSep?: number;
  rankSep?: number;
  /** Cross-axis alignment within and across ranks. Defaults to centered barycenter alignment. */
  align?: 'center' | 'start';
}

export interface DagLayoutResult {
  positions: Record<string, Point>;
  width: number;
  height: number;
}

const DEFAULT_NODE_SEP = 48;
const DEFAULT_RANK_SEP = 96;

/** Minimize edge crossings via forward/backward barycenter sweeps with deterministic ties. */
const orderDagRanks = (
  orderedRanks: readonly number[],
  ranks: Map<number, string[]>,
  incoming: Map<string, string[]>,
  outgoing: Map<string, string[]>,
) => {
  const indexOf = () => {
    const map = new Map<string, number>();
    for (const r of orderedRanks) {
      ranks.get(r)!.forEach((id, idx) => map.set(id, idx));
    }
    return map;
  };
  const sweep = (forward: boolean) => {
    const seq = forward ? orderedRanks : [...orderedRanks].reverse();
    for (const rankValue of seq) {
      const column = ranks.get(rankValue)!;
      if (column.length < 2) continue;
      const positions = indexOf();
      const score = new Map<string, number>();
      for (const id of column) {
        const neighbors = (forward ? incoming.get(id) : outgoing.get(id)) ?? [];
        const indices = neighbors
          .map((neighbor) => positions.get(neighbor))
          .filter((value): value is number => value !== undefined);
        score.set(
          id,
          indices.length
            ? indices.reduce((sum, value) => sum + value, 0) / indices.length
            : (positions.get(id) ?? 0),
        );
      }
      column.sort(
        (a, b) => score.get(a)! - score.get(b)! || a.localeCompare(b),
      );
    }
  };
  for (let pass = 0; pass < 4; pass++) {
    sweep(true);
    sweep(false);
  }
};

/** Project desired cross-axis centers onto minimum-gap constraints via isotonic regression. */
const alignDagColumn = (
  column: readonly string[],
  centers: Map<string, number>,
  neighborsOf: (id: string) => readonly string[],
  minorSizeOf: (id: string) => number,
  nodeSep: number,
) => {
  const offsets: number[] = [];
  const groups: { start: number; end: number; sum: number; weight: number }[] =
    [];
  for (let i = 0; i < column.length; i++) {
    const id = column[i];
    offsets[i] = i
      ? offsets[i - 1] +
        (minorSizeOf(column[i - 1]) + minorSizeOf(id)) / 2 +
        nodeSep
      : 0;
    const neighborCenters = neighborsOf(id)
      .map((neighbor) => centers.get(neighbor))
      .filter((value): value is number => value !== undefined);
    const weight = Math.max(1, neighborCenters.length);
    const desired = neighborCenters.length
      ? neighborCenters.reduce((sum, value) => sum + value, 0) / weight
      : (centers.get(id) ?? 0);
    groups.push({
      start: i,
      end: i,
      sum: (desired - offsets[i]) * weight,
      weight,
    });
    while (groups.length > 1) {
      const right = groups[groups.length - 1];
      const left = groups[groups.length - 2];
      if (left.sum / left.weight <= right.sum / right.weight) break;
      left.end = right.end;
      left.sum += right.sum;
      left.weight += right.weight;
      groups.pop();
    }
  }
  for (const group of groups) {
    const base = group.sum / group.weight;
    for (let i = group.start; i <= group.end; i++) {
      centers.set(column[i], base + offsets[i]);
    }
  }
};

const longestPathRanks = (
  nodes: readonly DagLayoutNode[],
  edges: readonly DagLayoutEdge[],
) => {
  const ids = [...nodes.map((node) => node.id)].sort();
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  ids.forEach((id) => {
    incoming.set(id, []);
    outgoing.set(id, []);
  });
  const sortedEdges = [...edges].sort((a, b) => {
    const source = a.source.localeCompare(b.source);
    return source !== 0 ? source : a.target.localeCompare(b.target);
  });
  sortedEdges.forEach((edge) => {
    if (!incoming.has(edge.target) || !outgoing.has(edge.source)) {
      return;
    }
    incoming.get(edge.target)!.push(edge.source);
    outgoing.get(edge.source)!.push(edge.target);
  });

  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    if (rank.has(id)) {
      return rank.get(id)!;
    }
    if (visiting.has(id)) {
      return 0;
    }
    visiting.add(id);
    const parents = incoming.get(id) ?? [];
    const value =
      parents.length === 0 ? 0 : Math.max(...parents.map(visit)) + 1;
    visiting.delete(id);
    rank.set(id, value);
    return value;
  };
  ids.forEach(visit);
  return { ids, rank, incoming, outgoing };
};

export const layoutDag = (
  nodes: readonly DagLayoutNode[],
  edges: readonly DagLayoutEdge[],
  options: DagLayoutOptions = {},
): DagLayoutResult => {
  const direction = options.direction ?? 'LR';
  const nodeSep = options.nodeSep ?? DEFAULT_NODE_SEP;
  const rankSep = options.rankSep ?? DEFAULT_RANK_SEP;
  const align = options.align ?? 'center';
  const { ids, rank, incoming, outgoing } = longestPathRanks(nodes, edges);
  if (!ids.length) {
    return { positions: {}, width: 0, height: 0 };
  }
  const sizeById = new Map(nodes.map((node) => [node.id, node]));
  const ranks = new Map<number, string[]>();
  ids.forEach((id) => {
    const current = rank.get(id) ?? 0;
    const list = ranks.get(current) ?? [];
    list.push(id);
    ranks.set(current, list);
  });
  const orderedRanks = [...ranks.keys()].sort((a, b) => a - b);
  orderedRanks.forEach((value) => {
    ranks.get(value)!.sort((a, b) => a.localeCompare(b));
  });
  orderDagRanks(orderedRanks, ranks, incoming, outgoing);

  const isHorizontal = direction === 'LR' || direction === 'RL';
  const minorSizeOf = (id: string) => {
    const node = sizeById.get(id);
    return isHorizontal ? (node?.height ?? 72) : (node?.width ?? 160);
  };
  const majorSizeOf = (id: string) => {
    const node = sizeById.get(id);
    return isHorizontal ? (node?.width ?? 160) : (node?.height ?? 72);
  };

  const centers = new Map<string, number>();
  for (const rankValue of orderedRanks) {
    const column = ranks.get(rankValue)!;
    const span =
      column.reduce((sum, id) => sum + minorSizeOf(id), 0) +
      Math.max(0, column.length - 1) * nodeSep;
    let cursor = align === 'center' ? -span / 2 : 0;
    for (const id of column) {
      const size = minorSizeOf(id);
      centers.set(id, cursor + size / 2);
      cursor += size + nodeSep;
    }
  }

  if (align === 'center') {
    for (let pass = 0; pass < 3; pass++) {
      for (const rankValue of orderedRanks) {
        alignDagColumn(
          ranks.get(rankValue)!,
          centers,
          (id) => incoming.get(id) ?? [],
          minorSizeOf,
          nodeSep,
        );
      }
      for (const rankValue of [...orderedRanks].reverse()) {
        alignDagColumn(
          ranks.get(rankValue)!,
          centers,
          (id) => outgoing.get(id) ?? [],
          minorSizeOf,
          nodeSep,
        );
      }
    }
  }

  const positions: Record<string, Point> = {};
  let major = 0;

  orderedRanks.forEach((rankValue) => {
    const column = ranks.get(rankValue)!;
    const rankExtent = Math.max(...column.map(majorSizeOf));
    column.forEach((id) => {
      const node = sizeById.get(id);
      const width = node?.width ?? 160;
      const height = node?.height ?? 72;
      const minor = Math.round(centers.get(id)! - minorSizeOf(id) / 2);
      const majorOffset =
        align === 'center' ? Math.round((rankExtent - majorSizeOf(id)) / 2) : 0;
      let x = major + majorOffset;
      let y = minor;
      if (direction === 'TB') {
        x = minor;
        y = major + majorOffset;
      } else if (direction === 'RL') {
        x = -(major + majorOffset) - width;
        y = minor;
      } else if (direction === 'BT') {
        x = minor;
        y = -(major + majorOffset) - height;
      }
      positions[id] = [x, y];
    });
    major += rankExtent + rankSep;
  });

  const minX = Math.min(...ids.map((id) => positions[id][0]));
  const minY = Math.min(...ids.map((id) => positions[id][1]));
  if (minX !== 0 || minY !== 0) {
    ids.forEach((id) => {
      positions[id] = [positions[id][0] - minX, positions[id][1] - minY];
    });
  }
  const maxWidth = Math.max(
    ...ids.map((id) => positions[id][0] + (sizeById.get(id)?.width ?? 160)),
  );
  const maxHeight = Math.max(
    ...ids.map((id) => positions[id][1] + (sizeById.get(id)?.height ?? 72)),
  );

  return { positions, width: maxWidth, height: maxHeight };
};
