import type { EdgeCell } from '../cell/types';
import type { Point } from '../interfaces/point';
import type { RectangleClient } from '../interfaces/rectangle-client';
import { edgeRoutingContextFor, type EdgeRoutingContext } from './edge';
import { polylinePointAt } from './polyline';
import { copyLabelLayouts, routingBatches } from './routing-cache';

export interface EdgeLabelLayout {
  /** Point on the route, also used as the label drag origin. */
  point: Point;
  bounds: RectangleClient;
}

const overlap = (a: RectangleClient, b: RectangleClient) =>
  a.x < b.x + b.width &&
  a.x + a.width > b.x &&
  a.y < b.y + b.height &&
  a.y + a.height > b.y;
const crosses = (a: Point, b: Point, box: RectangleClient) => {
  if (a[1] === b[1])
    return (
      a[1] > box.y &&
      a[1] < box.y + box.height &&
      Math.max(a[0], b[0]) > box.x &&
      Math.min(a[0], b[0]) < box.x + box.width
    );
  if (a[0] === b[0])
    return (
      a[0] > box.x &&
      a[0] < box.x + box.width &&
      Math.max(a[1], b[1]) > box.y &&
      Math.min(a[1], b[1]) < box.y + box.height
    );
  return false;
};

const measureEdgeLabel = (text: string): { width: number; height: number } => {
  const lines = text.split('\n');
  const maxLineWidth = Math.max(
    0,
    ...lines.map((line) =>
      [...line].reduce(
        (sum, char) => sum + (char.charCodeAt(0) > 255 ? 14 : 7.8),
        0,
      ),
    ),
  );
  const width = Math.max(28, Math.min(220, Math.ceil(maxLineWidth) + 16));
  const wrappedLines = lines.reduce((sum, line) => {
    const lineWidth = [...line].reduce(
      (acc, char) => acc + (char.charCodeAt(0) > 255 ? 14 : 7.8),
      0,
    );
    return sum + Math.max(1, Math.ceil(lineWidth / Math.max(1, width - 16)));
  }, 0);
  return { width, height: Math.max(24, wrappedLines * 18 + 8) };
};

const place = (
  edge: EdgeCell,
  index: number,
  points: readonly Point[],
  obstacles: readonly RectangleClient[],
  routes: readonly (readonly Point[])[],
  registry?: import('../cell/registry').CellRegistry,
): EdgeLabelLayout => {
  const custom = registry?.get(edge.kind)?.labelLayout?.(edge, index, points);
  if (custom) return custom;
  const label = edge.labels?.[index];
  const midpoint = polylinePointAt(points, label?.position ?? 0.5);
  const { width, height } = measureEdgeLabel(label?.text ?? '');
  const hasManualPoints =
    'points' in edge.route &&
    !!edge.route.points?.length &&
    edge.route.origin !== 'generated';
  if (
    label?.position !== undefined ||
    points.length < 2 ||
    !['auto', 'orthogonal'].includes(edge.route.mode) ||
    hasManualPoints
  )
    return {
      point: midpoint,
      bounds: {
        x: midpoint[0] - width / 2,
        y: midpoint[1] - height / 2,
        width,
        height,
      },
    };
  let best: { layout: EdgeLabelLayout; score: number } | undefined;
  for (let at = 1; at < points.length; at++) {
    const start = points[at - 1],
      end = points[at];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (!length) continue;
    const horizontal =
      Math.abs(end[0] - start[0]) >= Math.abs(end[1] - start[1]);
    for (const fraction of [0.5, 0.3, 0.7]) {
      const point: Point = [
        start[0] + (end[0] - start[0]) * fraction,
        start[1] + (end[1] - start[1]) * fraction,
      ];
      for (const side of [-1, 1]) {
        const bounds = horizontal
          ? {
              x: point[0] - width / 2,
              y: point[1] + (side === -1 ? -height - 6 : 6),
              width,
              height,
            }
          : {
              x: point[0] + (side === -1 ? 8 : -width - 8),
              y: point[1] - height / 2,
              width,
              height,
            };
        const score =
          obstacles.filter((box) => overlap(bounds, box)).length * 1e6 +
          routes.reduce(
            (sum, route) =>
              sum +
              route.slice(1).filter((p, i) => crosses(route[i], p, bounds))
                .length,
            0,
          ) *
            1000 +
          Math.max(0, (horizontal ? width : height) + 16 - length) * 10 +
          100 / length +
          Math.hypot(point[0] - midpoint[0], point[1] - midpoint[1]) / 1000;
        if (!best || score < best.score)
          best = { layout: { point, bounds }, score };
      }
    }
  }
  return (
    best?.layout ?? {
      point: midpoint,
      bounds: {
        x: midpoint[0] - width / 2,
        y: midpoint[1] - height - 6,
        width,
        height,
      },
    }
  );
};

