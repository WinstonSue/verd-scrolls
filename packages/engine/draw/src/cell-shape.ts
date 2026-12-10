import {
  nodeShapeGeometry,
  type NodeCell,
  type NodeGeometry,
} from '@w-sue/board-core';
import rough from 'roughjs';

export interface GeometryCellData {
  roughness?: number;
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch' | 'dots' | 'zigzag';
}
export interface CellShapePath {
  d: string;
  stroke: string;
  strokeWidth: number;
  fill?: string;
  strokeDasharray?: string;
  /** Internal structural lines that should not glow on hover/selection. */
  divider?: boolean;
}
const generator = rough.generator();
const seedFor = (id: string) => {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++)
    seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return seed >>> 0 || 1;
};
/** Rough drawing consumes native core geometry; it never projects a BoardElement. */
export const drawCellShapePaths = (
  cell: NodeCell,
  geometry: NodeGeometry = cell.geometry,
  stroke = cell.appearance?.strokeColor ?? '#64748b',
): CellShapePath[] => {
  const shape = nodeShapeGeometry(geometry.outline ?? 'rectangle');
  if (!shape) return [];
  const data = cell.data as GeometryCellData | undefined;
  const parts = shape.parts?.(geometry) ?? [{ d: shape.path(geometry) }];
  const style = cell.appearance?.strokeStyle;
  const roughness = data?.roughness ?? 0;
  const fillStyle = data?.fillStyle ?? 'solid';
  const strokeWidth = cell.appearance?.strokeWidth ?? 2;
  const dashFor = (partDash?: string) =>
    partDash ??
    (style === 'dashed' ? '8 4' : style === 'dotted' ? '2 4' : undefined);
  if (roughness === 0 && fillStyle === 'solid') {
    return parts.flatMap((part, index) => {
      const partFill =
        part.fill === 'none' ? 'none' : (cell.appearance?.fill ?? '#fff');
      const dash =
        stroke !== 'none' ? dashFor(part.strokeDasharray) : undefined;
      const divider = index > 0 && part.fill === 'none';
      const result: CellShapePath[] = [];
      if (partFill !== 'none')
        result.push({
          d: part.d,
          stroke: 'none',
          strokeWidth: 0,
          fill: partFill,
        });
      if (stroke !== 'none' || partFill === 'none')
        result.push({
          d: part.d,
          stroke,
          strokeWidth,
          fill: 'none',
          strokeDasharray: dash,
          divider,
        });
      return result;
    });
  }
  return parts.flatMap((part, index) => {
    const drawable = generator.path(part.d, {
      roughness,
      seed: seedFor(cell.id) + index,
      stroke,
      strokeWidth,
      fill:
        part.fill === 'none' ? undefined : (cell.appearance?.fill ?? '#fff'),
      fillStyle,
      preserveVertices: true,
    });
    return generator.toPaths(drawable).map((path) => ({
      ...path,
      strokeDasharray:
        path.stroke !== 'none' ? dashFor(part.strokeDasharray) : undefined,
      divider: index > 0 && part.fill === 'none',
    }));
  });
};
