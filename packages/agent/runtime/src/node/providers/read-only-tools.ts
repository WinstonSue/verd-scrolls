import { patterns } from '@w-sue/verd-board-agent-patterns/agent';
import { describeAuthoring } from '../../authoring';
import { inspectWorkspace } from '../workspace-operations';
import { readWorkspaceProjectContext } from '../workspace-project';
import type { ReadOnlyToolDefinition, ReadOnlyWorkspaceToolSet } from './types';

const MAX_TOOL_OUTPUT_BYTES = 32 * 1024;

function truncateUtf8(text: string, limit = MAX_TOOL_OUTPUT_BYTES): string {
  if (Buffer.byteLength(text, 'utf8') <= limit) return text;
  const buffer = Buffer.from(text, 'utf8').subarray(0, limit);
  return (
    buffer.toString('utf8') +
    '\n...[truncated to 32 KiB; query a specific fileId or disable includeContent]'
  );
}

const DEFINITIONS: readonly ReadOnlyToolDefinition[] = [
  {
    name: 'verd_context',
    description:
      'Read VerdBoard workspace overview, file list, reading entries, and workspace rules.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'verd_inspect',
    description:
      'Inspect VerdBoard workspace entries, a specific file (by fileId, path, or verd://file/... link), or a specific node (by verd://file/...#cell:... link). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Optional fileId, relative workspace path, or verd:// link. Omit to list workspace entries.',
        },
        includeContent: {
          type: 'boolean',
          description: 'Include full file payload when inspecting a file.',
        },
        includeComments: {
          type: 'boolean',
          description: 'Include comment threads when inspecting a file.',
        },
        includeBlocks: {
          type: 'boolean',
          description:
            'Include document block index when inspecting a document.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'verd_describe',
    description:
      'Return the canonical VerdBoard AuthoringOperation JSON Schema and supported authoring formats.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'verd_patterns',
    description:
      'List built-in VerdBoard diagram and document patterns or inspect one pattern by id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional pattern identifier.' },
      },
      additionalProperties: false,
    },
  },
];

export function createReadOnlyWorkspaceToolSet(
  root: string,
  options: { maxSteps?: number } = {},
): ReadOnlyWorkspaceToolSet {
  const maxSteps = Math.max(1, Math.min(20, options.maxSteps ?? 8));
  let calls = 0;

  return {
    definitions: DEFINITIONS,
    maxSteps,
    async call(name, args) {
      calls += 1;
      if (calls > maxSteps) {
        return JSON.stringify({
          error: `READ_ONLY_TOOL_STEP_LIMIT: reached maximum of ${maxSteps} tool calls; finalize your response now.`,
        });
      }
      try {
        if (name === 'verd_context') {
          const context = await readWorkspaceProjectContext(root);
          return truncateUtf8(JSON.stringify(context));
        }
        if (name === 'verd_inspect') {
          const rawQuery = args['query'];
          const query =
            typeof rawQuery === 'string' && rawQuery.trim()
              ? rawQuery.trim()
              : undefined;
          const inspected = await inspectWorkspace(root, query, {
            includeContent:
              typeof args['includeContent'] === 'boolean'
                ? args['includeContent']
                : undefined,
            includeComments:
              typeof args['includeComments'] === 'boolean'
                ? args['includeComments']
                : undefined,
            includeBlocks:
              typeof args['includeBlocks'] === 'boolean'
                ? args['includeBlocks']
                : undefined,
          });
          return truncateUtf8(JSON.stringify(inspected.result));
        }
        if (name === 'verd_describe') {
          return truncateUtf8(JSON.stringify(describeAuthoring()));
        }
        if (name === 'verd_patterns') {
          const rawId = args['id'];
          const id =
            typeof rawId === 'string' && rawId.trim()
              ? rawId.trim()
              : undefined;
          const result = id ? patterns.find((p) => p.id === id) : patterns;
          if (!result)
            return JSON.stringify({ error: 'Unknown pattern: ' + id });
          return truncateUtf8(JSON.stringify(result));
        }
        return JSON.stringify({ error: 'Unknown read-only tool: ' + name });
      } catch (error) {
        return JSON.stringify({
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },
  };
}
