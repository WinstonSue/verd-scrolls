import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { WorkspaceTabBar, WorkspaceTabs } from '@w-sue/verd-board-ui';
import { workspaceFileDisplayName } from '@w-sue/verd-board-workspace';
import type {
  ExternalFileBinding,
  LocalAgentClient,
  WorkspaceHost,
} from '@w-sue/verd-board-workspace';
import {
  ExternalFileApp,
  type ExternalFileActions,
  type ExternalFileEditorControls,
} from './external-file-app';

interface QuickTabsState {
  tabs: ExternalFileBinding[];
  activeKey: string | null;
}

export interface QuickFileTabsHost {
  restore(): Promise<QuickTabsState>;
  subscribeOpen(
    listener: (binding: ExternalFileBinding) => Promise<void>,
  ): () => void;
  select(key: string | null): Promise<void>;
  close(key: string): Promise<void>;
  editor(binding: ExternalFileBinding): {
    host: WorkspaceHost;
    actions: ExternalFileActions;
    agent: LocalAgentClient;
  };
}

function QuickFilePane({
  api,
  binding,
  visible,
  controls,
  rename,
}: {
  api: QuickFileTabsHost;
  binding: ExternalFileBinding;
  visible: boolean;
  controls: Map<string, ExternalFileEditorControls>;
  rename(key: string, name: string): void;
}) {
  const key = binding.handle.key;
  const initialBinding = useRef(binding).current;
  const editor = useMemo(
    () => api.editor(initialBinding),
    [api, initialBinding],
  );
  const register = useCallback(
    (value: ExternalFileEditorControls) => {
      controls.set(key, value);
      return () => {
        controls.delete(key);
      };
    },
    [controls, key],
  );
  const onRename = useCallback(
    (name: string) => rename(key, name),
    [key, rename],
  );
  return (
    <div className="quick-file-pane" hidden={!visible} inert={!visible}>
      <ExternalFileApp
        {...editor}
        binding={initialBinding}
        embedded
        visible={visible}
        registerEditor={register}
        onRename={onRename}
      />
    </div>
  );
}

export function useQuickFileTabs(
  api: QuickFileTabsHost | undefined,
  options: {
    ready: boolean;
    visible: boolean;
    locale: 'zh' | 'en';
    enter(): Promise<boolean>;
  },
) {
  const { ready, visible, locale } = options;
  const enter = useRef(options.enter);
  enter.current = options.enter;
  const current = useRef<QuickTabsState>({ tabs: [], activeKey: null });
  const [state, setState] = useState(current.current);
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState('');
  const controls = useRef(new Map<string, ExternalFileEditorControls>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const target = useMemo(
    () =>
      api && typeof document !== 'undefined'
        ? document.createElement('div')
        : undefined,
    [api],
  );
  const focusAfterClose = useRef(false);
  useLayoutEffect(() => {
    if (!focusAfterClose.current) return;
    focusAfterClose.current = false;
    if (visible && state.activeKey === null)
      target
        ?.querySelector<HTMLElement>(
          '[data-testid="quick-file-create-document"]',
        )
        ?.focus();
  }, [state, target, visible]);
  const slot = useCallback(
    (node: HTMLDivElement | null) => {
      if (node && target) node.append(target);
      else target?.remove();
    },
    [target],
  );
  const update = useCallback((value: QuickTabsState) => {
    current.current = value;
    setState(value);
  }, []);
  const flushActive = useCallback(async () => {
    const key = current.current.activeKey;
    if (key) await controls.current.get(key)?.flushEditing();
  }, []);
  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = queue.current.then(async () => {
      setError('');
      await task();
    });
    queue.current = next.catch((cause) => setError(String(cause)));
    return next;
  }, []);

  useEffect(() => {
    if (!api) return;
    let live = true;
    void api
      .restore()
      .then(
        (value) => {
          if (live) update(value);
        },
        (cause) => {
          if (live) setError(String(cause));
        },
      )
      .finally(() => {
        if (live) setRestored(true);
      });
    return () => {
      live = false;
    };
  }, [api, update]);
  useEffect(() => {
    if (!api || !ready || !restored) return;
    return api.subscribeOpen((binding) =>
      enqueue(async () => {
        const key = binding.handle.key;
        if (current.current.activeKey !== key) await flushActive();
        if (!(await enter.current())) throw new Error('当前页面暂时无法切换');
        await api.select(key);
        const { tabs } = current.current;
        update({
          tabs: tabs.some((tab) => tab.handle.key === key)
            ? tabs
            : [...tabs, binding],
          activeKey: key,
        });
      }),
    );
  }, [api, enqueue, flushActive, ready, restored, update]);

  const select = (key: string | null) =>
    enqueue(async () => {
      if (!api || current.current.activeKey === key) return;
      await flushActive();
      await api.select(key);
      update({ ...current.current, activeKey: key });
    });
  const close = (key: string) =>
    enqueue(async () => {
      if (!api) return;
      const { tabs, activeKey } = current.current;
      const index = tabs.findIndex((tab) => tab.handle.key === key);
      if (index < 0) return;
      const editor = controls.current.get(key);
      await editor?.flushForClose();
      try {
        await api.close(key);
      } catch (cause) {
        editor?.resume();
        throw cause;
      }
      const remaining = tabs.filter((tab) => tab.handle.key !== key);
      const nextKey =
        activeKey === key
          ? ((remaining[index] ?? remaining[index - 1])?.handle.key ?? null)
          : activeKey;
      focusAfterClose.current = nextKey === null;
      update({ tabs: remaining, activeKey: nextKey });
    });
  const rename = useCallback(
    (key: string, displayName: string) => {
      update({
        ...current.current,
        tabs: current.current.tabs.map((tab) =>
          tab.handle.key === key ? { ...tab, displayName } : tab,
        ),
      });
    },
    [update],
  );

  return {
    slot,
    flushActive,
    listVisible: visible && state.activeKey === null,
    reportOpenError: setError,
    showList: () => select(null).catch(() => {}),
    render(list: ReactNode) {
      if (!api || !target) return null;
      return createPortal(
        <div
          className="quick-file-tabs"
          data-testid="quick-file-tabs"
          hidden={!visible}
          inert={!visible}
        >
          <WorkspaceTabBar
            overview="quick-create"
            active={state.activeKey === null}
            locale={locale}
            onOverview={() => void select(null).catch(() => {})}
          >
            {state.tabs.length > 0 && (
              <WorkspaceTabs
                locale={locale}
                reorderable={false}
                tabs={state.tabs.map(({ handle, displayName }) => ({
                  id: handle.key,
                  title: workspaceFileDisplayName(displayName),
                }))}
                activeTabId={state.activeKey}
                onActivate={(key) => void select(key).catch(() => {})}
                onClose={close}
              />
            )}
          </WorkspaceTabBar>
          {error && <p role="alert">{error}</p>}
          <div
            className="quick-file-pane"
            hidden={state.activeKey !== null}
            inert={state.activeKey !== null}
          >
            {list}
          </div>
          {state.tabs.map((binding) => (
            <QuickFilePane
              key={binding.handle.key}
              api={api}
              binding={binding}
              visible={visible && binding.handle.key === state.activeKey}
              controls={controls.current}
              rename={rename}
            />
          ))}
        </div>,
        target,
      );
    },
  };
}
