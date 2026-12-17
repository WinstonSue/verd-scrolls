import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { CommentAnchor, CommentThread } from '@w-sue/board-common';
import { CommentsPanel } from './comments-panel';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
};

const thread = (id: string): CommentThread => ({
  id,
  anchor: { kind: 'file' },
  status: 'open',
  messages: [
    {
      id: `${id}-message`,
      role: 'user',
      body: `Comment ${id}`,
      createdAt: '2026-12-03T00:00:00Z',
    },
  ],
});

it('preserves a failed draft and its original target until explicitly attached to the current selection', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const original: CommentAnchor = { kind: 'cells', cellIds: ['original'] };
  const current: CommentAnchor = { kind: 'cells', cellIds: ['current'] };
  const onCreate = vi.fn(async (anchor: CommentAnchor) => {
    if (anchor.kind === 'cells' && anchor.cellIds[0] === 'original')
      throw new Error('TARGET_CHANGED');
    return 'new';
  });
  const render = (anchor: CommentAnchor) =>
    act(async () =>
      root.render(
        <CommentsPanel
          surface={{
            threads: [],
            captureAnchor: () => anchor,
            onCreate,
            onReply: async () => {},
            onStatus: async () => {},
            onKind: async () => {},
            onAnchor: async () => {},
          }}
          open
          onActivate={() => {}}
          onClose={() => {}}
        />,
      ),
    );
  const button = (label: string) => {
    const found = [
      ...container.querySelectorAll<HTMLButtonElement>('button'),
    ].find((item) => item.textContent === label);
    if (!found) throw new Error(`Missing comment action: ${label}`);
    return found;
  };
  try {
    await render(original);
    expect(container.textContent).not.toContain('新建评论');
    const input =
      container.querySelector<HTMLTextAreaElement>('[aria-label="新评论"]')!;
    await act(async () => input.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(input, 'Keep this unsent draft');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await render(current);
    await act(async () => button('提交').click());
    expect(onCreate).toHaveBeenLastCalledWith(
      original,
      'Keep this unsent draft',
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      '关联内容已变化',
    );
    expect(input.value).toBe('Keep this unsent draft');
    await act(async () => button('关联当前选区').click());
    expect(input.value).toBe('Keep this unsent draft');
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          ctrlKey: true,
          bubbles: true,
        }),
      );
    });
    expect(onCreate).toHaveBeenLastCalledWith(
      current,
      'Keep this unsent draft',
    );
    expect(input.value).toBe('');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('hands off only explicit selections and can explicitly hand off an archived discussion', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onAgent = vi.fn();
  const onStatus = vi.fn(async () => {});
  const original = ['a', 'b', 'c'].map(thread);
  const render = (threads: CommentThread[]) =>
    act(async () =>
      root.render(
        <CommentsPanel
          surface={{
            threads,
            onAgent,
            onStatus,
            onCreate: async () => 'new',
            onKind: async () => {},
            onAnchor: async () => {},
            onReply: async () => {},
          }}
          open
          onActivate={() => {}}
          onClose={() => {}}
        />,
      ),
    );
  const button = (label: string, within: ParentNode = container) => {
    const found = [
      ...within.querySelectorAll<HTMLButtonElement>('button'),
    ].find((element) => element.textContent === label);
    if (!found) throw new Error(`Missing comment action: ${label}`);
    return found;
  };
  try {
    await render(original);
    expect(container.textContent).not.toContain('将所选评论交给 Agent');
    for (const id of ['a', 'b'])
      await act(async () =>
        container
          .querySelector<HTMLInputElement>(
            `[data-comment-id="${id}"] input[type="checkbox"]`,
          )!
          .click(),
      );
    const a = container.querySelector('[data-comment-id="a"]')!;
    await act(async () => button('归档', a).click());
    expect(onStatus).toHaveBeenLastCalledWith('a', 'resolved');
    await render(
      original.map((item) =>
        item.id === 'a' ? { ...item, status: 'resolved' } : item,
      ),
    );
    await act(async () => button('进行中').click());
    await act(async () => button('将所选评论交给 Agent').click());
    expect(onAgent).toHaveBeenLastCalledWith(['b']);
    expect(container.textContent).not.toContain('将所选评论交给 Agent');
    await act(async () => button('已结束').click());
    await act(async () => button('交给 Agent 修改', a).click());
    expect(onAgent).toHaveBeenLastCalledWith(['a']);
    expect(onAgent).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('keeps the deletion error visible when the workspace pauses edits during the save', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let rejectSave!: (error: Error) => void;
  const save = new Promise<void>((_, reject) => {
    rejectSave = reject;
  });
  const onDelete = vi.fn(() => save);
  const surface = {
    threads: [thread('thread-to-delete')],
    onDelete,
    onCreate: async () => 'new',
    onReply: async () => {},
    onStatus: async () => {},
    onKind: async () => {},
    onAnchor: async () => {},
  };
  const render = (readonly: boolean) =>
    act(async () =>
      root.render(
        <CommentsPanel
          surface={surface}
          readonly={readonly}
          open
          onActivate={() => {}}
          onClose={() => {}}
        />,
      ),
    );
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(
      (element) => element.textContent === label,
    )!;
  try {
    await render(false);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="更多操作"]')!
        .click(),
    );
    await render(true);
    expect(button('删除评论').disabled).toBe(true);
    await act(async () => button('删除评论').click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
    await render(false);
    await act(async () => button('删除评论').click());
    const dialog = container.querySelector('dialog');
    expect(dialog?.open).toBe(true);
    await act(async () => button('确认删除').click());
    expect(onDelete).toHaveBeenCalledWith('thread-to-delete');
    await render(true);
    expect(container.querySelector('dialog')).toBe(dialog);
    expect(button('取消').disabled).toBe(true);
    await act(async () => rejectSave(new Error('Save unconfirmed')));
    expect(dialog?.textContent).toContain('Save unconfirmed');
    expect(button('确认删除').disabled).toBe(true);
    await act(async () => button('取消').click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(container.textContent).toContain('Comment thread-to-delete');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
