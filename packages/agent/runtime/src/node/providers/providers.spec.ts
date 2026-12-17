import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBlockText } from '@w-sue/board-common';
import { createDocumentFile } from '@w-sue/verd-board-workspace';
import { harnessModelPatch } from './deepseek-profile';
import { createFsWorkspaceHost } from '../workspace-host-fs';
import {
  AGENT_OUTPUT_SCHEMA,
  createAnthropicCompatibleProvider,
  createT3CodeProvider,
  createMemoryAgentSettingsStore,
  createClaudeCliProvider,
  createFileSecretStore,
  createGeminiCliProvider,
  createGlobalConfigAgentSettingsStore,
  createMemorySecretStore,
  createOpenAiCompatibleProvider,
  createOpenCodeCliProvider,
  createDeepSeekHarnessProvider,
  createReadOnlyWorkspaceToolSet,
  maskApiKey,
} from './index';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function writeMockCli(dir: string, name: string, scriptBody: string) {
  const file = path.join(dir, name);
  await fs.writeFile(file, `#!/usr/bin/env node\n${scriptBody}\n`, {
    mode: 0o755,
  });
  return file;
}

async function startHttpStub(
  handler: (
    req: IncomingMessage,
    body: unknown,
    res: ServerResponse,
  ) => void | Promise<void>,
) {
  const server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let parsed: unknown = undefined;
      if (raw.trim()) {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = raw;
        }
      }
      void Promise.resolve(handler(req, parsed, res));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('AgentSecretStore & AgentSettingsStore', () => {
  it('encrypts secrets with 0o600 permissions, masks hints, migrates legacy codex path, and never stores raw keys in global config', async () => {
    const dir = await makeTempDir('verd-secret-store-');
    const secretFile = path.join(dir, 'agent-secrets.json');
    const legacyCodex = path.join(dir, 'codex-executable.json');
    await fs.writeFile(legacyCodex, JSON.stringify('/usr/local/bin/codex'));

    const secretStore = createFileSecretStore(secretFile, {
      encrypt: (plain) => Buffer.from(`enc:${plain}`).toString('base64'),
      decrypt: (cipher) => {
        const decoded = Buffer.from(cipher, 'base64').toString('utf8');
        return decoded.replace(/^enc:/, '');
      },
      requireEncryption: true,
    });
    let globalConfig: Record<string, unknown> = {};
    const settingsStore = createGlobalConfigAgentSettingsStore({
      readGlobalConfig: async () => structuredClone(globalConfig),
      writeGlobalConfig: async (next) => {
        globalConfig = structuredClone(next);
      },
      secretStore,
      legacyCodexExecutablePath: () => legacyCodex,
    });

    const initial = await settingsStore.read();
    expect(initial.activeProvider).toBe('codex');
    expect(initial.codex.executablePath).toBe('/usr/local/bin/codex');
    expect(initial['openai-compatible'].hasApiKey).toBe(false);

    const updated = await settingsStore.write({
      activeProvider: 'openai-compatible',
      providers: {
        'openai-compatible': {
          baseUrl: 'https://example.invalid/v1',
          model: 'gpt-test',
          apiKey: 'sk-super-secret-value-9876',
        },
      },
    });
    expect(updated.activeProvider).toBe('openai-compatible');
    expect(updated['openai-compatible'].hasApiKey).toBe(true);
    expect(updated['openai-compatible'].apiKeyHint).toBe(
      maskApiKey('sk-super-secret-value-9876'),
    );
    expect(JSON.stringify(updated)).not.toContain('sk-super-secret-value-9876');
    expect(JSON.stringify(globalConfig)).not.toContain(
      'sk-super-secret-value-9876',
    );
    expect(await secretStore.get('openai-compatible')).toBe(
      'sk-super-secret-value-9876',
    );
    const stat = await fs.stat(secretFile);
    expect(stat.mode & 0o777).toBe(0o600);
    const rawSecretFile = await fs.readFile(secretFile, 'utf8');
    expect(rawSecretFile).not.toContain('sk-super-secret-value-9876');

    const cleared = await settingsStore.write({
      providers: { 'openai-compatible': { apiKey: null } },
    });
    expect(cleared['openai-compatible'].hasApiKey).toBe(false);
    expect(await secretStore.get('openai-compatible')).toBeUndefined();
  });
});

