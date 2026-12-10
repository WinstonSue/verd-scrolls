import { createFramePluginSet } from '@w-sue/board-react';
import { createArchitectureUIPlugin } from '@w-sue/board-react-architecture';
import { createDrawUIPlugin } from '@w-sue/board-react-draw';
import {
  createMindUIPlugin,
  type MindUIPluginOptions,
} from '@w-sue/board-react-mind';
import { createUmlUIPlugin } from '@w-sue/board-react-uml';
import { createWorkflowUIPlugin } from '@w-sue/board-react-workflow';
export const createVerdFramePlugins = (
  options: { mind?: MindUIPluginOptions } = {},
) => [
  createDrawUIPlugin(),
  createMindUIPlugin(options.mind),
  createWorkflowUIPlugin(),
  createArchitectureUIPlugin(),
  createUmlUIPlugin(),
];
export const createVerdFramePluginSet = (
  options: { mind?: MindUIPluginOptions } = {},
) => createFramePluginSet(createVerdFramePlugins(options));
