import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Link as LinkIcon,
  MoreHorizontal,
} from 'lucide-react';
import { useFrameTheme, frameThemeStyle } from './frame-theme';
import { useFrameI18n } from './frame-i18n';
import './frame-text-editor.scss';
import { useContext } from 'react';
import {
  CascadingMenuItem,
  LinkEditorHost,
  useRichTextLinks,
} from '@w-sue/board-react-text';
import {
  FrameRichTextLinkContext,
  FrameRichTextLinkPolicyContext,
} from './frame-rich-text';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { useFrameWheelPortal } from './frame-wheel';
import { FrameColorInput } from './frame-color-input';
import {
  Alignment,
  textWithDefaultAlignment,
  textWithoutDefaultAlignment,
  type BoardTextDocument,
  type BoardTextController,
} from '@w-sue/board-common';
import {
  LineText,
  ParagraphText,
  type TextChangeData,
} from '@w-sue/board-react-text';

export function FrameTextEditor({
  text,
  mode = text.kind,
  style,
  defaultAlign,
  readonly,
  sourceFileId,
  linkEditable = true,
  onChange,
  onClose,
  onExitKey,
  onTab,
  onHistory,
}: {
  text: BoardTextDocument;
  mode?: 'inline' | 'block';
  /** The same base typography and layout overrides as FrameRichText. */
  style?: CSSProperties;
  defaultAlign?: Alignment;
  readonly: boolean;
  sourceFileId?: string;
  linkEditable?: boolean;
  onChange(
    change: TextChangeData,
  ): void | Promise<{ status?: string; message?: string } | undefined>;
  onClose(): void;
  /** Keyboard exit returns focus to the canvas. Blur keeps the control just clicked. */
  onExitKey?(): void;
  onTab?(): void;
  onHistory(action: 'undo' | 'redo'): void;
}) {
  const host = useContext(FrameRichTextLinkContext);
  const linkEditor = useContext(LinkEditorHost);
  const policy = useContext(FrameRichTextLinkPolicyContext);
  const linkEvents = useRichTextLinks({
    ...policy,
    readonly,
    onOpenLink: host
      ? (href) => {
          void host.openLink(href);
        }
      : undefined,
  });
  const theme = useFrameTheme();
  const { language } = useFrameI18n();
  const zh = language === 'zh';
  const [selectionVisible, setSelectionVisible] = useState(false);
  const [panel, setPanel] = useState<'link' | 'more' | null>(null);
  const [formatMenu, setFormatMenu] = useState<'size' | 'alignment' | null>(
    null,
  );
  const composing = useRef(false);
  const selectedRange = useRef<Range | null>(null);
  const effectiveText = useMemo(
    () => (defaultAlign ? textWithDefaultAlignment(text, defaultAlign) : text),
    [text, defaultAlign],
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  useFrameWheelPortal(toolbarRef);
  useLayoutEffect(() => {
    if (readonly || !selectionVisible) return;
    let frame = 0;
    const position = () => {
      const body = bodyRef.current;
      const toolbar = toolbarRef.current;
      if (body && toolbar) {
        const anchor =
          selectedRange.current?.getBoundingClientRect() ??
          body.getBoundingClientRect();
        const controls = toolbar.getBoundingClientRect();
        const margin = 8;
        const left = Math.max(
          margin,
          Math.min(
            anchor.left + (anchor.width - controls.width) / 2,
            window.innerWidth - controls.width - margin,
          ),
        );
        const above = anchor.top - controls.height - margin;
        const top = Math.max(
          margin,
          Math.min(
            above >= margin ? above : anchor.bottom + margin,
            window.innerHeight - controls.height - margin,
          ),
        );
        if (toolbar.style.left !== `${left}px`)
          toolbar.style.left = `${left}px`;
        if (toolbar.style.top !== `${top}px`) toolbar.style.top = `${top}px`;
        if (toolbar.style.visibility !== 'visible')
          toolbar.style.visibility = 'visible';
      }
      // Camera transforms do not resize the text DOM. Track its screen rectangle
      // while editing so zoom, pan and nested/rotated frames stay anchored.
      frame = requestAnimationFrame(position);
    };
    position();
    return () => cancelAnimationFrame(frame);
  }, [readonly, selectionVisible, panel]);
  const [controller, setController] = useState<BoardTextController | null>(
    null,
  );
  const [epoch, setEpoch] = useState(0);
  const restoringRef = useRef(false);
  const editingLink = useRef(false);
  const commitReceipt = useRef<
    Promise<void | { status?: string; message?: string }> | undefined
  >(undefined);
  const readCommitReceipt = () => commitReceipt.current;
  useEffect(() => {
    restoringRef.current = false;
  });
  const commit = (change: TextChangeData) => {
    refresh((value) => value + 1);
    commitReceipt.current = Promise.resolve(
      onChange(
        defaultAlign
          ? {
              ...change,
              oldText: text,
              newText: textWithoutDefaultAlignment(
                change.newText,
                text,
                defaultAlign,
              ),
            }
          : change,
      ),
    );
    void commitReceipt.current.then((result) => {
      if (result?.status !== 'rejected') return;
      restoringRef.current = true;
      setEpoch((value) => value + 1);
    });
  };
  const selectionRef = useRef<{
    from: number;
    to: number;
    collapsed: boolean;
  } | null>(null);
  const [link, setLink] = useState('');
  const [, refresh] = useState(0);
  const restoreSelection = () => {
    const selection = selectionRef.current;
    if (selection) controller?.selectRange(selection.from, selection.to);
  };
  const latest = useRef({ controller, readonly, effectiveText, epoch });
  latest.current = { controller, readonly, effectiveText, epoch };
  const openLinkEditor = () => {
    if (!controller || !linkEditable || readonly || composing.current) return;
    if (!linkEditor) {
      setLink(controller.getActiveLink()?.href ?? '');
      setPanel(panel === 'link' ? null : 'link');
      return;
    }
    const selection = toolbarRef.current?.contains(document.activeElement)
      ? (selectionRef.current ?? controller.getSelection())
      : controller.getSelection();
    if (!selection) return;
    const href = controller.getActiveLink()?.href;
    const original = JSON.stringify(controller.document.content);
    const originalText = JSON.stringify(effectiveText.content);
    const isCurrent = () =>
      !!bodyRef.current?.isConnected &&
      latest.current.controller === controller &&
      latest.current.epoch === epoch &&
      !latest.current.readonly &&
      JSON.stringify(latest.current.effectiveText.content) === originalText &&
      JSON.stringify(controller.document.content) === original;
    editingLink.current = true;
    setPanel(null);
    linkEditor({
      sourceFileId,
      href,
      canRemove: !!href,
      canInsertText: selection.collapsed && !href && !!controller.insertLink,
      isCurrent,
      async commit(href, label, signal) {
        if (signal?.aborted || !isCurrent())
          return { status: 'cancelled', code: 'stale-context' };
        controller.selectRange(selection.from, selection.to);
        commitReceipt.current = undefined;
        if (href && label) controller.insertLink?.(href, label);
        else controller.setLink(href ? { href } : null);
        const result = await readCommitReceipt();
        return result?.status === 'rejected'
          ? {
              status: 'rejected',
              code: 'edit-rejected',
              message: result.message,
            }
          : { status: 'completed' };
      },
      finish(reason) {
        editingLink.current = false;
        if (
          reason === 'invalidated' ||
          (reason === 'cancelled' && !isCurrent())
        )
          return;
        if (reason === 'cancelled')
          controller.selectRange(selection.from, selection.to);
        controller.focus('preserve');
        document.dispatchEvent(new Event('selectionchange'));
      },
    });
  };
  useEffect(() => {
    let pending = 0;
    const readSelection = () => {
      if (toolbarRef.current?.contains(document.activeElement)) return;
      const native = window.getSelection();
      const selection = controller?.getSelection();
      if (
        !readonly &&
        !composing.current &&
        selection &&
        bodyRef.current?.contains(document.activeElement) &&
        bodyRef.current.contains(native?.anchorNode ?? null) &&
        bodyRef.current.contains(native?.focusNode ?? null)
      ) {
        // Commit the browser's selection before rendering controls. Otherwise
        // an editor view update can restore its previous model range while
        // the native selection observer is still pending.
        controller?.selectRange(selection.from, selection.to);
      }
      const visible =
        !readonly &&
        !composing.current &&
        !!selection &&
        !selection.collapsed &&
        !!native &&
        !native.isCollapsed &&
        (!!bodyRef.current?.contains(document.activeElement) ||
          !!bodyRef.current?.contains(native?.anchorNode ?? null));
      if (visible) {
        const previous = selectionRef.current;
        if (
          previous?.from !== selection.from ||
          previous?.to !== selection.to
        ) {
          refresh((value) => value + 1);
        }
        selectionRef.current = selection;
        if (
          native &&
          !native.isCollapsed &&
          native.rangeCount &&
          bodyRef.current?.contains(native.anchorNode)
        )
          selectedRange.current = native.getRangeAt(0).cloneRange();
      } else setPanel(null);
      setSelectionVisible(visible);
    };
    const update = () => {
      cancelAnimationFrame(pending);
      // Keyboard and pointer defaults can update the native range before
      // selectionchange or the editor observer. Do not leave stale controls
      // visible while waiting for a browser event or the next paint.
      readSelection();
      pending = requestAnimationFrame(readSelection);
    };
    document.addEventListener('selectionchange', update);
    document.addEventListener('keyup', update);
    document.addEventListener('mouseup', update);
    update();
    return () => {
      cancelAnimationFrame(pending);
      document.removeEventListener('selectionchange', update);
      document.removeEventListener('keyup', update);
      document.removeEventListener('mouseup', update);
    };
  }, [controller, readonly]);
  const apply = (run: () => void) => {
    restoreSelection();
    run();
    refresh((value) => value + 1);
  };
  return (
    <div
      data-frame-text-editor=""
      {...linkEvents}
      ref={bodyRef}
      className="board-text-layout"
      style={{
        position: 'relative',
        textAlign: effectiveText.align ?? 'center',
        ...style,
      }}
      onCompositionStart={() => {
        composing.current = true;
        setSelectionVisible(false);
        setPanel(null);
      }}
      onCompositionEnd={() => {
        composing.current = false;
        document.dispatchEvent(new Event('selectionchange'));
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onKeyDownCapture={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (
          linkEditor &&
          !readonly &&
          linkEditable &&
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === 'k'
        ) {
          event.preventDefault();
          event.stopPropagation();
          openLinkEditor();
          return;
        }
        if (event.altKey && event.key === 'F10' && selectionVisible) {
          event.preventDefault();
          toolbarRef.current
            ?.querySelector<HTMLButtonElement>('button')
            ?.focus();
          return;
        }
        if (event.key === 'Escape' && panel) {
          event.preventDefault();
          event.stopPropagation();
          if (panel === 'more' && formatMenu) {
            toolbarRef.current
              ?.querySelector<HTMLElement>(
                '.cascading-menu-trigger[aria-expanded=true]',
              )
              ?.focus({ preventScroll: true });
            setFormatMenu(null);
            return;
          }
          setPanel(null);
          restoreSelection();
          controller?.focus('preserve');
          return;
        }
        if (
          (event.target as Element).closest('[data-frame-text-toolbar]') &&
          event.key !== 'Escape'
        )
          return;
        if (
          event.key === 'Tab' &&
          onTab &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          onTab();
          return;
        }
        if (
          event.key === 'Escape' ||
          (event.key === 'Enter' &&
            (mode === 'inline'
              ? !event.shiftKey
              : event.ctrlKey || event.metaKey))
        ) {
          event.preventDefault();
          event.stopPropagation();
          onExitKey?.();
          onClose();
          return;
        }
        if (
          (event.metaKey || event.ctrlKey) &&
          (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')
        ) {
          event.preventDefault();
          event.stopPropagation();
          onExitKey?.();
          onClose();
          onHistory(
            event.shiftKey || event.key.toLowerCase() === 'y' ? 'redo' : 'undo',
          );
        }
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onMouseUp={() => refresh((value) => value + 1)}
      onKeyUp={() => refresh((value) => value + 1)}
      onBlur={(event) => {
        if (restoringRef.current || editingLink.current) return;
        const next = event.relatedTarget as Node | null;
        const scope = event.currentTarget.closest('[data-action-scope]');
        const panel =
          next instanceof Element ? next.closest('[data-action-panel]') : null;
        const scopeId = scope?.getAttribute('data-action-scope');
        if (
          scope &&
          panel &&
          (panel.closest('[data-action-scope]') === scope ||
            (!!scopeId &&
              panel.getAttribute('data-action-panel-scope') === scopeId))
        )
          return;
        if (
          !event.currentTarget.contains(next) &&
          !toolbarRef.current?.contains(next)
        )
          onClose();
      }}
    >
      {!readonly &&
        selectionVisible &&
        createPortal(
          <div
            ref={toolbarRef}
            data-frame-text-toolbar
            role="toolbar"
            aria-label="Text formatting"
            onKeyDown={(event) => {
              if (
                !(event.target instanceof HTMLButtonElement) ||
                !!event.target.closest('.frame-text-toolbar__panel') ||
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const buttons = [
                ...(toolbarRef.current?.querySelectorAll<HTMLButtonElement>(
                  '.frame-text-toolbar__row:first-child > button:not(:disabled)',
                ) ?? []),
              ];
              const at = buttons.indexOf(event.target);
              buttons[
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? buttons.length - 1
                    : (at +
                        (event.key === 'ArrowRight' ? 1 : -1) +
                        buttons.length) %
                      buttons.length
              ]?.focus();
            }}
            onMouseDownCapture={(event) => {
              const selection = controller?.getSelection();
              if (selection) selectionRef.current = selection;
              if ((event.target as Element).closest('button'))
                event.preventDefault();
            }}
            className="frame-text-toolbar"
            style={{
              ...frameThemeStyle(theme),
              position: 'fixed',
              visibility: 'hidden',
              top: 0,
              left: 0,
            }}
          >
            <div className="frame-text-toolbar__row">
              {(['bold', 'italic', 'underline'] as const).map((mark) => (
                <button
                  key={mark}
                  type="button"
                  aria-label={
                    zh
                      ? { bold: '加粗', italic: '斜体', underline: '下划线' }[
                          mark
                        ]
                      : mark[0].toUpperCase() + mark.slice(1)
                  }
                  aria-pressed={!!controller?.getActiveMarks()[mark]}
                  disabled={!controller}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    const selection = selectionRef.current;
                    if (selection && !selection.collapsed)
                      controller?.selectRange(selection.from, selection.to);
                    controller?.toggleMark(mark);
                    refresh((value) => value + 1);
                  }}
                  onClick={(event) => {
                    if (event.detail !== 0) return;
                    const selection = selectionRef.current;
                    if (selection && !selection.collapsed)
                      controller?.selectRange(selection.from, selection.to);
                    controller?.toggleMark(mark);
                    refresh((value) => value + 1);
                  }}
                  style={{ minWidth: 24, padding: 2 }}
                >
                  {(() => {
                    const Icon = {
                      bold: Bold,
                      italic: Italic,
                      underline: Underline,
                    }[mark];
                    return <Icon size={16} />;
                  })()}
                </button>
              ))}
              {linkEditable && (
                <button
                  type="button"
                  aria-label={zh ? '链接' : 'Link'}
                  aria-haspopup={linkEditor ? 'dialog' : undefined}
                  aria-expanded={linkEditor ? undefined : panel === 'link'}
                  onClick={openLinkEditor}
                >
                  <LinkIcon strokeWidth={1.75} size={16} />
                </button>
              )}
              <button
                type="button"
                aria-label={zh ? '更多文字格式' : 'More text formatting'}
                aria-expanded={panel === 'more'}
                onClick={() => {
                  setFormatMenu(null);
                  setPanel(panel === 'more' ? null : 'more');
                }}
              >
                <MoreHorizontal strokeWidth={1.75} size={16} />
              </button>
            </div>
            {panel === 'more' && (
              <div
                className="frame-text-toolbar__panel"
                role="group"
                aria-label={zh ? '更多文字格式' : 'More text formatting'}
              >
                <div className="frame-text-toolbar__row">
                  <button
                    type="button"
                    aria-label={zh ? '删除线' : 'Strikethrough'}
                    aria-pressed={!!controller?.getActiveMarks().strike}
                    onClick={() =>
                      apply(() => controller?.toggleMark('strike'))
                    }
                  >
                    <Strikethrough strokeWidth={1.75} size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={zh ? '行内代码' : 'Inline code'}
                    aria-pressed={!!controller?.getActiveMarks().code}
                    onClick={() => apply(() => controller?.toggleMark('code'))}
                  >
                    <Code strokeWidth={1.75} size={16} />
                  </button>
                </div>
                <CascadingMenuItem
                  label={zh ? '字号' : 'Font size'}
                  open={formatMenu === 'size'}
                  disabled={!controller}
                  onOpenChange={(open) => setFormatMenu(open ? 'size' : null)}
                >
                  {[12, 13, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((size) => (
                    <button
                      key={size}
                      type="button"
                      role="menuitemradio"
                      aria-checked={
                        Number(
                          String(
                            controller?.getActiveMarks().fontSize ??
                              style?.fontSize ??
                              16,
                          ).replace('px', ''),
                        ) === size
                      }
                      onClick={() => {
                        restoreSelection();
                        controller?.applyMark('fontSize', size);
                        setFormatMenu(null);
                      }}
                    >
                      {size}
                    </button>
                  ))}
                </CascadingMenuItem>
                <label>
                  {zh ? '文字颜色' : 'Text color'}
                  <FrameColorInput
                    aria-label="Text color"
                    disabled={!controller}
                    value={
                      controller?.getActiveMarks().color ??
                      (typeof style?.color === 'string'
                        ? style.color
                        : '#0f172a')
                    }
                    style={{ width: 28, height: 24, padding: 0 }}
                    onValue={(value) => {
                      restoreSelection();
                      controller?.applyMark('color', value);
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Reset text color to theme"
                    disabled={!controller}
                    onClick={() => {
                      restoreSelection();
                      controller?.applyMark('color');
                      refresh((value) => value + 1);
                    }}
                  >
                    {zh ? '跟随主题' : 'Theme color'}
                  </button>
                </label>
                <CascadingMenuItem
                  label={zh ? '对齐' : 'Text alignment'}
                  open={formatMenu === 'alignment'}
                  disabled={!controller}
                  onOpenChange={(open) =>
                    setFormatMenu(open ? 'alignment' : null)
                  }
                >
                  {[
                    [Alignment.left, zh ? '左' : 'Left'],
                    [Alignment.center, zh ? '中' : 'Center'],
                    [Alignment.right, zh ? '右' : 'Right'],
                  ].map(([alignment, label]) => (
                    <button
                      key={alignment}
                      type="button"
                      role="menuitemradio"
                      aria-checked={
                        (controller?.getActiveAlign?.() ??
                          effectiveText.align ??
                          'center') === alignment
                      }
                      onClick={() => {
                        restoreSelection();
                        controller?.setAlign(alignment as Alignment);
                        setFormatMenu(null);
                        refresh((value) => value + 1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </CascadingMenuItem>
              </div>
            )}
            {panel === 'link' && (
              <div
                className="frame-text-toolbar__panel"
                role="group"
                aria-label={zh ? '链接设置' : 'Link settings'}
              >
                <input
                  aria-label="Link URL"
                  type="url"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  placeholder="https://…"
                  style={{ width: 100 }}
                />
                <button
                  type="button"
                  aria-label="Apply link"
                  disabled={!controller}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    restoreSelection();
                    controller?.setLink(link ? { href: link } : null);
                    setPanel(null);
                  }}
                >
                  {zh ? '应用链接' : 'Apply link'}
                </button>
                <button
                  type="button"
                  aria-label="Remove link"
                  onClick={() => {
                    apply(() => controller?.setLink(null));
                    setPanel(null);
                  }}
                >
                  {zh ? '移除链接' : 'Remove link'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPanel(null);
                    restoreSelection();
                    controller?.focus('preserve');
                  }}
                >
                  {zh ? '取消' : 'Cancel'}
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
      <div className="board-text-body">
        {mode === 'block' ? (
          <ParagraphText
            key={epoch}
            text={effectiveText}
            // In-place editing explicitly requests focus.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            readonly={readonly}
            onChange={commit}
            afterInit={setController}
          />
        ) : (
          <LineText
            key={epoch}
            text={effectiveText}
            // In-place editing explicitly requests focus.
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            readonly={readonly}
            onChange={commit}
            afterInit={setController}
          />
        )}
      </div>
    </div>
  );
}
