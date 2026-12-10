import { Minus, Plus } from 'lucide-react';
import { useActionSource } from '@w-sue/board-react-actions';
import { actionLabel } from '@w-sue/board-common';
import { useSyncExternalStore, type RefObject } from 'react';
import type {
  FrameCanvasController,
  FrameCanvasViewState,
} from '@w-sue/board-react';
import { FrameTooltip } from './toolbar/frame-tooltip';

type StructuralViewState = Omit<
  FrameCanvasViewState,
  'zoom' | 'selectionScreenBounds'
>;

/** Camera updates belong to their controls, rather than the whole product page. */
export function createFrameViewStateStore() {
  let view: FrameCanvasViewState | null = null;
  let structural: StructuralViewState | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => view,
    getZoom: () => view?.zoom ?? 1,
    getRecenter: () =>
      !view?.selectionScreenBounds ? 0 : view.dragging ? 2 : 1,
    getStructuralSnapshot: () => structural,
    publish(next: FrameCanvasViewState) {
      if (view === next) return;
      view = next;
      if (
        !structural ||
        structural.canUndo !== next.canUndo ||
        structural.canRedo !== next.canRedo ||
        structural.pending !== next.pending ||
        structural.readonly !== next.readonly ||
        structural.dragging !== next.dragging
      ) {
        structural = {
          canUndo: next.canUndo,
          canRedo: next.canRedo,
          pending: next.pending,
          readonly: next.readonly,
          dragging: next.dragging,
        };
      }
      listeners.forEach((listener) => listener());
    },
  };
}

export type FrameViewStateStore = ReturnType<typeof createFrameViewStateStore>;

export const useFrameStructuralViewState = (store: FrameViewStateStore) =>
  useSyncExternalStore(
    store.subscribe,
    store.getStructuralSnapshot,
    store.getStructuralSnapshot,
  );

export function FrameZoomControls({
  viewStateStore,
  controller,
  language = 'zh',
}: {
  viewStateStore: FrameViewStateStore;
  controller: RefObject<FrameCanvasController | null>;
  language?: 'zh' | 'en';
}) {
  useActionSource(controller.current?.actionSource);
  const zoom = useSyncExternalStore(
    viewStateStore.subscribe,
    viewStateStore.getZoom,
    viewStateStore.getZoom,
  );
  const zh = language === 'zh';
  return (
    <>
      <FrameTooltip content={zh ? '缩小' : 'Zoom out'}>
        <button
          type="button"
          data-testid="canvas-zoom-out"
          aria-label="Zoom out"
          disabled={
            !controller.current?.getActionState('canvas.view.zoom-out').enabled
          }
          onClick={() =>
            controller.current?.executeAction('canvas.view.zoom-out')
          }
        >
          <Minus strokeWidth={1.75} size={15} aria-hidden="true" />
        </button>
      </FrameTooltip>
      <FrameTooltip content={zh ? '重置缩放 (100%)' : 'Reset zoom (100%)'}>
        <button
          type="button"
          className="frame-status-bar__zoom"
          data-testid="canvas-zoom-label"
          aria-label={zh ? '重置缩放为 100%' : 'Reset zoom to 100%'}
          disabled={
            !controller.current?.getActionState('canvas.view.set-zoom', {
              zoom: 1,
            }).enabled
          }
          onClick={() =>
            controller.current?.executeAction('canvas.view.set-zoom', {
              zoom: 1,
            })
          }
        >
          {Math.round(zoom * 100)}%
        </button>
      </FrameTooltip>
      <FrameTooltip content={zh ? '放大' : 'Zoom in'}>
        <button
          type="button"
          data-testid="canvas-zoom-in"
          aria-label="Zoom in"
          disabled={
            !controller.current?.getActionState('canvas.view.zoom-in').enabled
          }
          onClick={() =>
            controller.current?.executeAction('canvas.view.zoom-in')
          }
        >
          <Plus strokeWidth={1.75} size={15} aria-hidden="true" />
        </button>
      </FrameTooltip>
    </>
  );
}

export function FrameRecenterControl({
  viewStateStore,
  controller,
  label,
  language = 'zh',
}: {
  viewStateStore: FrameViewStateStore;
  controller: RefObject<FrameCanvasController | null>;
  label: string;
  language?: 'zh' | 'en';
}) {
  useActionSource(controller.current?.actionSource);
  const action = controller.current
    ?.actions()
    .find((action) => action.id === 'canvas.view.center');
  const recenter = useSyncExternalStore(
    viewStateStore.subscribe,
    viewStateStore.getRecenter,
    viewStateStore.getRecenter,
  );
  if (!recenter) return null;
  return (
    <div className="frame-recenter-control">
      <button
        type="button"
        data-testid="canvas-recenter"
        disabled={recenter === 2 || !action?.getState().enabled}
        onClick={() => controller.current?.executeAction('canvas.view.center')}
      >
        {action ? actionLabel(action.label, language) : label}
      </button>
    </div>
  );
}
