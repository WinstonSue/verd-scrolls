import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import {
  agentPreferencesKey,
  readDefaultAgent,
  setDefaultAgent,
} from '../shared/preferences/agent-preferences';
import { WorkspaceDesignProvider } from '../shared/workspace-design';
import {
  WorkspaceSettings,
  type WorkspaceSettingsProps,
} from './workspace-settings';
import { SettingsCenter } from './settings-center';
import type {
  AgentProvidersSettingsView,
  AgentSettingsHostClient,
} from './agent-provider-settings';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
let root: Root;
let container: HTMLDivElement;
const render = async (props: WorkspaceSettingsProps) =>
  act(async () =>
    root.render(
      <React.StrictMode>
        <I18nProvider defaultLanguage="zh" persistLanguage={false}>
          <WorkspaceDesignProvider>
            <WorkspaceSettings {...props} />
          </WorkspaceDesignProvider>
        </I18nProvider>
      </React.StrictMode>,
    ),
  );
const setup = async (patch: Partial<WorkspaceSettingsProps> = {}) => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const props: WorkspaceSettingsProps = {
    config: {},
    defaultName: '项目甲',
    onConfig: vi.fn(),
    onBack: vi.fn(),
    trash: {
      workspaceName: '项目甲',
      entries: [
        {
          entryId: 'trash-a',
          originalPath: 'docs/gone.verd',
          trashedAt: 1,
        },
      ],
      onRestore: vi.fn(async () => {}),
      onPurge: vi.fn(async () => {}),
    },
    ...patch,
  };
  await render(props);
  return props;
};
const button = (label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) =>
      element.getAttribute('aria-label') === label ||
      element.textContent === label,
  )!;
const testId = <T extends HTMLElement = HTMLElement>(id: string) =>
  container.querySelector<T>(`[data-testid="${id}"]`)!;
const click = async (target: HTMLElement) => act(async () => target.click());
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

it('shows a left menu, defaults to settings and keeps an empty workspace trash accessible', async () => {
  const props = await setup({
    trash: {
      workspaceName: '项目甲',
      entries: [],
      onRestore: vi.fn(),
      onPurge: vi.fn(async () => {}),
    },
  });
  const menu = container.querySelector('[role="menu"]')!;
  expect(menu.getAttribute('aria-label')).toBe('设置栏目');
  expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(6);
  expect(menu.querySelector('button')).toBeNull();
  expect(
    testId('settings-nav-workspace.project').getAttribute('aria-current'),
  ).toBe('page');
  expect(testId('workspace-settings-name')).toBeTruthy();
  await click(testId('settings-nav-workspace.trash'));
  expect(
    testId('settings-nav-workspace.trash').getAttribute('aria-current'),
  ).toBe('page');
  expect(testId('workspace-trash').textContent).toContain('当前工作区：项目甲');
  expect(testId('workspace-trash').textContent).toContain('回收站为空');
  expect(button('清空回收站').disabled).toBe(true);
  await click(testId('settings-nav-workspace.project'));
  expect(testId('workspace-settings-name')).toBeTruthy();
  await click(testId('workspace-settings-back'));
  expect(props.onBack).toHaveBeenCalledOnce();
});

it('shows T3 Code as the default Agent and reads persisted and invalid preferences', async () => {
  localStorage.removeItem(agentPreferencesKey);
  try {
    expect(readDefaultAgent()).toBe('t3-code');
    localStorage.setItem(agentPreferencesKey, '{"defaultAgent":"legacy"}');
    await setup();
    await click(testId('settings-nav-personal.agent'));
    const select = testId('settings-default-agent');
    expect(select.getAttribute('data-setting-value')).toBe('t3-code');
    expect(select.textContent).toContain('T3 Code');
    setDefaultAgent('codex');
    expect(JSON.parse(localStorage.getItem(agentPreferencesKey)!)).toEqual({
      defaultAgent: 'codex',
    });
    expect(readDefaultAgent()).toBe('codex');
  } finally {
    localStorage.removeItem(agentPreferencesKey);
  }
});

