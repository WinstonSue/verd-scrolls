import { createArchitecturePlugin } from '@w-sue/board-architecture';
import { createCellRegistry } from '@w-sue/board-core';
import { createDrawPlugin } from '@w-sue/board-draw';
import { createMindPlugin } from '@w-sue/board-mind';
import { createUmlPlugin } from '@w-sue/board-uml';
import { createWorkflowPlugin } from '@w-sue/board-workflow';
import { mapStandardCellLinks, remapWorkspaceLink } from '@w-sue/board-common';
/** Full-product default only; callers can supply a deliberately smaller registry. */
export const createWorkspaceCellRegistry = () =>
  createCellRegistry({
    links: {
      rewriteHref: remapWorkspaceLink,
      mapStandard: mapStandardCellLinks,
    },
    plugins: [
      createDrawPlugin(),
      createMindPlugin(),
      createWorkflowPlugin(),
      createArchitecturePlugin(),
      createUmlPlugin(),
    ],
  });
