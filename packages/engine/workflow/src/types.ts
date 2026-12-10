import type { CellId, Point } from '@w-sue/board-core';
export interface WorkflowStartData {
  graphMode: 'dag' | 'process';
  origin: Point;
  memberIds: CellId[];
}