it('keeps the selected menu item until the draft is accepted and stays on rejection', async () => {
  let finish!: (result: { status: 'rejected'; message: string }) => void;
  const props = await setup({
    onConfig: vi.fn(
      () =>
        new Promise<{ status: 'rejected'; message: string }>((resolve) => {
          finish = resolve;
        }),
    ),
  });
  await act(async () => {
    const input = testId<HTMLInputElement>('workspace-settings-name');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, 'Draft');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(testId('settings-nav-personal.editor'));
  expect(
    testId('settings-nav-workspace.project').getAttribute('aria-current'),
  ).toBe('page');
  expect(
    testId('settings-nav-personal.editor').getAttribute('aria-current'),
  ).toBeNull();
  await act(async () =>
    finish({ status: 'rejected', message: 'Write failed' }),
  );
  expect(
    testId('settings-nav-workspace.project').getAttribute('aria-current'),
  ).toBe('page');
  expect(testId<HTMLInputElement>('workspace-settings-name').value).toBe(
    'Draft',
  );
  props.onConfig = vi.fn(async () => ({ status: 'accepted' }));
  await render(props);
  await click(testId('settings-nav-personal.editor'));
  expect(
    testId('settings-nav-personal.editor').getAttribute('aria-current'),
  ).toBe('page');
});

it('restores entries while preventing duplicate operations or leaving during submission', async () => {
  let finish!: () => void;
  const onRestore = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const props = await setup();
  props.trash!.onRestore = onRestore;
  await render(props);
  await click(testId('settings-nav-workspace.trash'));
  await click(button('还原 gone.verd'));
  expect(testId<HTMLButtonElement>('workspace-settings-back').disabled).toBe(
    true,
  );
  expect(
    testId('settings-nav-workspace.project').getAttribute('aria-disabled'),
  ).toBe('true');
  await click(button('还原 gone.verd'));
  expect(onRestore).toHaveBeenCalledTimes(1);
  await act(async () =>
    testId('workspace-settings-page').dispatchEvent(
      new Event('cancel', { bubbles: true, cancelable: true }),
    ),
  );
  expect(props.onBack).not.toHaveBeenCalled();
  await act(async () => finish());
  await render({ ...props, trash: { ...props.trash!, entries: [] } });
  expect(testId('workspace-trash').textContent).toContain('回收站为空');
  expect(testId('settings-nav-workspace.trash')).toBeTruthy();
  expect(testId<HTMLButtonElement>('workspace-settings-back').disabled).toBe(
    false,
  );
});

it('retains a failed purge confirmation and cancellation does not leave workspace settings', async () => {
  let reject!: (error: Error) => void;
  const onPurge = vi.fn(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
  );
  const props = await setup();
  props.trash!.onPurge = onPurge;
  await render(props);
  await click(testId('settings-nav-workspace.trash'));
  await click(button('清空回收站'));
  expect(testId('workspace-action-confirmation').textContent).toContain(
    '无法从回收站还原',
  );
  expect(testId('workspace-action-confirmation').textContent).toContain(
    '已提交的 Git 历史保留',
  );
  await click(button('确定'));
  expect(button('处理中…').disabled).toBe(true);
  expect(button('取消').disabled).toBe(true);
  await click(button('处理中…'));
  expect(onPurge).toHaveBeenCalledOnce();
  await act(async () => reject(new Error('Storage unavailable')));
  expect(
    testId('workspace-action-confirmation').querySelector('[role="alert"]')
      ?.textContent,
  ).toBe('Storage unavailable');
  await act(async () =>
    testId('workspace-action-confirmation').dispatchEvent(
      new Event('cancel', { bubbles: true, cancelable: true }),
    ),
  );
  expect(
    container.querySelector('[data-testid="workspace-action-confirmation"]'),
  ).toBeNull();
  expect(testId('workspace-settings-page')).toBeTruthy();
  expect(props.onBack).not.toHaveBeenCalled();
});

it('clears only entries captured when confirmation opened', async () => {
  const props = await setup();
  await click(testId('settings-nav-workspace.trash'));
  await click(button('清空回收站'));
  await render({
    ...props,
    trash: {
      ...props.trash!,
      entries: [
        ...props.trash!.entries,
        { entryId: 'trash-later', originalPath: 'later', trashedAt: 2 },
      ],
    },
  });
  await click(button('确定'));
  expect(props.trash!.onPurge).toHaveBeenCalledWith(['trash-a']);
});

it('confirms single-item deletion and hides all writes for readonly trash', async () => {
  const props = await setup();
  await click(testId('settings-nav-workspace.trash'));
  await click(button('永久删除 gone.verd'));
  await click(button('确定'));
  expect(props.trash!.onPurge).toHaveBeenCalledWith(['trash-a']);
  await render({ ...props, trash: { ...props.trash!, readonly: true } });
  expect(testId('workspace-trash').textContent).toContain('gone.verd');
  expect(testId('workspace-trash').querySelectorAll('button')).toHaveLength(0);
});

it('offers explicit retry for an unconfirmed operation and blocks other trash actions', async () => {
  const onRetry = vi.fn(async () => {});
  const props = await setup();
  await render({
    ...props,
    trash: { ...props.trash!, unconfirmed: true, onRetry },
  });
  await click(testId('settings-nav-workspace.trash'));
  expect(button('还原 gone.verd').disabled).toBe(true);
  expect(button('永久删除 gone.verd').disabled).toBe(true);
  await click(button('重试'));
  expect(onRetry).toHaveBeenCalledOnce();
});

it('keeps standalone settings usable without inventing workspace trash data', async () => {
  await setup({ trash: undefined });
  expect(testId('workspace-settings-name')).toBeTruthy();
  expect(
    container.querySelector('[data-testid="settings-nav-workspace.trash"]'),
  ).toBeNull();
});

it('edits project description and reading entries while exposing AI readiness', async () => {
  const props = await setup({
    config: { project: { description: 'Initial', entryDocumentIds: ['home'] } },
    fileChoices: [
      { id: 'home', title: 'home', path: 'home.verd-doc.json' },
      { id: 'overview', title: 'overview', path: 'overview.verd-doc.json' },
    ],
    agent: {
      ready: false,
      diagnostics: [
        { code: 'agent.shared-unready', message: 'Missing shared tools' },
      ],
    },
  });
  await click(testId('settings-nav-workspace.data'));
  expect(testId('workspace-agent-status').textContent).toContain('暂不可用');
  expect(testId('workspace-agent-status').textContent).toContain(
    '外部 AI 助手',
  );
  expect(testId('workspace-agent-status').textContent).toContain(
    '创建和修改文档、图表',
  );
  expect(testId('workspace-agent-status').textContent).toContain(
    '重新打开工作区后重试',
  );
  await click(button('诊断详情'));
  expect(testId('workspace-agent-status').textContent).toContain(
    'agent.shared-unready: Missing shared tools',
  );
  await click(testId('settings-nav-workspace.project'));
  expect(
    testId<HTMLTextAreaElement>('workspace-settings-description').value,
  ).toBe('Initial');
  const input = async (id: string, value: string) =>
    act(async () => {
      const area = testId<HTMLTextAreaElement>(id);
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(area, value);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await input('workspace-settings-description', 'Project context');
  await act(async () =>
    testId('workspace-settings-description').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true }),
    ),
  );
  expect(props.onConfig).toHaveBeenCalledWith({
    project: { description: 'Project context' },
  });
  const addEntry = button('添加入口…');
  await click(addEntry);
  const entrySearch = container.querySelector<HTMLInputElement>(
    '.settings-entry-picker input[type="search"]',
  )!;
  expect(document.activeElement).toBe(entrySearch);
  await act(async () =>
    entrySearch.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(container.querySelector('.settings-entry-picker')).toBeNull();
  expect(document.activeElement).toBe(addEntry);
  await click(addEntry);
  await click(
    container.querySelector<HTMLButtonElement>(
      '.settings-entry-choices button',
    )!,
  );
  expect(props.onConfig).toHaveBeenCalledWith({
    project: { entryDocumentIds: ['home', 'overview'] },
  });
});

it('searches shared metadata and focuses the selected field in the same dialog', async () => {
  await setup();
  const dialog = testId('workspace-settings-page');
  await act(async () => {
    const input = testId<HTMLInputElement>('settings-search');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, '工作区简介');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(
    container.querySelector<HTMLButtonElement>('.settings-search-result')!,
  );
  expect(testId('workspace-settings-page')).toBe(dialog);
  expect(document.activeElement).toBe(testId('workspace-settings-description'));
  await click(testId('settings-nav-personal.general'));
  expect(testId('settings-language')).toBeTruthy();
  expect(container.querySelectorAll('dialog')).toHaveLength(1);
});

it('keeps personal preferences editable in readonly workspaces without showing a background save error', async () => {
  await setup({
    readonly: true,
    persistence: { status: 'error', error: 'Disk unavailable' },
  });
  expect(
    testId<HTMLInputElement>('workspace-settings-name').matches(':disabled'),
  ).toBe(true);
  expect(
    container.querySelector<HTMLInputElement>(
      '[role="combobox"][aria-label="宽度来源"]',
    )!.disabled,
  ).toBe(true);
  expect(button('添加入口…').disabled).toBe(true);
  expect(container.textContent).not.toContain('Disk unavailable');
  await click(testId('settings-nav-personal.general'));
  expect(
    testId<HTMLInputElement>('settings-language').matches(':disabled'),
  ).toBe(false);
  expect(
    container.querySelector('[data-testid="settings-workspace-save"]'),
  ).toBeNull();
});

it('orders selected entry documents, preserves missing IDs and commits only changed project fields', async () => {
  const props = await setup({
    fileChoices: [
      { id: 'home', title: 'Home', path: 'home.verd-doc.json' },
      { id: 'next', title: 'Next', path: 'next.verd-doc.json' },
    ],
    config: {
      project: { description: 'Keep', entryDocumentIds: ['missing', 'home'] },
    },
  });
  expect(testId('workspace-entry-documents').textContent).toContain(
    '文件不存在',
  );
  await click(button('上移 Home'));
  expect(props.onConfig).toHaveBeenLastCalledWith({
    project: { entryDocumentIds: ['home', 'missing'] },
  });
  await click(button('移除 missing'));
  expect(props.onConfig).toHaveBeenLastCalledWith({
    project: { entryDocumentIds: ['home'] },
  });
});

it('shows inherited workspace defaults and supports reset without changing personal preferences', async () => {
  const props = await setup({ config: { mindDefaultWidth: 320 } });
  await click(testId('settings-nav-workspace.project'));
  const select = container.querySelector<HTMLElement>(
    '[role="combobox"][aria-label="宽度来源"]',
  )!;
  await act(async () =>
    select.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })),
  );
  const option = [
    ...container.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((element) => element.textContent?.includes('跟随个人默认值'))!;
  await click(option);
  expect(props.onConfig).toHaveBeenCalledWith({ mindDefaultWidth: undefined });
});

