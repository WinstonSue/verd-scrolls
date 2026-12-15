import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CallToolResult,
  Resource,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import {
  commonSkillPath,
  patternRules,
  patterns,
  patternWorkspaceUrl,
} from '@w-sue/verd-board-agent-patterns/agent';
import { isWorkspaceFile, WORKSPACE_RULES } from '@w-sue/verd-board-workspace';
import type { CommentAnchor, CommentStatus } from '@w-sue/board-common';
import { applyPreparedBatch } from '../apply';
import { describeAuthoring, prepareAuthoringBatch } from '../authoring';
import { checkedAuthoringLease } from '../node/authoring-lease';
import { readNativeSnapshot } from '../node/workspace-lock';
import {
  applyPlanOverlay,
  checkedOutputPath,
  commentOperation,
  inspectWorkspace,
  validateWorkspace,
} from '../node/workspace-operations';
import { readWorkspaceProjectContext } from '../node/workspace-project';
import type { AuthoringOperation, PreparedBatch } from '../types';
import type { McpSessionState } from './session';

const authoring = describeAuthoring();

export const VERD_MCP_TOOLS: Tool[] = [
  {
    name: 'verd_context',
    description:
      'Read VerdBoard workspace overview, entries, reading entries, workspace skills, and agent readiness.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: {
          type: 'string',
          description:
            'Optional workspace directory path. Defaults to server --workspace or cwd discovery.',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_inspect',
    description:
      'Inspect workspace entries, a specific native/Markdown file (by fileId, path, or verd://file/... link), or a specific canvas node (by verd://file/...#cell:... link).',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: { type: 'string' },
        query: {
          type: 'string',
          description:
            'Optional fileId, relative workspace path, or verd:// link. Omit to list entries.',
        },
        includeContent: { type: 'boolean' },
        includeComments: { type: 'boolean' },
        includeBlocks: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_edit_lock',
    description:
      'Inspect, acquire, renew, or release the workspace authoring edit lock. Lease bearer tokens remain private inside the MCP server and are never returned to the caller.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'acquire', 'renew', 'release'],
        },
        workspace: { type: 'string' },
        ownerId: { type: 'string' },
        label: { type: 'string' },
        autoRenew: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_plan',
    description:
      'Validate and prepare a batch of VerdBoard authoring operations against the current workspace version. Caches the prepared batch server-side under planId.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: { type: 'string' },
        operations: {
          type: 'array',
          description: 'Array of VerdBoard AuthoringOperation objects.',
          items: authoring.operationSchema as Record<string, unknown>,
        },
        outPath: {
          type: 'string',
          description:
            'Optional file path outside the workspace to also save the PreparedBatch JSON.',
        },
        dryRunOnly: {
          type: 'boolean',
          description:
            'When true, skip verifying an active edit lock and only compute dry-run diagnostics.',
        },
      },
      required: ['operations'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_validate',
    description:
      'Validate the current workspace or an overlaid prepared plan (by planId or planPath) using authoring or runtime rules.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: { type: 'string' },
        planId: { type: 'string' },
        planPath: { type: 'string' },
        profile: {
          type: 'string',
          enum: ['authoring', 'runtime'],
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_preview',
    description:
      'Render a VerdBoard canvas or native document preview (PNG or SVG) with layout overflow/overlap diagnostics. Returns an MCP image block for PNG previews so multimodal agents can inspect visually.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: { type: 'string' },
        fileId: { type: 'string' },
        planId: { type: 'string' },
        planPath: { type: 'string' },
        format: {
          type: 'string',
          enum: ['png', 'svg'],
        },
        outPath: {
          type: 'string',
          description: 'Optional output path outside the workspace.',
        },
        includeImage: {
          type: 'boolean',
          description: 'Defaults to true for PNG previews.',
        },
      },
      required: ['fileId'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_apply',
    description:
      'Atomically apply a previously planned batch (by planId or planPath) using the MCP session edit lock.',
    inputSchema: {
      type: 'object',
      properties: {
        workspace: { type: 'string' },
        planId: { type: 'string' },
        planPath: { type: 'string' },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'verd_comment',
    description:
      'List, create, reply to, or update status of anchored comments on VerdBoard native documents and canvases.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'create', 'reply', 'set_status'],
        },
        workspace: { type: 'string' },
        fileId: { type: 'string' },
        cellId: { type: 'string' },
        commentId: { type: 'string' },
        id: { type: 'string' },
        anchor: { type: 'object' },
        body: { type: 'string' },
        status: {
          type: 'string',
          enum: ['open', 'resolved'],
        },
        apply: {
          type: 'boolean',
          description:
            'Defaults to true for write actions. Requires an acquired edit lock.',
        },
      },
      required: ['action', 'fileId'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

export const VERD_MCP_RESOURCES: Resource[] = [
  {
    uri: 'verd://guide/authoring',
    name: 'VerdBoard Authoring Guide (SKILL.md)',
    description:
      'Canonical VerdBoard native diagram and document authoring rules and workflow.',
    mimeType: 'text/markdown',
  },
  {
    uri: 'verd://schema/operations',
    name: 'VerdBoard AuthoringOperation JSON Schema',
    description:
      'Machine-readable JSON Schema of all supported AuthoringOperation commands.',
    mimeType: 'application/json',
  },
  {
    uri: 'verd://rules',
    name: 'VerdBoard Runtime & Design Rules',
    description: 'Workspace runtime invariants and visual layout rules.',
    mimeType: 'application/json',
  },
  {
    uri: 'verd://patterns',
    name: 'VerdBoard Built-in Patterns Catalog',
    description: 'Built-in diagram and document authoring patterns.',
    mimeType: 'application/json',
  },
];

export async function readVerdMcpResource(uri: string) {
  if (uri === 'verd://guide/authoring') {
    const skillPath = fileURLToPath(
      new URL(commonSkillPath, patternWorkspaceUrl),
    );
    const text = await fs.readFile(skillPath, 'utf8');
    return {
      contents: [{ uri, mimeType: 'text/markdown', text }],
    };
  }
  if (uri === 'verd://schema/operations') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(describeAuthoring(), null, 2),
        },
      ],
    };
  }
  if (uri === 'verd://rules') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(
            { runtime: WORKSPACE_RULES, design: patternRules },
            null,
            2,
          ),
        },
      ],
    };
  }
  if (uri === 'verd://patterns') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(patterns, null, 2),
        },
      ],
    };
  }
  throw new Error(`Unknown MCP resource: ${uri}`);
}

