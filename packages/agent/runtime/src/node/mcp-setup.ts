import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { McpSetupInfo } from '@w-sue/verd-board-workspace';
import { shellQuote } from './providers/cli-utils';

export async function buildMcpSetupInfo(
  workspaceRoot?: string,
): Promise<McpSetupInfo> {
  const binName = process.platform === 'win32' ? 'verd.cmd' : 'verd';
  let command = 'npx';
  let args = ['-y', '@w-sue/verd-board-agent', 'mcp'];
  let ready = false;

  if (workspaceRoot) {
    const resolvedRoot = path.resolve(workspaceRoot);
    const localBin = path.join(
      resolvedRoot,
      '.verdscrolls',
      'shared',
      'bin',
      binName,
    );
    const exists = await fs
      .stat(localBin)
      .then((stat) => stat.isFile())
      .catch(() => false);
    if (exists) {
      command = localBin;
      args = ['mcp', '--workspace', resolvedRoot];
      ready = true;
    } else {
      args = [
        '-y',
        '@w-sue/verd-board-agent',
        'mcp',
        '--workspace',
        resolvedRoot,
      ];
    }
  }

  const serverConfig = {
    command,
    args,
  };
  const mcpJson = JSON.stringify(
    { mcpServers: { verdboard: serverConfig } },
    null,
    2,
  );
  const openCodeJson = JSON.stringify(
    {
      mcp: {
        verdboard: {
          type: 'local',
          command: [command, ...args],
          enabled: true,
        },
      },
    },
    null,
    2,
  );
  const quotedCmd = [command, ...args].map(shellQuote).join(' ');
  const claudeCode = `claude mcp add verdboard -- ${quotedCmd}`;
  const codexCli = [
    '[mcp_servers.verdboard]',
    `command = ${JSON.stringify(command)}`,
    `args = ${JSON.stringify(args)}`,
  ].join('\n');

  return {
    command,
    args,
    ...(workspaceRoot ? { workspaceRoot: path.resolve(workspaceRoot) } : {}),
    ready,
    snippets: {
      claudeCode,
      codexCli,
      cursor: mcpJson,
      geminiCli: mcpJson,
      openCode: openCodeJson,
    },
  };
}