it('surfaces a rejected configuration write and retries the same settings patch', async () => {
  const onConfig = vi
    .fn<WorkspaceSettingsProps['onConfig']>()
    .mockResolvedValueOnce({ status: 'rejected', message: 'Write failed' })
    .mockResolvedValueOnce({ status: 'accepted' });
  await setup({ onConfig });
  await act(async () => {
    const input = testId<HTMLInputElement>('workspace-settings-name');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, 'Draft');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () =>
    testId('workspace-settings-name').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true }),
    ),
  );
  const feedback = testId('settings-workspace-save');
  expect(feedback.textContent).toContain('Write failed');
  await click(
    [...feedback.querySelectorAll('button')].find(
      (candidate) => candidate.textContent === '重试保存',
    )!,
  );
  expect(onConfig.mock.calls).toEqual([
    [{ name: 'Draft' }],
    [{ name: 'Draft' }],
  ]);
  expect(feedback.textContent).toContain('已保存');
});

it('uses a page heading, flat sections and localized built-in version metadata', async () => {
  await setup({
    locale: 'en',
    defaultName: 'Project',
    storage: 'desktop',
    builtin: {
      read: async () => ({
        kind: 'project',
        currentReleaseId: 'content-current',
        releaseId: 'content-bundled',
        hasBackups: false,
        currentVersion: '1.0.0',
        version: '2.0.0',
      }),
      update: vi.fn(),
      backups: vi.fn(),
    },
  });
  await click(testId('settings-nav-workspace.data'));
  expect(container.querySelector('.vm-settings-page__title')?.textContent).toBe(
    'Data and maintenance',
  );
  expect(
    container.querySelector('.settings-sections-panel section section'),
  ).toBeNull();
  expect(testId('builtin-workspace-settings').querySelector('dl')).toBeTruthy();
  expect(testId('builtin-workspace-settings').textContent).toContain('2.0.0');
  expect(testId('builtin-workspace-settings').textContent).not.toMatch(
    /[\u4e00-\u9fff]/,
  );
});