function jsonText(payload: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
  };
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Missing or invalid "${field}"`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function resolvePlanInput(
  session: McpSessionState,
  root: string,
  planId?: string,
  planPath?: string,
): Promise<PreparedBatch | undefined> {
  if (planId) return session.getPlan(root, planId);
  if (planPath) {
    const raw = await fs.readFile(path.resolve(planPath), 'utf8');
    return JSON.parse(raw) as PreparedBatch;
  }
  return undefined;
}

export async function handleVerdMcpToolCall(
  session: McpSessionState,
  name: string,
  args: Record<string, unknown> = {},
): Promise<CallToolResult> {
  try {
    const workspaceArg = optionalString(args['workspace']);
    const root = await session.resolveWorkspace(workspaceArg);

    switch (name) {
      case 'verd_context': {
        const context = await readWorkspaceProjectContext(root);
        return jsonText(context);
      }

      case 'verd_inspect': {
        const inspected = await inspectWorkspace(
          root,
          optionalString(args['query']),
          {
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
          },
        );
        return jsonText(inspected.result);
      }

      case 'verd_edit_lock': {
        const action = asString(args['action'], 'action');
        if (action === 'status') {
          return jsonText(await session.statusLease(root));
        }
        if (action === 'acquire') {
          return jsonText(
            await session.acquireLease(root, {
              ownerId: optionalString(args['ownerId']),
              label: optionalString(args['label']),
              autoRenew:
                typeof args['autoRenew'] === 'boolean'
                  ? args['autoRenew']
                  : true,
            }),
          );
        }
        if (action === 'renew') {
          return jsonText(await session.renewLease(root));
        }
        if (action === 'release') {
          return jsonText(await session.releaseLease(root));
        }
        throw new Error(`Unknown edit-lock action: ${action}`);
      }

      case 'verd_plan': {
        if (!Array.isArray(args['operations'])) {
          throw new Error('Missing or invalid "operations" array');
        }
        const dryRunOnly = args['dryRunOnly'] === true;
        const credential = session.getCredential(root);
        if (!dryRunOnly && credential) {
          await checkedAuthoringLease(root, credential);
        }
        const snapshot = await readNativeSnapshot(root);
        const batch = await prepareAuthoringBatch(
          snapshot,
          args['operations'] as AuthoringOperation[],
        );
        const planId = session.rememberPlan(root, batch);
        let planFile: string | undefined;
        const outPath = optionalString(args['outPath']);
        if (outPath) {
          planFile = await checkedOutputPath(root, outPath);
          await fs.writeFile(planFile, JSON.stringify(batch, null, 2) + '\n');
        }
        return jsonText({
          planId,
          transactionId: batch.transactionId,
          workspaceVersion: batch.workspaceVersion,
          changes: batch.changes,
          idMap: batch.idMap,
          diagnostics: batch.diagnostics,
          valid: !batch.diagnostics.some((d) => d.severity === 'error'),
          ...(planFile ? { planFile } : {}),
        });
      }

      case 'verd_validate': {
        const plan = await resolvePlanInput(
          session,
          root,
          optionalString(args['planId']),
          optionalString(args['planPath']),
        );
        const profile = (optionalString(args['profile']) ?? 'authoring') as
          'authoring' | 'runtime';
        const validated = await validateWorkspace(root, { plan, profile });
        return jsonText(validated.result);
      }

      case 'verd_preview': {
        const fileId = asString(args['fileId'], 'fileId');
        const format = (optionalString(args['format']) ?? 'png') as
          'png' | 'svg';
        if (format !== 'png' && format !== 'svg') {
          throw new Error(`Unsupported preview format: ${format}`);
        }
        const plan = await resolvePlanInput(
          session,
          root,
          optionalString(args['planId']),
          optionalString(args['planPath']),
        );
        const snapshot = await readNativeSnapshot(root);
        const entries = applyPlanOverlay(snapshot, plan);
        const { previewAuthoring } = await import('../preview');
        const outPath = optionalString(args['outPath']);
        let tempDir: string | undefined;
        let outputTarget: string;
        if (outPath) {
          outputTarget = await checkedOutputPath(root, outPath);
        } else {
          tempDir = await fs.mkdtemp(
            path.join(os.tmpdir(), 'verd-mcp-preview-'),
          );
          outputTarget = path.join(tempDir, `preview.${format}`);
        }
        try {
          const preview = await previewAuthoring(
            entries
              .filter((e) => isWorkspaceFile(e.file))
              .map((e) => e.file as never),
            fileId,
            outputTarget,
            { workspaceRoot: root },
          );
          const includeImage =
            args['includeImage'] !== false && format === 'png';
          const content: CallToolResult['content'] = [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ...preview,
                  ...(tempDir ? { output: undefined } : {}),
                },
                null,
                2,
              ),
            },
          ];
          if (includeImage) {
            const bytes = await fs.readFile(outputTarget);
            content.push({
              type: 'image',
              data: bytes.toString('base64'),
              mimeType: 'image/png',
            });
          } else if (format === 'svg' && !outPath) {
            const svg = await fs.readFile(outputTarget, 'utf8');
            content.push({ type: 'text', text: svg });
          }
          return { content };
        } finally {
          if (tempDir) {
            await fs
              .rm(tempDir, { recursive: true, force: true })
              .catch(() => {});
          }
        }
      }

      case 'verd_apply': {
        const plan = await resolvePlanInput(
          session,
          root,
          optionalString(args['planId']),
          optionalString(args['planPath']),
        );
        if (!plan) {
          throw new Error('Provide either "planId" or "planPath" to apply');
        }
        const credential = session.getCredential(root);
        if (!credential) {
          throw new Error(
            'EDIT_LEASE_REQUIRED: call verd_edit_lock with action="acquire" before applying changes',
          );
        }
        const receipt = await applyPreparedBatch(root, plan, credential);
        return jsonText(receipt);
      }

      case 'verd_comment': {
        const action = asString(args['action'], 'action');
        const fileId = asString(args['fileId'], 'fileId');
        if (action === 'list') {
          return jsonText(
            await commentOperation(root, {
              action: 'list',
              fileId,
              cellId: optionalString(args['cellId']),
            }),
          );
        }
        const shouldApply = args['apply'] !== false;
        const credential = session.getCredential(root);
        if (action === 'create') {
          if (!args['anchor'] || typeof args['anchor'] !== 'object') {
            throw new Error('Missing or invalid "anchor"');
          }
          return jsonText(
            await commentOperation(root, {
              action: 'create',
              fileId,
              id: optionalString(args['id']),
              anchor: args['anchor'] as CommentAnchor,
              body: asString(args['body'], 'body'),
              credential,
              apply: shouldApply,
            }),
          );
        }
        if (action === 'reply') {
          return jsonText(
            await commentOperation(root, {
              action: 'reply',
              fileId,
              commentId: asString(args['commentId'], 'commentId'),
              body: asString(args['body'], 'body'),
              credential,
              apply: shouldApply,
            }),
          );
        }
        if (action === 'set_status') {
          const status = asString(args['status'], 'status') as CommentStatus;
          if (status !== 'open' && status !== 'resolved') {
            throw new Error(`Invalid comment status: ${status}`);
          }
          return jsonText(
            await commentOperation(root, {
              action: 'set_status',
              fileId,
              commentId: asString(args['commentId'], 'commentId'),
              status,
              credential,
              apply: shouldApply,
            }),
          );
        }
        throw new Error(`Unknown comment action: ${action}`);
      }

      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  } catch (error) {
    return errorResult(error);
  }
}
