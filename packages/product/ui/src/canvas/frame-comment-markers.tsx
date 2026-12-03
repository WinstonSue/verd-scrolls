import { useSyncExternalStore, type RefObject } from 'react';
import type { CommentThread } from '@sue/board-common';
import { cellArrangementBounds } from '@sue/board-core';
import type { FrameCanvasController } from '@sue/board-react';
import type { FrameViewStateStore } from './frame-view-state';

export function FrameCommentMarkers({
  threads,
  controller,
  view,
  open,
}: {
  threads: readonly CommentThread[];
  controller: RefObject<FrameCanvasController | null>;
  view: FrameViewStateStore;
  open(): void;
}) {
  useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot);
  const canvas = controller.current;
  if (!canvas) return null;
  const { zoom, origination } = canvas.getCamera();
  const counts = new Map<string, number>();
  for (const thread of threads)
    if (thread.status === 'open' && thread.anchor.kind === 'cells')
      for (const id of thread.anchor.cellIds)
        counts.set(id, (counts.get(id) ?? 0) + 1);
  return (
    <div className="frame-comment-markers" data-testid="canvas-comment-markers">
      {[...counts].map(([id, count]) => {
        const bounds = cellArrangementBounds(canvas.runtime.store, id);
        if (!bounds) return null;
        return (
          <button
            key={id}
            type="button"
            aria-label={`Comments: ${count}`}
            style={{
              left: (bounds.x + bounds.width - origination[0]) * zoom,
              top: (bounds.y - origination[1]) * zoom,
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              open();
            }}
          >
            {count}
          </button>
        );
      })}
    </div>
  );
}
