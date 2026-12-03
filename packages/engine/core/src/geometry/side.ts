import type { Point } from '../interfaces/point';
import type { RectangleClient } from '../interfaces/rectangle-client';

export type GeometrySide = 'top' | 'right' | 'bottom' | 'left';

/** Routing quantizes a rotated attachment's exit direction to quarter turns. */
export const rotateGeometrySide = (
  side: GeometrySide,
  rotation: number,
): GeometrySide => {
  const sides: GeometrySide[] = ['right', 'bottom', 'left', 'top'];
  const original = sides.indexOf(side),
    quarter = Math.round(rotation / (Math.PI / 2));
  return sides[(((original + quarter) % 4) + 4) % 4];
};

export const rectangleCenter = (rectangle: RectangleClient): Point => [
  rectangle.x + rectangle.width / 2,
  rectangle.y + rectangle.height / 2,
];

/** 按两个矩形的净间距优先（重叠时按宽高归一化中心差）选出相向的边。 */
export const facingSides = (
  source: RectangleClient,
  target: RectangleClient,
): { sourceSide: GeometrySide; targetSide: GeometrySide } => {
  const [sourceX, sourceY] = rectangleCenter(source);
  const [targetX, targetY] = rectangleCenter(target);
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const gapX =
    target.x > source.x + source.width
      ? target.x - (source.x + source.width)
      : source.x > target.x + target.width
        ? source.x - (target.x + target.width)
        : 0;
  const gapY =
    target.y > source.y + source.height
      ? target.y - (source.y + source.height)
      : source.y > target.y + target.height
        ? source.y - (target.y + target.height)
        : 0;
  const preferVertical =
    gapX !== gapY
      ? gapY > gapX
      : Math.abs(dy) / Math.max(1, (source.height + target.height) / 2) >=
        Math.abs(dx) / Math.max(1, (source.width + target.width) / 2);
  if (preferVertical) {
    return dy >= 0
      ? { sourceSide: 'bottom', targetSide: 'top' }
      : { sourceSide: 'top', targetSide: 'bottom' };
  }
  return dx >= 0
    ? { sourceSide: 'right', targetSide: 'left' }
    : { sourceSide: 'left', targetSide: 'right' };
};

export const sideAnchor = (
  rectangle: RectangleClient,
  side: GeometrySide,
  offset = 0.5,
): Point => {
  const t = offset;
  switch (side) {
    case 'top':
      return [rectangle.x + rectangle.width * t, rectangle.y];
    case 'right':
      return [
        rectangle.x + rectangle.width,
        rectangle.y + rectangle.height * t,
      ];
    case 'bottom':
      return [
        rectangle.x + rectangle.width * t,
        rectangle.y + rectangle.height,
      ];
    case 'left':
    default:
      return [rectangle.x, rectangle.y + rectangle.height * t];
  }
};

export const sideToConnection = (
  side: GeometrySide,
  offset = 0.5,
): [number, number] => {
  switch (side) {
    case 'top':
      return [offset, 0];
    case 'right':
      return [1, offset];
    case 'bottom':
      return [offset, 1];
    case 'left':
    default:
      return [0, offset];
  }
};
