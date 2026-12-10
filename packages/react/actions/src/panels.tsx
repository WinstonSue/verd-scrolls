import { Check, Search, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  actionLabel,
  type ActionLanguage,
  type ActionResult,
  type BoundAction,
} from '@w-sue/board-common';
import type { ActionSource } from './scope';
import { formatActionShortcut } from './shortcuts';

export type ActionPanelFocus = HTMLElement | (() => HTMLElement | null);
interface PanelProps {
  /** Mount to open. The target is captured on mount before the input is focused. */
  actions: readonly BoundAction[];
  sources?: readonly ActionSource[];
  language?: ActionLanguage;
  onClose(): void;
  returnFocus?: ActionPanelFocus;
  portalTarget?: Element | null;
  scopeId?: string;
}

const CATEGORY_LABELS: Record<string, { zh: string; en: string }> = {
  canvas: { zh: '画布', en: 'Canvas' },
  product: { zh: '应用', en: 'App' },
  workspace: { zh: '工作区', en: 'Workspace' },
  draw: { zh: '绘图', en: 'Draw' },
  mind: { zh: '思维导图', en: 'Mind Map' },
  workflow: { zh: '流程图', en: 'Workflow' },
  architecture: { zh: '架构图', en: 'Architecture' },
  uml: { zh: 'UML', en: 'UML' },
  document: { zh: '文档', en: 'Document' },
  text: { zh: '文本', en: 'Text' },
  edit: { zh: '编辑', en: 'Edit' },
  view: { zh: '视图', en: 'View' },
  arrange: { zh: '排列', en: 'Arrange' },
  layout: { zh: '布局', en: 'Layout' },
  selection: { zh: '选区', en: 'Selection' },
  history: { zh: '历史', en: 'History' },
  navigation: { zh: '导航', en: 'Navigation' },
  help: { zh: '帮助', en: 'Help' },
};