it('opens the actual storage path and defaults bundled replacement to no backup', async () => {
  const update = vi.fn(async () => {}),
    openStorage = vi.fn(async () => {});
  await setup({
    storage: 'desktop',
    storageLocation: '/Users/test/My workspace',
    onOpenStorage: openStorage,
    builtin: {
      read: async () => ({
        kind: 'project',
        currentReleaseId: 'old',
        releaseId: 'new',
        currentVersion: '1.0.0',
        version: '2.0.0',
        hasBackups: false,
      }),
      update,
      backups: vi.fn(),
    },
  });
  await click(testId('settings-nav-workspace.data'));
  expect(testId('workspace-storage-location').textContent).toBe(
    '/Users/test/My workspace',
  );
  await click(testId('workspace-storage-location'));
  expect(openStorage).toHaveBeenCalledOnce();
  await click(button('更新为系统内置内容…'));
  const checkbox = container.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  expect(checkbox.checked).toBe(false);
  await click(button('不备份，全部更新'));
  expect(update).toHaveBeenCalledWith('new', false);
});

it('copies the complete storage path without opening it and reports clipboard failures', async () => {
  const writeText = vi.fn(async (_path: string) => {});
  vi.stubGlobal('navigator', {
    clipboard: { writeText },
    userAgent: navigator.userAgent,
    platform: navigator.platform,
  });
  const onOpenStorage = vi.fn(async () => {});
  const props = await setup({
    readonly: true,
    storage: 'desktop',
    storageLocation: '/Users/test/工作区 with spaces',
    onOpenStorage,
  });
  await click(testId('settings-nav-workspace.data'));
  await click(testId('workspace-storage-copy'));
  expect(writeText).toHaveBeenCalledWith('/Users/test/工作区 with spaces');
  expect(onOpenStorage).not.toHaveBeenCalled();
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    '已复制',
  );

  writeText.mockRejectedValueOnce(new Error('Permission denied'));
  await click(testId('workspace-storage-copy'));
  expect(container.querySelector('[role="status"]')?.textContent).toBe('');
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    '复制失败',
  );
  await click(testId('workspace-storage-copy'));
  expect(container.querySelector('[role="alert"]')).toBeNull();

  await render({ ...props, storage: 'browser' });
  expect(
    container.querySelector('[data-testid="workspace-storage-copy"]'),
  ).toBeNull();
});

