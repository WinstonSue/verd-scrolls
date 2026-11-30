import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Settings, X } from 'lucide-react';
import { VmDialog } from './vm-dialog';
import { IconButton } from './icon-button';
import {
  InlineFileTitle,
  type InlineFileTitleController,
} from './inline-file-title';
import { FileTreeMenu } from '../../workspace/file-tree-menu';
import { FrameTooltip } from '../../canvas/toolbar/frame-tooltip';
vi.mock('@floating-ui/react', async (original) => ({
  ...(await original<typeof import('@floating-ui/react')>()),
  autoUpdate: () => () => {},
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
};
let root: Root;
let container: HTMLDivElement;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container?.remove();
});
async function render(children: React.ReactNode) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(children));
}
it('opens a native modal, handles Escape and returns focus on unmount', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const close = vi.fn();
  await render(
    <VmDialog title="Settings" onClose={close}>
      <input aria-label="Name" />
    </VmDialog>,
  );
  const dialog = container.querySelector('dialog')!;
  expect(dialog.open).toBe(true);
  await act(async () =>
    dialog.dispatchEvent(new Event('cancel', { cancelable: true })),
  );
  expect(close).toHaveBeenCalledOnce();
  await act(async () => root.render(null));
  expect(document.activeElement).toBe(opener);
  opener.remove();
});
it('leaves focus in a newer modal when the older modal closes', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const first = (
    <VmDialog key="first" title="First" activation="pointer" onClose={() => {}}>
      <input aria-label="First field" />
    </VmDialog>
  );
  const second = (
    <VmDialog key="second" title="Second" onClose={() => {}}>
      <input aria-label="Second field" />
    </VmDialog>
  );
  await render(first);
  await act(async () => root.render([first, second]));
  const secondField = container.querySelector('[aria-label="Second field"]');
  expect(document.activeElement).toBe(secondField);
  await act(async () => root.render([second]));
  expect(document.activeElement).toBe(secondField);
  expect(opener.hasAttribute('data-dialog-pointer-focus')).toBe(false);
  opener.remove();
});
it('keeps nested menus and focus tooltips inside the native modal', async () => {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  await render(
    <VmDialog title="Modal" onClose={() => {}}>
      <FileTreeMenu
        label="Actions"
        anchor={anchor}
        items={[
          { id: 'settings', label: 'Settings', icon: Settings, onSelect() {} },
        ]}
        onClose={() => {}}
      />
      <FrameTooltip content="Help" delay={0}>
        <button>Help</button>
      </FrameTooltip>
    </VmDialog>,
  );
  expect(container.querySelector('dialog [role="menu"]')).toBeTruthy();
  await act(async () =>
    [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === 'Help')!
      .focus(),
  );
  expect(container.querySelector('dialog [role="tooltip"]')?.textContent).toBe(
    'Help',
  );
  anchor.remove();
});
it('renders an accessible icon button and preserves disabled semantics', async () => {
  const click = vi.fn();
  await render(
    <IconButton icon={X} aria-label="Remove" disabled onClick={click} />,
  );
  const button = container.querySelector('button')!;
  expect(button.getAttribute('aria-label')).toBe('Remove');
  expect(button.querySelector('svg')).toBeTruthy();
  button.click();
  expect(click).not.toHaveBeenCalled();
});

function setName(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

it('waits for the same title commit after blur and strips the existing suffix', async () => {
  const controls = createRef<InlineFileTitleController>();
  let finish!: () => void;
  const rename = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await render(
    <InlineFileTitle
      ref={controls}
      title="Draft"
      extension=".md"
      locale="en"
      onRename={rename}
    />,
  );
  await act(async () => container.querySelector('button')!.click());
  const input = container.querySelector('input')!;
  expect(document.activeElement).toBe(input);
  await act(async () => {
    setName(input, 'New draft.md');
    input.blur();
  });
  const first = controls.current!.flush();
  expect(controls.current!.flush()).toBe(first);
  expect(rename).toHaveBeenCalledTimes(1);
  expect(rename).toHaveBeenCalledWith('New draft');
  await act(async () => {
    finish();
    await first;
  });
});

it('waits for composition to finish and keeps the current title on invalid input', async () => {
  const rename = vi.fn(async () => {});
  await render(
    <InlineFileTitle
      title="Draft"
      extension=".verd"
      locale="en"
      onRename={rename}
    />,
  );
  await act(async () => container.querySelector('button')!.click());
  let input = container.querySelector('input')!;
  await act(async () => {
    input.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
    setName(input, 'z');
    input.blur();
  });
  expect(rename).not.toHaveBeenCalled();
  await act(async () => {
    setName(input, '草稿');
    input.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true, data: '草稿' }),
    );
  });
  expect(rename).toHaveBeenCalledTimes(1);
  expect(rename).toHaveBeenCalledWith('草稿');
  await act(async () => container.querySelector('button')!.click());
  input = container.querySelector('input')!;
  await act(async () => {
    setName(input, '/draft');
    input.blur();
  });
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    'Enter a valid file name',
  );
  expect(container.querySelector('button')?.textContent).toBe('Draft');
  expect(rename).toHaveBeenCalledTimes(1);
});
