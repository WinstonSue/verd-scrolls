import { useSyncExternalStore, type RefObject } from 'react';
import type { CommentThread } from '@w-sue/board-common';
import { cellArrangementBounds } from '@w-sue/board-core';
import type { FrameCanvasController } from '@w-sue/board-react';
import type { FrameViewStateStore } from './frame-view-state';

export function FrameCommentMarkers({
  threads,
  controller,
  view,
  locale,
  activeId,
  open,
}: {
  threads: readonly CommentThread[];
  controller: RefObject<FrameCanvasController | null>;
  view: FrameViewStateStore;
  locale: 'zh' | 'en';
  activeId?: string;
  open(threadIds: string[]): void;
}) {
  useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot);
  const canvas = controller.current;
  if (!canvas) return null;
  const { zoom, origination } = canvas.getCamera();
  const commentsByCell = new Map<string, string[]>();
  for (const thread of threads) {
    if (thread.anchor.kind !== 'cells') continue;
    for (const id of thread.anchor.cellIds) {
      const ids = commentsByCell.get(id) ?? [];
      ids.push(thread.id);
      commentsByCell.set(id, ids);
    }
  }
  return (
    <div className="frame-comment-markers" data-testid="canvas-comment-markers">
      {[...commentsByCell].map(([id, threadIds]) => {
        if (canvas.runtime.store.cells[id]?.hidden) return null;
        const count = threadIds.length;
        const bounds = cellArrangementBounds(canvas.runtime.store, id);
        if (!bounds) return null;
        return (
          <button
            key={id}
            type="button"
            aria-current={
              (activeId !== undefined && threadIds.includes(activeId)) ||
              undefined
            }
            aria-label={
              locale === 'zh' ? `${count} 条评论` : `Comments: ${count}`
            }
            style={{
              left: (bounds.x + bounds.width - origination[0]) * zoom,
              top: (bounds.y - origination[1]) * zoom,
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              open(threadIds);
            }}
          >
            {count}
          </button>
        );
      })}
    </div>
  );
}