/** Automatic labels share deterministic, collision-aware placement across a Frame.
 * Explicit positions retain their authored distance along the path. */
export function edgeLabelLayout(
  edge: EdgeCell,
  index: number,
  points: readonly Point[],
  routing?: EdgeRoutingContext,
): EdgeLabelLayout {
  if (routing?.preview) {
    const previous = routing.preview.labelLayouts?.get(`${edge.id}:${index}`);
    const route = routing.preview.routes.get(edge.id)?.result.points;
    if (previous && route) {
      const before = polylinePointAt(
        route,
        edge.labels?.[index]?.position ?? 0.5,
      );
      const after = polylinePointAt(
        points,
        edge.labels?.[index]?.position ?? 0.5,
      );
      const dx = after[0] - before[0],
        dy = after[1] - before[1];
      return {
        point: [previous.point[0] + dx, previous.point[1] + dy],
        bounds: {
          ...previous.bounds,
          x: previous.bounds.x + dx,
          y: previous.bounds.y + dy,
        },
      };
    }
    return place(
      { ...edge, route: { mode: 'orthogonal', points: [...points] } },
      index,
      points,
      [],
      [],
      routing.registry,
    );
  }
  routing?.prepare?.();
  if (!routing || edge.labels?.[index]?.position !== undefined)
    return place(
      edge,
      index,
      points,
      routing ? edgeRoutingContextFor(routing, edge).obstacles : [],
      [],
      routing?.registry,
    );
  if (!routing.labelLayouts) {
    const obstacles: RectangleClient[] = [];
    const routes = [...routing.routes.values()];
    routes.sort((a, b) => a.edge.id.localeCompare(b.edge.id));
    const signature = JSON.stringify([
      edgeRoutingContextFor(routing, edge).obstacles,
      routes.map(({ edge, result }) => [
        edge.id,
        result.points,
        edgeRoutingContextFor(routing, edge).obstacles,
        edge.route.mode,
        'points' in edge.route && !!edge.route.points?.length,
        edge.labels?.map((label) => [label.text, label.position]),
      ]),
    ]);
    const batch = routingBatches.get(routing);
    const previous = batch?.labels ?? batch?.previousLabels;
    if (previous?.signature === signature) {
      routing.labelLayouts = copyLabelLayouts(previous.layouts);
      if (batch) batch.labels = previous;
    } else {
      routing.labelLayouts = new Map();
      for (const route of routes.sort((a, b) =>
        a.edge.id.localeCompare(b.edge.id),
      ))
        route.edge.labels?.forEach((_, at) => {
          const layout = place(
            route.edge,
            at,
            route.result.points,
            [
              ...edgeRoutingContextFor(routing, route.edge).obstacles,
              ...obstacles,
            ],
            routes.map((value) => value.result.points),
            routing.registry,
          );
          routing.labelLayouts!.set(`${route.edge.id}:${at}`, layout);
          obstacles.push(layout.bounds);
        });
      if (batch)
        batch.labels = {
          signature,
          layouts: copyLabelLayouts(routing.labelLayouts),
        };
    }
  }
  const cached = routing.routes.get(edge.id);
  return (
    (cached?.edge === edge &&
      routing.labelLayouts.get(`${edge.id}:${index}`)) ||
    place(
      edge,
      index,
      points,
      edgeRoutingContextFor(routing, edge).obstacles,
      [...routing.routes.values()].map((route) => route.result.points),
      routing.registry,
    )
  );
}