describe('CLI Agent Providers (Claude / Gemini / OpenCode)', () => {
  it('probes, builds handoffs, and executes Claude Code in read-only plan mode', async () => {
    const dir = await makeTempDir('verd-claude-cli-');
    const bin = await writeMockCli(
      dir,
      'mock-claude',
      `
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('2.1.42 (Claude Code)');
        process.exit(0);
      }
      if (!args.includes('--permission-mode') || args[args.indexOf('--permission-mode') + 1] !== 'plan') {
        console.error('missing plan mode');
        process.exit(1);
      }
      console.log(JSON.stringify({
        is_error: false,
        structured_output: { answer: 'Claude ok', operationsJson: null }
      }));
      `,
    );
    const provider = createClaudeCliProvider({
      executablePath: bin,
      model: 'claude-sonnet-4',
    });
    const status = await provider.probe(dir);
    expect(status.available).toBe(true);
    expect(status.version).toContain('2.1.42');
    expect(status.handoffMode).toBe('cli-command');

    const handoff = await provider.buildHandoff(dir, 'Inspect doc');
    expect(handoff.mode).toBe('cli-command');
    expect(handoff.command).toContain('--model claude-sonnet-4');

    const result = await provider.execute({
      mode: 'optimize',
      root: dir,
      prompt: 'Polish paragraph',
      schema: AGENT_OUTPUT_SCHEMA,
      signal: new AbortController().signal,
      timeoutMs: 10_000,
    });
    expect(result).toEqual({ answer: 'Claude ok', operationsJson: null });
  });

  it('probes and executes Gemini CLI with JSON envelope parsing', async () => {
    const dir = await makeTempDir('verd-gemini-cli-');
    const bin = await writeMockCli(
      dir,
      'mock-gemini',
      `
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('gemini-cli 0.9.1');
        process.exit(0);
      }
      console.log(JSON.stringify({
        response: JSON.stringify({ answer: 'Gemini ok', operationsJson: '[]' })
      }));
      `,
    );
    const provider = createGeminiCliProvider({ executablePath: bin });
    expect((await provider.probe(dir)).available).toBe(true);
    const result = await provider.execute({
      mode: 'optimize',
      root: dir,
      prompt: 'Review diagram',
      schema: AGENT_OUTPUT_SCHEMA,
      signal: new AbortController().signal,
      timeoutMs: 10_000,
    });
    expect(result).toEqual({ answer: 'Gemini ok', operationsJson: '[]' });
  });

  it('probes and executes OpenCode with denied edit/write/bash permissions', async () => {
    const dir = await makeTempDir('verd-opencode-cli-');
    const bin = await writeMockCli(
      dir,
      'mock-opencode',
      `
      const args = process.argv.slice(2);
      if (args.includes('--version')) {
        console.log('opencode 1.2.3');
        process.exit(0);
      }
      const cfg = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
      if (cfg.permission?.edit !== 'deny' || cfg.permission?.write !== 'deny' || cfg.permission?.bash !== 'deny') {
        console.error('missing read-only permission deny');
        process.exit(1);
      }
      console.log(JSON.stringify({ type: 'text', text: JSON.stringify({ answer: 'OpenCode ok', operationsJson: null }) }));
      `,
    );
    const provider = createOpenCodeCliProvider({ executablePath: bin });
    expect((await provider.probe(dir)).available).toBe(true);
    const result = await provider.execute({
      mode: 'start',
      root: dir,
      prompt: 'Check workspace',
      schema: AGENT_OUTPUT_SCHEMA,
      signal: new AbortController().signal,
      timeoutMs: 10_000,
    });
    expect(result).toEqual({ answer: 'OpenCode ok', operationsJson: null });
  });
});

