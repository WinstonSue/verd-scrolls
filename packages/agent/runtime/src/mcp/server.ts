import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { McpSessionState } from './session';
import {
  handleVerdMcpToolCall,
  readVerdMcpResource,
  VERD_MCP_RESOURCES,
  VERD_MCP_TOOLS,
} from './tools';

export interface VerdMcpServerOptions {
  defaultWorkspace?: string;
  version?: string;
}

export function createVerdMcpServer(options: VerdMcpServerOptions = {}) {
  const session = new McpSessionState({
    defaultWorkspace: options.defaultWorkspace,
  });
  const server = new Server(
    {
      name: 'verdboard',
      version: options.version ?? '0.2.3',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: VERD_MCP_TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const args =
      request.params.arguments &&
      typeof request.params.arguments === 'object' &&
      !Array.isArray(request.params.arguments)
        ? (request.params.arguments as Record<string, unknown>)
        : {};
    return await handleVerdMcpToolCall(session, request.params.name, args);
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: VERD_MCP_RESOURCES,
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    return await readVerdMcpResource(request.params.uri);
  });

  const close = async () => {
    await session.close();
    await server.close().catch(() => {});
  };

  server.onclose = () => {
    void session.close();
  };

  return { server, session, close };
}

function parseMcpCliArgs(argv: string[]): { workspace?: string } {
  const args = [...argv];
  let workspace: string | undefined;
  while (args.length) {
    const token = args.shift()!;
    if (token === '--workspace' || token === '-w') {
      const value = args.shift();
      if (!value) throw new Error('Missing value for --workspace');
      workspace = value;
      continue;
    }
    if (token.startsWith('--workspace=')) {
      const value = token.slice('--workspace='.length);
      if (!value) throw new Error('Missing value for --workspace');
      workspace = value;
      continue;
    }
    if (token === '--help' || token === '-h') {
      process.stderr.write(
        'Usage: verd mcp [--workspace PATH]\nStarts the VerdBoard MCP server over stdio.\n',
      );
      process.exit(0);
    }
    throw new Error(`Unknown mcp option: ${token}`);
  }
  return { workspace };
}

export async function runMcpStdioServer(argv: string[] = []): Promise<void> {
  const { workspace } = parseMcpCliArgs(argv);
  const { server, session } = createVerdMcpServer({
    defaultWorkspace: workspace,
  });
  const transport = new StdioServerTransport();

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await session.close();
    await server.close().catch(() => {});
  };

  const onSignal = () => {
    void shutdown().finally(() => {
      process.exit(0);
    });
  };

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  process.stdin.once('close', () => {
    void shutdown();
  });
  process.stdin.once('end', () => {
    void shutdown();
  });
  transport.onclose = () => {
    void shutdown();
  };

  await server.connect(transport);
}
