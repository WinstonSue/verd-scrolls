import { createArchitectureFrameSnapshot } from '@w-sue/board-architecture';
import { createMindFrameSnapshot } from '@w-sue/board-mind';
import { createFrameDrawingTool as createDrawingTool } from '@w-sue/board-react-draw';
import {
  createUmlClassFrameSnapshot,
  createUmlSequenceFrameSnapshot,
} from '@w-sue/board-uml';
import { createWorkflowFrameSnapshot } from '@w-sue/board-workflow';
export const createFrameDrawingTool = (
  options: Parameters<typeof createDrawingTool>[0],
) =>
  createDrawingTool({
    ...options,
    frameFactories: {
      mind: createMindFrameSnapshot,
      workflow: createWorkflowFrameSnapshot,
      architecture: createArchitectureFrameSnapshot,
      'uml-class': createUmlClassFrameSnapshot,
      'uml-sequence': createUmlSequenceFrameSnapshot,
    },
  });