describe('BYOK HTTP API Providers (OpenAI & Anthropic compatible)', () => {
  it('supports OpenAI-compatible json_schema fallback and read-only tool loop', async () => {
    const workspace = await makeTempDir('verd-openai-ws-');
    const host = createFsWorkspaceHost({ defaultRoot: () => workspace });
    const handle = (await host.openWorkspace({ path: workspace }))!;
    const doc = {
      ...createDocumentFile('doc-1', 'Architecture'),
      text: createBlockText('Service A calls B', 'doc-1'),
    };
    await host.commit(handle, {
      transactionId: 'seed-doc',
      writes: [
        {
          path: 'Architecture.verd-doc.json',
          content: JSON.stringify(doc, null, 2),
          expectedVersion: null,
        },
      ],
    });
    await host.closeWorkspace(handle);

    let turns = 0;
    const seenFormats: string[] = [];
    const stub = await startHttpStub((req, body, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'test-model' }] }));
        return;
      }
      const payload = body as {
        response_format?: { type?: string };
        messages: Array<{ role: string; content?: string }>;
      };
      seenFormats.push(payload.response_format?.type ?? 'none');
      if (payload.response_format?.type === 'json_schema') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({ error: { message: 'json_schema unsupported' } }),
        );
        return;
      }
      turns += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (turns === 1) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: {
                        name: 'verd_inspect',
                        arguments: JSON.stringify({ query: 'doc-1' }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }
      const toolReply =
        payload.messages.find((m) => m.role === 'tool')?.content ?? '';
      expect(toolReply).toContain('Service A calls B');
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answer: 'Inspected doc-1 successfully',
                  operationsJson: null,
                }),
              },
            },
          ],
        }),
      );
    });
    try {
      const secrets = createMemorySecretStore({
        'openai-compatible': 'sk-test-1234567890',
      });
      const provider = createOpenAiCompatibleProvider(
        { baseUrl: `${stub.baseUrl}/v1`, model: 'test-model', maxToolSteps: 4 },
        secrets,
      );
      expect((await provider.probe()).available).toBe(true);
      const result = await provider.execute({
        mode: 'start',
        root: workspace,
        prompt: 'Inspect Architecture doc',
        schema: AGENT_OUTPUT_SCHEMA,
        signal: new AbortController().signal,
        timeoutMs: 10_000,
        readOnlyTools: createReadOnlyWorkspaceToolSet(workspace, {
          maxSteps: 4,
        }),
      });
      expect(seenFormats).toContain('json_schema');
      expect(seenFormats).toContain('json_object');
      expect(result).toEqual({
        answer: 'Inspected doc-1 successfully',
        operationsJson: null,
      });
    } finally {
      await stub.close();
    }
  });

  it('supports Anthropic-compatible tool loop ending in submit_verd_result', async () => {
    const workspace = await makeTempDir('verd-anthropic-ws-');
    let turns = 0;
    const stub = await startHttpStub((req, body, res) => {
      if (req.url === '/v1/models') {
        expect(req.headers['x-api-key']).toBe('sk-ant-secret-9999');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      turns += 1;
      void body;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (turns === 1) {
        res.end(
          JSON.stringify({
            content: [
              {
                type: 'tool_use',
                id: 'tu_1',
                name: 'verd_patterns',
                input: {},
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          content: [
            {
              type: 'tool_use',
              id: 'tu_2',
              name: 'submit_verd_result',
              input: {
                answer: 'Anthropic complete',
                operationsJson: null,
              },
            },
          ],
        }),
      );
    });
    try {
      const secrets = createMemorySecretStore({
        'anthropic-compatible': 'sk-ant-secret-9999',
      });
      const provider = createAnthropicCompatibleProvider(
        { baseUrl: stub.baseUrl, model: 'claude-test', maxToolSteps: 4 },
        secrets,
      );
      expect((await provider.probe()).available).toBe(true);
      const result = await provider.execute({
        mode: 'start',
        root: workspace,
        prompt: 'Check patterns',
        schema: AGENT_OUTPUT_SCHEMA,
        signal: new AbortController().signal,
        timeoutMs: 10_000,
        readOnlyTools: createReadOnlyWorkspaceToolSet(workspace, {
          maxSteps: 4,
        }),
      });
      expect(result).toEqual({
        answer: 'Anthropic complete',
        operationsJson: null,
      });
    } finally {
      await stub.close();
    }
  });
});

it('defaults to T3, preserves explicit defaults and keeps project overrides scoped', async () => {
  const store = createMemoryAgentSettingsStore();
  expect((await store.read()).activeProvider).toBe('t3-code');
  await store.write({ activeProvider: 'codex' });
  await store.write({
    providers: {
      't3-code': {
        provider: 'custom',
        model: 'one',
        projects: { '/a': 'alpha', '/b': 'beta' },
      },
    },
  });
  await store.write({
    providers: { 't3-code': { projects: { '/a': 'alpha-2' } } },
  });
  expect(await store.read()).toMatchObject({
    activeProvider: 'codex',
    't3-code': {
      provider: 'custom',
      model: 'one',
      projects: { '/a': 'alpha-2', '/b': 'beta' },
    },
  });
});
it('passes T3 prompts over stdin, selects projects and checks structured replies', async () => {
  const dir = await makeTempDir('verd-t3-');
  const bin = await writeMockCli(
    dir,
    't3',
    `
 const args=process.argv.slice(2);
 if(args[0]==='--version'){console.log('t3 v0.1');process.exit(0)}
 if(args[1]==='list'){console.log('[]');process.exit(0)}
 if(args[0]==='app'){require('node:fs').writeFileSync('opened',args[1]);process.exit(0)}
 const prompt=require('node:fs').readFileSync(0,'utf8');
 if(args.at(-2)==='no-default'){console.error('Pass modelSelection: the project has no default model.');process.exit(1)}
 if(prompt==='wait')process.exit(2);
 if(prompt==='bad'){console.log('{}');process.exit(0)}
 if(args.at(-1)!=='-'||args.includes(prompt))process.exit(1);
 if(!args.includes('--wait')){console.log('{"threadId":"test"}');process.exit(0)}
 const schema=JSON.parse(require('node:fs').readFileSync(args[args.indexOf('--output-schema')+1]));
 if(!schema.required.includes('answer'))process.exit(1);
 console.log(JSON.stringify({output:{answer:args.at(-2)+' '+prompt,operationsJson:null}}));
 `,
  );
  const provider = createT3CodeProvider({
    executablePath: bin,
    projects: { [dir]: 'alpha' },
    provider: 'p',
    model: 'm',
  });
  expect((await provider.probe(dir, undefined, 'model')).available).toBe(true);
  const missing = createT3CodeProvider({
    executablePath: bin,
    projects: { [dir]: 'no-default' },
  });
  expect((await missing.probe(dir)).available).toBe(true);
  await expect(missing.probe(dir, undefined, 'model')).resolves.toMatchObject({
    available: false,
    code: 'AGENT_MODEL_REQUIRED',
  });
  await expect(missing.buildHandoff(dir, 'handoff')).rejects.toThrow(
    'AGENT_MODEL_REQUIRED',
  );
  expect(await provider.buildHandoff(dir, 'handoff')).toMatchObject({
    mode: 'started',
  });
  await createT3CodeProvider({ executablePath: bin }).buildHandoff(dir, 'open');
  expect(await fs.readFile(path.join(dir, 'opened'), 'utf8')).toBe(dir);
  const req = {
    mode: 'optimize' as const,
    root: dir,
    prompt: 'hello',
    schema: AGENT_OUTPUT_SCHEMA,
    signal: new AbortController().signal,
    timeoutMs: 5000,
  };
  await expect(provider.execute(req)).resolves.toEqual({
    answer: 'alpha hello',
    operationsJson: null,
  });
  await expect(provider.execute({ ...req, prompt: 'wait' })).rejects.toThrow(
    'T3_INPUT_REQUIRED',
  );
  await expect(provider.execute({ ...req, prompt: 'bad' })).rejects.toThrow(
    'T3_INVALID_OUTPUT',
  );
  await expect(
    createT3CodeProvider({ executablePath: bin }).execute(req),
  ).resolves.toMatchObject({ answer: dir + ' hello' });
});

it('runs DeepSeek Harness with a private model patch, stdin and read-only permissions', async () => {
  const dir = await makeTempDir('verd-dsh-');
  vi.stubEnv('DSH_HOME', dir);
  const bin = await writeMockCli(
    dir,
    'dsh',
    `
const fs=require('node:fs');
const a=process.argv.slice(2);
if(a[0]==='--version'){console.log('0.3.0');process.exit(0)}
const prompt=fs.readFileSync(0,'utf8');
if(!prompt.includes('check sample')||a[0]!=='headless'||a.slice(-5).join(' ')!=='--permission-mode read-only --approval-policy never -') process.exit(10);
if(!a.includes('--patch')){console.error('MISSING_CREDENTIAL');process.exit(1)}
const patch=a[a.indexOf('--patch')+1];
if(JSON.parse(fs.readFileSync(patch))[0].config.model!=='deepseek-flash')process.exit(11);
console.log(JSON.stringify({answer:patch,operationsJson:null}));
`,
  );
  const provider = createDeepSeekHarnessProvider({
    executablePath: bin,
    model: 'deepseek-flash',
  });
  expect(await provider.probe(dir)).toMatchObject({
    available: true,
    version: '0.3.0',
  });
  expect(await provider.buildHandoff(dir, 'private')).toMatchObject({
    mode: 'cli-command',
    command: expect.stringMatching(/dsh web$/),
    prompt: 'private',
  });
  const request = {
    mode: 'optimize' as const,
    root: dir,
    prompt: 'check sample',
    schema: AGENT_OUTPUT_SCHEMA,
    signal: new AbortController().signal,
    timeoutMs: 10000,
  };
  const result = await provider.execute(request);
  expect(result.operationsJson).toBeNull();
  await expect(fs.stat(result.answer)).rejects.toMatchObject({
    code: 'ENOENT',
  });
  await expect(
    createDeepSeekHarnessProvider({ executablePath: bin }).execute({
      ...request,
      mode: 'start',
    }),
  ).rejects.toThrow('AGENT_AUTH_REQUIRED');
});

it('follows only the active Harness desktop route and delegates credentials to dsh', async () => {
  const home = await makeTempDir('verd-desktop-profile-');
  vi.stubEnv('DSH_HOME', home);
  const dir = path.join(home, 'profiles', 'desktop');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'cordis.patch.yml');
  expect(await harnessModelPatch()).toBeUndefined();
  await fs.writeFile(
    file,
    `
- id: agent-default-model
  config: {provider: custom, model: ds/flash}
- id: llm-pi-ai
  config:
    providers:
      other: {apiKeyEnv: OTHER}
      custom:
        apiKeyEnv: CUSTOM_KEY
        apiKey: never-copy
        baseURL: https://example.test
        models: [{id: ds/flash, name: Flash, headers: {secret: private}}, {id: other}]
- id: unrelated
  config: {permission: write}
`,
  );
  expect(await harnessModelPatch()).toEqual([
    {
      id: 'agent-default-model',
      config: { provider: 'custom', model: 'ds/flash' },
    },
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          custom: {
            apiKeyEnv: 'CUSTOM_KEY',
            baseURL: 'https://example.test',
            models: [{ id: 'ds/flash', name: 'Flash' }],
          },
        },
      },
    },
    { id: 'credentials', disabled: false },
  ]);
  await fs.writeFile(file, '- id: agent-default-model\n  config: [');
  await expect(harnessModelPatch()).rejects.toThrow('DSH_INVALID_PROFILE');
  expect((await harnessModelPatch('manual'))?.[0]).toEqual({
    id: 'agent-default-model',
    config: { provider: 'deepseek-official', model: 'manual' },
  });
});
