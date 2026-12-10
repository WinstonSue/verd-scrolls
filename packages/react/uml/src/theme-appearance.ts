import { isNodeCell, type CellStore } from '@w-sue/board-core';
import {
  resolveFrameAppearance,
  frameThemeAppearance,
  type FrameThemeAppearanceContext,
} from '@w-sue/board-react';
import {
  umlRoot,
  type UmlClassData,
  type UmlFragmentData,
  type UmlParticipantData,
  type UmlSequenceData,
} from '@w-sue/board-uml';

const classifiers = ['class', 'interface', 'abstract', 'enum'] as const;
const seriesCache = new WeakMap<CellStore, Map<string, Map<string, number>>>();

const umlSeries = (store: CellStore, frameId: string) => {
  let frames = seriesCache.get(store);
  if (!frames) seriesCache.set(store, (frames = new Map()));
  let indices = frames.get(frameId);
  if (!indices) {
    indices = new Map();
    const root = umlRoot(store, frameId);
    if (root?.kind === 'uml-sequence-root') {
      const participants = (root.data as UmlSequenceData).participantIds;
      participants.forEach((id, ordinal) => indices!.set(id, ordinal));
    }
    frames.set(frameId, indices);
  }
  return indices;
};

const seriesFor = (
  context: FrameThemeAppearanceContext,
  id = context.cell.id,
) => {
  const cell = context.store.cells[id];
  if (isNodeCell(cell) && cell.kind === 'uml-note') return 2;
  if (isNodeCell(cell) && cell.kind === 'uml-fragment') {
    const operator = (cell.data as UmlFragmentData)?.operator;
    return operator === 'alt' ? 2 : operator === 'opt' ? 1 : 0;
  }
  if (isNodeCell(cell) && cell.kind === 'uml-class')
    return Math.max(
      0,
      classifiers.indexOf((cell.data as UmlClassData).classifier),
    );
  return umlSeries(context.store, context.frameId).get(id) ?? 0;
};

const seriesTone = (
  context: FrameThemeAppearanceContext,
  level: 'container' | 'node' | 'emphasis' = 'node',
  id = context.cell.id,
  fillMode: 'overlay' | 'opaque' = 'opaque',
) =>
  frameThemeAppearance(
    { ...context, cell: context.store.cells[id] ?? context.cell },
    `series-${(seriesFor(context, id) % 6) + 1}` as import('@w-sue/board-core').BoardStyleColor,
    level,
    fillMode,
  );

export const umlThemeAppearance = (context: FrameThemeAppearanceContext) => {
  const { cell, theme } = context;
  if (cell.kind === 'uml-fragment')
    return {
      ...seriesTone(context, 'container', cell.id, 'opaque'),
      fill: 'none',
    };
  if (cell.cellType === 'edge') {
    return {
      fill: 'none',
      strokeColor: theme.stroke,
    };
  }
  const tone = seriesTone(context);
  if (cell.kind === 'uml-class') return { ...tone, shadow: 'sm' as const };
  return cell.kind === 'uml-participant' &&
    isNodeCell(cell) &&
    (cell.data as UmlParticipantData).actorType === 'actor'
    ? { ...tone, fill: 'none' }
    : tone;
};

/** Every painted part applies the same Cell field sources to its own defaults. */
export function resolveUmlPartAppearance(
  context: FrameThemeAppearanceContext,
  part: 'title' | 'activation' | 'lifeline' | 'fragment-label',
) {
  if (part === 'fragment-label')
    return resolveFrameAppearance(
      context,
      seriesTone(context, 'emphasis', context.cell.id, 'opaque'),
    );
  const tone = seriesTone(
    context,
    part === 'activation' || part === 'title' ? 'emphasis' : 'node',
  );
  if (part !== 'lifeline') return resolveFrameAppearance(context, tone);
  // A lifeline has no painted fill, even when its participant has a custom fill.
  // Resolve its automatic contrast against the actual canvas behind the line.
  const cell = context.cell;
  return resolveFrameAppearance(
    {
      ...context,
      cell: isNodeCell(cell)
        ? { ...cell, appearance: { ...cell.appearance, fill: 'none' } }
        : cell,
    },
    { ...tone, fill: 'none' },
  );
}
