import { memo, useId, type ReactNode } from 'react';
import type { RectangleClient } from '@w-sue/board-core';

const shadows = {
  sm: { dy: 2, blur: 6, opacity: 0.1 },
  md: { dy: 4, blur: 12, opacity: 0.14 },
  lg: { dy: 12, blur: 22, opacity: 0.18 },
};
export const frameShadowFilter = (scope: string, shadow?: string) =>
  shadow && Object.hasOwn(shadows, shadow)
    ? `url(#${scope}-${shadow})`
    : undefined;

/** Cached native bodies carry values only, never a scene/store render closure. */
export const FrameStaticShadow = memo(function FrameStaticShadow({
  shadow,
  bounds,
  content,
  opacity,
}: {
  shadow?: string;
  bounds: RectangleClient;
  content: ReactNode;
  opacity?: number;
}) {
  return (
    <FrameCellShadow shadow={shadow} bounds={bounds}>
      {(filter) => (
        <g filter={filter} opacity={opacity}>
          {content}
        </g>
      )}
    </FrameCellShadow>
  );
});

export function FrameCellShadow({
  shadow,
  bounds,
  children,
}: {
  shadow?: string;
  bounds: RectangleClient;
  children(filter?: string): ReactNode;
}) {
  const scope = `frame-shadow-${useId().replace(/:/g, '')}`;
  const preset =
    shadow && Object.hasOwn(shadows, shadow)
      ? shadows[shadow as keyof typeof shadows]
      : undefined;
  if (!preset) return <>{children()}</>;
  const padding = Math.max(
    52,
    Math.ceil(preset.blur * 1.5 + Math.abs(preset.dy)) + 4,
  );
  return (
    <>
      <defs>
        <filter
          id={`${scope}-${shadow}`}
          filterUnits="userSpaceOnUse"
          x={bounds.x - padding}
          y={bounds.y - padding}
          width={Math.max(1, bounds.width) + padding * 2}
          height={Math.max(1, bounds.height) + padding * 2}
        >
          <feDropShadow
            dx="0"
            dy={preset.dy}
            stdDeviation={preset.blur / 2}
            floodColor="#0f172a"
            floodOpacity={preset.opacity}
          />
        </filter>
      </defs>
      {children(frameShadowFilter(scope, shadow))}
    </>
  );
}
