import { createBlockText } from '@w-sue/board-common';
import type { CommentThread } from '@w-sue/board-common';
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { captureTextCommentAnchor } from '../../comment-anchors';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentChangeReceipt,
  DocumentEditorController,
} from '../../types/document';
import { DocumentEditor } from './document-editor';
import * as editorConfig from '../../constants/editor-config';

const bubbleFixture = vi.hoisted(() => ({
  override: undefined as
    typeof import('@tiptap/extension-bubble-menu').BubbleMenuPlugin | undefined,
}));
vi.mock('@tiptap/extension-bubble-menu', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@tiptap/extension-bubble-menu')>();
  return {
    ...actual,
    BubbleMenuPlugin: (...args: Parameters<typeof actual.BubbleMenuPlugin>) =>
      (bubbleFixture.override ?? actual.BubbleMenuPlugin)(...args),
  };
});
afterEach(() => {
  bubbleFixture.override = undefined;
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
HTMLElement.prototype.scrollIntoView ??= () => {};

describe('document action host acknowledgements', () => {
  it('shows the selection toolbar when an embedded host stops pointerup propagation', async ({
    onTestFailed,
  }) => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const stop = vi.fn((event: { stopPropagation(): void }) =>
      event.stopPropagation(),
    );
    let stage = 'mount';
    onTestFailed(() =>
      console.error(`Embedded toolbar regression failed during: ${stage}`),
    );
    // This regression exercises pointer isolation and portal mounting. The
    // real BubbleMenu positioning loop cannot settle against jsdom's zero
    // layout rectangles; its positioning lifecycle has a separate test suite.
    // Keep the real editor/plugin registration and replace only this one
    // test's floating show/update/destroy implementation synchronously.
    bubbleFixture.override = (options) =>
      new Plugin({
        key:
          typeof options.pluginKey === 'string'
            ? new PluginKey(options.pluginKey)
            : options.pluginKey,
        view(view) {
          let shown = false;
          const update = () => {
            const { selection } = view.state;
            const eligible =
              options.shouldShow?.({
                editor: options.editor,
                element: options.element,
                view,
                state: view.state,
                from: selection.from,
                to: selection.to,
              }) ?? true;
            if (!eligible) {
              if (shown) options.options?.onHide?.();
              shown = false;
              options.element.remove();
              return;
            }
            if (!shown) {
              const parent =
                typeof options.appendTo === 'function'
                  ? options.appendTo()
                  : options.appendTo;
              (parent ?? view.dom.parentElement ?? document.body).append(
                options.element,
              );
              Object.assign(options.element.style, {
                position: 'fixed',
                visibility: 'visible',
                left: '10px',
                top: '10px',
              });
              shown = true;
              options.options?.onShow?.();
            }
            options.options?.onUpdate?.();
          };
          update();
          return {
            update,
            destroy() {
              options.options?.onDestroy?.();
              options.element.remove();
            },
          };
        },
      });
    try {
      await act(async () =>
        root.render(
          <div onPointerUp={stop}>
            <DocumentEditor
              value={createBlockText('Review this paragraph')}
              onChange={() => {}}
              onCommentSelection={() => {}}
            />
          </div>,
        ),
      );
      const editor = (
        container.querySelector('.tiptap') as HTMLElement & { editor: Editor }
      ).editor;
      stage = 'focus and RAF';
      await act(async () => {
        editor.commands.focus('start');
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      });
      expect(document.activeElement).toBe(editor.view.dom);
      expect(editor.view.hasFocus()).toBe(true);
      stage = 'pointerdown and PM text selection';
      await act(async () => {
        editor.view.dom.dispatchEvent(
          new MouseEvent('pointerdown', { button: 0, bubbles: true }),
        );
        editor.commands.setTextSelection({ from: 1, to: 7 });
      });
      const hasToolbar = () =>
        !!container.querySelector('.document-selection-tools');
      expect(hasToolbar()).toBe(false);
      stage = 'pointerup and portal mounting';
      await act(async () =>
        editor.view.dom.dispatchEvent(
          new MouseEvent('pointerup', { button: 0, bubbles: true }),
        ),
      );
      expect(stop).toHaveBeenCalledOnce();
      expect(hasToolbar()).toBe(true);
      expect(container.querySelector('[aria-label="添加评论"]')).not.toBeNull();
      expect(
        editor.state.doc.textBetween(
          editor.state.selection.from,
          editor.state.selection.to,
        ),
      ).toBe('Review');
    } finally {
      stage = 'unmount and floating cleanup';
      try {
        await act(async () => root.unmount());
      } finally {
        bubbleFixture.override = undefined;
        container.remove();
      }
    }
  });

  it('restores saved comment anchors without remapping them or emitting a second change', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const value = createBlockText('alpha');
    value.content.content![0].attrs = { blockId: 'paragraph' };
    const anchor = captureTextCommentAnchor(value.content, { from: 2, to: 5 })!;
    const comments: CommentThread[] = [
      {
        id: 'review',
        anchor,
        status: 'open',
        messages: [
          {
            id: 'message',
            role: 'user',
            body: 'Revise',
            createdAt: '2026-12-03T00:00:00Z',
          },
        ],
      },
    ];
    const onChange = vi.fn();
    const render = (
      document = value,
      threads: readonly CommentThread[] = comments,
      revision = 0,
    ) =>
      root.render(
        <DocumentEditor
          value={document}
          comments={threads}
          onChange={onChange}
          restore={{ revision }}
        />,
      );
    try {
      await act(async () => render());
      const editor = (
        container.querySelector('.tiptap') as HTMLElement & { editor: Editor }
      ).editor;
      await act(async () =>
        editor.view.dispatch(editor.state.tr.insertText('X', 1)),
      );
      expect(onChange).toHaveBeenCalledTimes(1);
      const change = onChange.mock.calls[0][0];
      expect(change.comments[0].anchor).toMatchObject({
        from: { offset: 2 },
        to: { offset: 5 },
      });
      await act(async () => render(change.value, change.comments, 1));
      await act(async () => render(value, comments, 2));
      await act(async () => render(change.value, change.comments, 3));
      await act(async () => render(change.value, change.comments, 3));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(
        container.querySelector('.document-comment-range')?.textContent,
      ).toBe('lph');
      await act(async () =>
        editor.view.dispatch(editor.state.tr.insertText('Y', 1)),
      );
      expect(onChange).toHaveBeenCalledTimes(2);
      expect(onChange.mock.calls[1][0].comments[0].anchor).toMatchObject({
        state: 'attached',
        quote: 'lph',
        from: { offset: 3 },
        to: { offset: 6 },
      });
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('reuses editor setup across parent renders and still adopts external content', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const value = createBlockText('hello');
    const onChange = vi.fn();
    const ready = vi.fn();
    const extensions = vi.spyOn(editorConfig, 'createDocumentExtensions');
    const stringify = vi.spyOn(JSON, 'stringify');
    const render = (document = value, readonly = false) =>
      root.render(
        <DocumentEditor
          {...{ autoFocus: false }}
          value={document}
          readonly={readonly}
          onChange={onChange}
          onReady={ready}
        />,
      );
    try {
      await act(async () => render());
      const editor = container.querySelector('.tiptap');
      const controller = ready.mock.calls.at(-1)?.[0];
      expect(editor).not.toBeNull();
      const initialExtensionCalls = extensions.mock.calls.length;
      const initialSerializations = stringify.mock.calls.filter(
        ([input]) => input === value.content,
      ).length;

      await act(async () => render());
      await act(async () => render(value, true));
      expect(extensions).toHaveBeenCalledTimes(initialExtensionCalls);
      expect(
        stringify.mock.calls.filter(([input]) => input === value.content),
      ).toHaveLength(initialSerializations);
      expect(container.querySelector('.tiptap')).toBe(editor);
      expect(ready.mock.calls.at(-1)?.[0]).toBe(controller);
      expect(editor?.getAttribute('contenteditable')).toBe('false');

      const incoming = createBlockText('updated externally');
      await act(async () => render({ ...incoming, id: value.id }, true));
      expect(editor?.textContent).toBe('updated externally');
      expect(container.querySelector('.tiptap')).toBe(editor);
      expect(onChange).not.toHaveBeenCalled();
      expect(extensions).toHaveBeenCalledTimes(initialExtensionCalls);
    } finally {
      await act(async () => root.unmount());
      stringify.mockRestore();
      extensions.mockRestore();
    }
  });

  it('waits for the host receipt and exposes a rejection to the action and flush barrier', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    let controller: DocumentEditorController | null = null;
    let acknowledge!: (value: DocumentChangeReceipt) => void;
    let notifyChange!: () => void;
    const changed = new Promise<void>((resolve) => {
      notifyChange = resolve;
    });
    const onChange = vi.fn(
      () =>
        new Promise<DocumentChangeReceipt>((resolve) => {
          acknowledge = resolve;
          notifyChange();
        }),
    );
    try {
      await act(async () =>
        root.render(
          <DocumentEditor
            {...{ autoFocus: false }}
            value={createBlockText('hello')}
            onChange={onChange}
            onReady={(value) => {
              controller = value;
            }}
          />,
        ),
      );
      const active = controller! as DocumentEditorController;
      await act(async () =>
        active.restoreSelection({ from: 1, to: 6, collapsed: false }),
      );
      let completed = false;
      let work!: ReturnType<DocumentEditorController['executeAction']>;
      await act(async () => {
        work = active.executeAction('document.toggle-bold');
        void work.then(() => {
          completed = true;
        });
        await changed;
      });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(completed).toBe(false);
      expect(active.getActionState('document.toggle-bold').enabled).toBe(false);
      await act(async () => {
        acknowledge({ ok: false, diagnostics: [{ message: 'Conflict' }] });
        await work;
      });
      expect(await work).toMatchObject({
        status: 'rejected',
        code: 'host-rejected',
      });
      expect(await active.flushEditing()).toMatchObject({
        status: 'rejected',
        code: 'host-rejected',
      });
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('keeps composition and a stale captured selection out of content actions', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    let controller: DocumentEditorController | null = null;
    const onChange = vi.fn();
    try {
      await act(async () =>
        root.render(
          <DocumentEditor
            {...{ autoFocus: false }}
            value={createBlockText('hello')}
            onChange={onChange}
            onReady={(value) => {
              controller = value;
            }}
          />,
        ),
      );
      const active = controller! as DocumentEditorController;
      const editor = container.querySelector('[contenteditable]')!;
      await act(async () =>
        editor.dispatchEvent(
          new CompositionEvent('compositionstart', { bubbles: true }),
        ),
      );
      expect(await active.flushEditing()).toMatchObject({
        status: 'rejected',
        code: 'composition-active',
      });
      await act(async () =>
        editor.dispatchEvent(
          new CompositionEvent('compositionend', { bubbles: true }),
        ),
      );
      const captured = active
        .actions()
        .find((action) => action.id === 'document.insert-horizontal-rule')!
        .capture();
      await act(async () =>
        active.executeAction('document.insert-horizontal-rule'),
      );
      expect(await captured.execute()).toMatchObject({
        status: 'cancelled',
        code: 'stale-context',
      });
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