it('explains how to use ready external AI tools without empty diagnostics', async () => {
  const props = await setup({ agent: { ready: true, diagnostics: [] } });
  await click(testId('settings-nav-workspace.data'));
  const status = testId('workspace-agent-status');
  expect(status.textContent).toContain('编写工具已就绪');
  expect(status.textContent).toContain('让它读取 AGENTS.md');
  expect(status.textContent).not.toContain('诊断详情');
  await render({ ...props, locale: 'en' });
  expect(status.textContent).toContain('External AI assistants');
  expect(status.textContent).toContain('Authoring tools ready');
  expect(status.textContent).toContain('ask it to read AGENTS.md');
});

it('configures BYOK Agent providers, tests connectivity, and shows MCP setup snippets in personal.agent', async () => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  let state: AgentProvidersSettingsView = {
    version: 1,
    activeProvider: 'openai-compatible',
    't3-code': {},
    codex: {},
    claude: {},
    gemini: {},
    'deepseek-harness': {},
    opencode: {},
    'openai-compatible': {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1',
      apiKeyEnvVar: 'OPENAI_API_KEY',
      maxToolSteps: 8,
      hasApiKey: true,
      apiKeyHint: 'sk-...7788',
    },
    'anthropic-compatible': {
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4-20250514',
      apiKeyEnvVar: 'ANTHROPIC_API_KEY',
      maxToolSteps: 8,
      hasApiKey: false,
    },
  };
  const localAgent: AgentSettingsHostClient = {
    readSettings: vi.fn(async () => state),
    writeSettings: vi.fn(async (patch) => {
      if (patch.activeProvider)
        state = { ...state, activeProvider: patch.activeProvider };
      if (patch.providers?.['openai-compatible']?.apiKey === null) {
        state = {
          ...state,
          'openai-compatible': {
            ...state['openai-compatible'],
            hasApiKey: false,
            apiKeyHint: undefined,
          },
        };
      }
      return state;
    }),
    listProviderStatuses: vi.fn(async () => [
      {
        provider: 'openai-compatible',
        available: true,
        configured: true,
        model: 'gpt-4.1',
        handoffMode: 'in-app',
      },
    ]),
    testProvider: vi.fn(async () => ({
      provider: 'openai-compatible',
      available: true,
      configured: true,
      version: 'gpt-4.1',
      handoffMode: 'in-app',
    })),
    readMcpSetup: vi.fn(async () => ({
      command: '/ws/.verdscrolls/shared/bin/verd',
      args: ['mcp', '--workspace', '/ws'],
      workspaceRoot: '/ws',
      ready: true,
      snippets: {
        claudeCode:
          'claude mcp add verdboard -- /ws/.verdscrolls/shared/bin/verd mcp --workspace /ws',
        codexCli:
          '[mcp_servers.verdboard]\ncommand = "/ws/.verdscrolls/shared/bin/verd"',
        cursor: '{"mcpServers":{"verdboard":{}}}',
        geminiCli: '{"mcpServers":{"verdboard":{}}}',
        openCode: '{"mcp":{"verdboard":{}}}',
      },
    })),
  };
  await act(async () => {
    root.render(
      <I18nProvider defaultLanguage="zh" persistLanguage={false}>
        <WorkspaceDesignProvider>
          <SettingsCenter
            section="personal.agent"
            onSection={() => {}}
            onBack={() => {}}
            localAgent={localAgent}
          />
        </WorkspaceDesignProvider>
      </I18nProvider>,
    );
  });
  await act(async () => {});
  expect(testId('agent-byok-form')).toBeTruthy();
  expect(testId('agent-provider-status-tag').textContent).toContain('已就绪');
  await click(testId('agent-provider-test'));
  expect(localAgent.testProvider).toHaveBeenCalledWith('openai-compatible');
  expect(testId('agent-provider-feedback').textContent).toContain('连接正常');
  expect(testId('agent-mcp-snippet').textContent).toContain('claude mcp add');
  await click(testId('agent-mcp-tab-codexCli'));
  expect(testId('agent-mcp-snippet').textContent).toContain(
    '[mcp_servers.verdboard]',
  );
  await click(testId('agent-byok-clear-key'));
  expect(localAgent.writeSettings).toHaveBeenCalledWith({
    providers: { 'openai-compatible': { apiKey: null } },
  });
  state = {
    ...state,
    activeProvider: 't3-code',
    't3-code': {
      projects: { '/ws': 'my-project', '/other': 'other' },
      provider: 'instance',
      model: 'my-model',
    },
  };
  const handle = { key: 'workspace', name: 'Example' };
  await act(async () =>
    root.render(
      <I18nProvider defaultLanguage="zh" persistLanguage={false}>
        <WorkspaceDesignProvider>
          <SettingsCenter
            key="t3"
            section="personal.agent"
            onSection={() => {}}
            onBack={() => {}}
            localAgent={localAgent}
            workspaceHandle={handle}
          />
        </WorkspaceDesignProvider>
      </I18nProvider>,
    ),
  );
  expect(testId<HTMLInputElement>('agent-t3-project').value).toBe('my-project');
  expect(testId<HTMLInputElement>('agent-t3-provider').value).toBe('instance');
  await click(testId('agent-provider-save'));
  expect(localAgent.writeSettings).toHaveBeenCalledWith({
    providers: {
      't3-code': {
        projects: { '/ws': 'my-project' },
        provider: 'instance',
        model: 'my-model',
        executablePath: '',
      },
    },
  });
  await click(testId('agent-provider-test'));
  expect(localAgent.testProvider).toHaveBeenCalledWith('t3-code', handle);
  expect(testId('agent-provider-feedback').textContent).toContain(
    '模型测试通过',
  );
  expect(testId('agent-provider-status-tag').textContent).toContain(
    '项目可连接',
  );
});