function categoryLabel(category: string, language: ActionLanguage): string {
  const entry = CATEGORY_LABELS[category.toLowerCase()];
  if (!entry) return category;
  return language === 'zh' ? entry.zh : entry.en;
}
const emptySources: readonly ActionSource[] = [];
function usePanelActions(
  actions: readonly BoundAction[],
  sources: readonly ActionSource[],
) {
  const [captured] = useState(() => actions.map((action) => action.capture()));
  const subscribe = useCallback(
    (notify: () => void) => {
      const cleanups = sources.map((source) => source.subscribe(notify));
      return () => cleanups.forEach((cleanup) => cleanup());
    },
    [sources],
  );
  const snapshot = useCallback(
    () => sources.map((source) => source.revision).join(':'),
    [sources],
  );
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return captured;
}
function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();
}
function matches(action: BoundAction, query: string, language: ActionLanguage) {
  const haystack = normalize(
    [
      actionLabel(action.label, language),
      action.category,
      categoryLabel(action.category, language),
      ...(action.keywords ?? []),
    ].join(' '),
  );
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((part) => haystack.includes(part));
}
function sortActions(actions: readonly BoundAction[]) {
  return [...actions].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id),
  );
}
function ModalFrame({
  title,
  children,
  onClose,
  className,
  returnFocus,
  closeLabel = 'Close',
  portalTarget,
  scopeId,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  className?: string;
  returnFocus?: ActionPanelFocus;
  closeLabel?: string;
  portalTarget?: Element | null;
  scopeId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const labelId = useId();
  useLayoutEffect(() => {
    const active = document.activeElement;
    const dialog = ref.current;
    // Focusing a palette input can collapse the browser's contenteditable
    // selection even though the editor still owns the original logical range.
    const selection = document.getSelection();
    const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, at) =>
      selection!.getRangeAt(at).cloneRange(),
    ).filter((range) => active?.contains(range.commonAncestorContainer));
    dialog?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      const target =
        typeof returnFocus === 'function'
          ? returnFocus()
          : (returnFocus ?? active);
      if (
        (target instanceof HTMLElement || target instanceof SVGElement) &&
        target.isConnected &&
        (dialog?.contains(document.activeElement) ||
          document.activeElement === document.body)
      ) {
        target.focus();
        // Adding a DOM range can focus its contenteditable; respect toolbar return targets.
        if (
          ranges.length &&
          ranges.every(
            (range) =>
              target.contains(range.startContainer) &&
              target.contains(range.endContainer),
          )
        ) {
          selection?.removeAllRanges();
          for (const range of ranges) selection?.addRange(range);
        }
      }
    };
    // Capture the logical opener once per open panel, before its search takes focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const keyboard = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.key === 'Process') return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      const focusable = [
        ...(ref.current?.querySelectorAll<HTMLElement>(
          'input, button:not(:disabled), [tabindex="0"]',
        ) ?? []),
      ];
      const first = focusable[0],
        last = focusable.at(-1);
      if (
        (event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  };
  const content = (
    <div
      className="verd-actions-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <dialog
        open
        data-action-panel=""
        data-action-panel-scope={scopeId}
        ref={ref}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={labelId}
        className={`verd-actions-panel ${className ?? ''}`}
        onKeyDown={keyboard}
      >
        <header>
          <h2 id={labelId}>{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel}>
            <X strokeWidth={1.75} size={16} aria-hidden />
          </button>
        </header>
        {children}
      </dialog>
    </div>
  );
  return portalTarget ? createPortal(content, portalTarget) : content;
}
export interface CommandPaletteProps extends PanelProps {
  onResult?(result: ActionResult, actionId: string): void;
}
export function CommandPalette({
  actions,
  sources = emptySources,
  language = 'zh',
  onClose,
  onResult,
  returnFocus,
  portalTarget,
  scopeId,
}: CommandPaletteProps) {
  const captured = usePanelActions(actions, sources);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const keyboardNavRef = useRef(false);
  const filtered = sortActions(captured)
    .filter(
      (action) =>
        action.palette !== false &&
        action.getState().visible &&
        matches(action, query, language),
    )
    .sort(
      (a, b) => Number(b.getState().enabled) - Number(a.getState().enabled),
    );
  const index = Math.min(selected, Math.max(0, filtered.length - 1));
  useEffect(() => {
    if (!keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    const option = listRef.current?.querySelector<HTMLElement>(
      `[id="${listId}-${index}"]`,
    );
    option?.scrollIntoView?.({ block: 'nearest' });
  }, [index, listId]);
  const invoke = (action: BoundAction | undefined) => {
    if (!action) return;
    const state = action.getState();
    if (!state.visible || !state.enabled) return;
    const work = action.execute(undefined, { source: 'palette' });
    onClose();
    void work.then((result) => onResult?.(result, action.id));
  };
  const keyboard = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.key === 'Process') return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!filtered.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const hasEnabled = filtered.some((item) => item.getState().enabled);
      let next = (index + delta + filtered.length) % filtered.length;
      if (hasEnabled) {
        for (let step = 0; step < filtered.length; step++) {
          if (filtered[next].getState().enabled) break;
          next = (next + delta + filtered.length) % filtered.length;
        }
      }
      keyboardNavRef.current = true;
      setSelected(next);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filtered[index];
      if (target?.getState().enabled) invoke(target);
    }
  };
  return (
    <ModalFrame
      title={language === 'zh' ? '命令面板' : 'Command palette'}
      onClose={onClose}
      className="verd-actions-palette"
      returnFocus={returnFocus}
      closeLabel={language === 'zh' ? '关闭命令面板' : 'Close command palette'}
      portalTarget={portalTarget}
      scopeId={scopeId}
    >
      <div className="verd-actions-search">
        <Search size={15} strokeWidth={1.75} aria-hidden />
        <input
          aria-label={language === 'zh' ? '搜索命令' : 'Search commands'}
          placeholder={
            language === 'zh'
              ? '输入命令名称或分类…'
              : 'Type a command or category…'
          }
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={
            filtered[index] ? `${listId}-${index}` : undefined
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={keyboard}
        />
      </div>
      <div
        ref={listRef}
        role="listbox"
        id={listId}
        aria-label={language === 'zh' ? '命令' : 'Commands'}
        className="verd-actions-list"
      >
        {filtered.map((action, at) => {
          const state = action.getState();
          return (
            <button
              key={action.id}
              id={`${listId}-${at}`}
              role="option"
              aria-selected={at === index}
              aria-disabled={!state.enabled}
              data-action-id={action.id}
              data-checked={state.checked || undefined}
              type="button"
              title={state.reason}
              onPointerMove={(event) => {
                const prev = lastPointer.current;
                if (
                  prev &&
                  Math.abs(prev.x - event.clientX) < 2 &&
                  Math.abs(prev.y - event.clientY) < 2
                )
                  return;
                lastPointer.current = { x: event.clientX, y: event.clientY };
                if (state.enabled) setSelected(at);
              }}
              onClick={() => invoke(action)}
            >
              <span className="verd-actions-label">
                <span className="verd-actions-title">
                  {state.checked && (
                    <Check
                      size={14}
                      strokeWidth={2}
                      aria-hidden
                      className="verd-actions-check"
                    />
                  )}
                  {actionLabel(action.label, language)}
                </span>
                <small>
                  {categoryLabel(action.category, language)}
                  {!state.enabled && state.reason ? ` · ${state.reason}` : ''}
                </small>
              </span>
              <span className="verd-actions-keys">
                {action.shortcuts
                  ?.filter((shortcut) => action.shortcutEnabled(shortcut))
                  .map((shortcut, at) => (
                    <kbd key={at}>{formatActionShortcut(shortcut)}</kbd>
                  ))}
              </span>
            </button>
          );
        })}
        {!filtered.length && (
          <p>{language === 'zh' ? '没有匹配的命令' : 'No matching commands'}</p>
        )}
      </div>
      <footer className="verd-actions-footer" aria-hidden="true">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> {language === 'zh' ? '选择' : 'Select'}
        </span>
        <span>
          <kbd>↵</kbd> {language === 'zh' ? '执行' : 'Run'}
        </span>
        <span>
          <kbd>Esc</kbd> {language === 'zh' ? '关闭' : 'Close'}
        </span>
      </footer>
    </ModalFrame>
  );
}
export function ActionHelp({
  actions,
  sources = emptySources,
  language = 'zh',
  onClose,
  returnFocus,
  portalTarget,
  scopeId,
}: PanelProps) {
  const captured = usePanelActions(actions, sources);
  const [query, setQuery] = useState('');
  const filtered = sortActions(captured).filter(
    (action) =>
      action.shortcuts?.length &&
      action.getState().visible &&
      matches(action, query, language),
  );
  const categories = useMemo(
    () => [...new Set(filtered.map((action) => action.category))],
    [filtered],
  );
  return (
    <ModalFrame
      title={language === 'zh' ? '快捷键' : 'Keyboard shortcuts'}
      onClose={onClose}
      className="verd-actions-help"
      returnFocus={returnFocus}
      closeLabel={
        language === 'zh' ? '关闭快捷键帮助' : 'Close keyboard shortcuts'
      }
      portalTarget={portalTarget}
      scopeId={scopeId}
    >
      <div className="verd-actions-search">
        <Search size={15} strokeWidth={1.75} aria-hidden />
        <input
          type="search"
          aria-label={language === 'zh' ? '搜索快捷键' : 'Search shortcuts'}
          placeholder={
            language === 'zh' ? '搜索快捷键或分类…' : 'Search shortcuts…'
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="verd-actions-list">
        {categories.map((category) => (
          <section key={category}>
            <h3>{categoryLabel(category, language)}</h3>
            {filtered
              .filter((action) => action.category === category)
              .map((action) => (
                <div
                  key={action.id}
                  className="verd-actions-help-row"
                  data-action-id={action.id}
                >
                  <span>{actionLabel(action.label, language)}</span>
                  <span className="verd-actions-keys">
                    {action.shortcuts?.map((shortcut, at) => (
                      <kbd key={at}>{formatActionShortcut(shortcut)}</kbd>
                    ))}
                  </span>
                </div>
              ))}
          </section>
        ))}
        {!filtered.length && (
          <p role="status">
            {language === 'zh' ? '没有匹配的快捷键' : 'No matching shortcuts'}
          </p>
        )}
      </div>
    </ModalFrame>
  );
}
