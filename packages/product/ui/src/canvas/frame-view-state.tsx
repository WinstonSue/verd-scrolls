import { Minus, Plus, Ellipsis, Pencil, SlidersHorizontal } from 'lucide-react';
import { useActionSource } from '@w-sue/board-react-actions';
import { actionLabel } from '@w-sue/board-common';
import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import type {
  FrameCanvasController,
  FrameCanvasViewState,
} from '@w-sue/board-react';
import { FrameIconButton } from './toolbar/frame-icon-button';
import { FrameTooltip } from './toolbar/frame-tooltip';

type StructuralViewState = Omit<
  FrameCanvasViewState,
  'zoom' | 'selectionScreenBounds' | 'editing'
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
    showNodeTools: () =>
      !!view?.selectionScreenBounds &&
      !view.dragging &&
      !view.pending &&
      !view.readonly &&
      !view.editing,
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

/** Follow the painted selection without rerendering the canvas during camera motion. */
export function FrameNodeTools({
  view,
  zh,
  edit,
  properties,
  inspectorOpen,
  more,
}: {
  view: FrameViewStateStore;
  zh: boolean;
  edit?: () => void;
  properties(): void;
  inspectorOpen: boolean;
  more(point: [number, number]): void;
}) {
  const visible = useSyncExternalStore(
    view.subscribe,
    view.showNodeTools,
    view.showNodeTools,
  );
  const tools = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = tools.current;
    const area = bar?.parentElement;
    if (!visible || !area || !bar) return;
    const position = () => {
      const bounds = view.getSnapshot()?.selectionScreenBounds;
      if (!bounds) return;
      const rect = area.getBoundingClientRect();
      const x = bounds.x - rect.left,
        y = bounds.y - rect.top;
      const right = x + bounds.width,
        bottom = y + bounds.height;
      const w = bar.offsetWidth,
        h = bar.offsetHeight;
      const margin = 8;
      const above = y - h - 28;
      const below = bottom + 18;
      const top =
        above >= 54 ? above : below + h < rect.height - 48 ? below : 54;
      bar.style.visibility =
        right <= 0 || bottom <= 0 || x >= rect.width || y >= rect.height
          ? 'hidden'
          : 'visible';
      bar.style.left =
        Math.max(
          margin,
          Math.min(
            (Math.max(0, x) + Math.min(rect.width, right) - w) / 2,
            rect.width - w - margin,
          ),
        ) + 'px';
      bar.style.top = top + 'px';
    };
    position();
    const unsubscribe = view.subscribe(position);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(position);
    observer?.observe(area);
    observer?.observe(bar);
    return () => {
      unsubscribe();
      observer?.disconnect();
    };
  }, [view, visible]);
  if (!visible) return null;
  return (
    <div
      ref={tools}
      className="frame-selection-toolbar"
      role="toolbar"
      aria-label={zh ? '节点工具' : 'Node tools'}
    >
      {edit && (
        <FrameIconButton
          icon={Pencil}
          label={zh ? '编辑节点文字' : 'Edit node text'}
          onClick={edit}
        />
      )}
      <FrameIconButton
        icon={SlidersHorizontal}
        label={zh ? '节点属性' : 'Node properties'}
        pressed={inspectorOpen}
        onClick={properties}
      />
      <FrameIconButton
        icon={Ellipsis}
        label={zh ? '更多节点操作' : 'More node actions'}
        hasPopup
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          more([rect.left, rect.bottom + 4]);
        }}
      />
    </div>
  );
}
