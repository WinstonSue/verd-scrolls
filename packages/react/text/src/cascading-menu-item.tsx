import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
} from '@floating-ui/dom';
import { ChevronRight } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import './cascading-menu-item.scss';

const menuItems = (element: HTMLElement | null) =>
  Array.from(
    element?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
  );

export function CascadingMenuItem({
  label,
  icon,
  open,
  onOpenChange,
  children,
  disabled,
  role = 'menu',
}: {
  label: string;
  icon?: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
  disabled?: boolean;
  role?: 'menu' | 'dialog';
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusChild = useRef(false);
  const pendingClose = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cancelPendingClose = useCallback(() => {
    clearTimeout(pendingClose.current);
    pendingClose.current = undefined;
  }, []);

  useLayoutEffect(() => {
    const reference = trigger.current;
    const floating = menu.current;
    if (!open || !reference || !floating) return;
    let disposed = false;
    const cleanup = autoUpdate(reference, floating, () => {
      void computePosition(reference, floating, {
        placement: 'right-start',
        strategy: 'fixed',
        middleware: [
          offset(6),
          flip({ padding: 8, fallbackAxisSideDirection: 'end' }),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply({ availableHeight, availableWidth }) {
              floating.style.maxHeight = Math.max(0, availableHeight) + 'px';
              floating.style.maxWidth = Math.max(0, availableWidth) + 'px';
            },
          }),
        ],
      }).then(({ x, y }) => {
        if (disposed) return;
        floating.style.left = x + 'px';
        floating.style.top = y + 'px';
        floating.dataset['positioned'] = '';
        if (focusChild.current) {
          focusChild.current = false;
          (menuItems(floating)[0] ?? floating).focus({ preventScroll: true });
        }
      });
    });
    return () => {
      disposed = true;
      focusChild.current = false;
      cancelPendingClose();
      cleanup();
    };
  }, [open, cancelPendingClose]);

  const inBranch = (target: EventTarget | null) =>
    target instanceof Node &&
    (trigger.current?.contains(target) || menu.current?.contains(target));

  const closeBranch = () => {
    cancelPendingClose();
    focusChild.current = false;
    onOpenChange(false);
  };

  const leave = (event: PointerEvent) => {
    if (!open || event.pointerType !== 'mouse' || inBranch(event.relatedTarget))
      return;
    // Allow travel across the offset between the trigger and floating menu.
    cancelPendingClose();
    pendingClose.current = setTimeout(() => {
      const floating = menu.current;
      if (floating?.contains(floating.ownerDocument.activeElement))
        trigger.current?.focus({ preventScroll: true });
      closeBranch();
    }, 150);
  };

  const activate = (keyboard: boolean) => {
    cancelPendingClose();
    if (open && keyboard && menu.current?.hasAttribute('data-positioned')) {
      (menuItems(menu.current)[0] ?? menu.current).focus({
        preventScroll: true,
      });
      return;
    }
    if (keyboard) focusChild.current = true;
    onOpenChange(true);
  };
  const close = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    closeBranch();
    trigger.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="cascading-menu-trigger"
        aria-haspopup={role}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') activate(false);
        }}
        onPointerLeave={leave}
        onBlur={(event) => {
          if (open && !inBranch(event.relatedTarget)) closeBranch();
        }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => activate(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            event.stopPropagation();
            activate(true);
          } else if (
            open &&
            (event.key === 'Escape' || event.key === 'ArrowLeft')
          ) {
            close(event);
          }
        }}
      >
        {icon}
        <span>{label}</span>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          role={role}
          tabIndex={-1}
          aria-label={label}
          className="cascading-menu"
          onPointerEnter={cancelPendingClose}
          onPointerLeave={leave}
          onBlur={(event) => {
            if (!inBranch(event.relatedTarget)) closeBranch();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Escape' || event.key === 'ArrowLeft') {
              close(event);
              return;
            }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key))
              return;
            event.preventDefault();
            event.stopPropagation();
            const items = menuItems(menu.current);
            const current = items.indexOf(event.target as HTMLButtonElement);
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : (current +
                      (event.key === 'ArrowDown' ? 1 : items.length - 1)) %
                    items.length;
            items[next]?.focus();
          }}
        >
          {children}
        </div>
      )}
    </>
  );
}
