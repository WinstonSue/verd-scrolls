import { CascadingMenuItem } from '@w-sue/board-react-text';
import { ChevronDown, Plus } from 'lucide-react';
import { usePortalRoot } from '../shared/components/portal-root';
import { flushSync } from 'react-dom';
import {
  useState,
  useRef,
  useCallback,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  autoUpdate,
  flip,
  shift,
  offset,
  useFloating,
  useClick,
  useDismiss,
  useRole,
  useInteractions,
  FloatingPortal,
  FloatingFocusManager,
} from '@floating-ui/react';

function moveMenuFocus(event: KeyboardEvent<HTMLElement>) {
  if (
    (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') ||
    (event.target as Element).tagName === 'SELECT'
  )
    return;
  const controls = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      ':scope > button:not(:disabled)',
    ),
  ];
  if (!controls.length) return;
  event.preventDefault();
  event.stopPropagation();
  const index = controls.indexOf(document.activeElement as HTMLElement);
  const next =
    index === -1
      ? event.key === 'ArrowDown'
        ? 0
        : controls.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) %
        controls.length;
  controls[next]?.focus();
}

export function DocumentToolbarMenu({
  label,
  children,
  onOpen,
  buttonRef,
  secondary,
}: {
  label: string;
  children(close: () => void): ReactNode;
  onOpen?(): void;
  buttonRef?(node: HTMLButtonElement | null): void;
  secondary?: {
    label: string;
    render(close: () => void): ReactNode;
  };
}) {
  const portalRoot = usePortalRoot();
  const [open, setOpen] = useState(false);
  const [secondaryOpen, setSecondaryOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange(value) {
      if (value) onOpen?.();
      setSecondaryOpen(false);
      setOpen(value);
    },
    placement: 'bottom-end',
    strategy: 'fixed',
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip(), shift({ padding: 8 })],
  });
  const latestButtonRef = useRef(buttonRef);
  latestButtonRef.current = buttonRef;
  const setFloatingReference = refs.setReference;
  const setReference = useCallback(
    (node: HTMLButtonElement | null) => {
      setFloatingReference(node);
      latestButtonRef.current?.(node);
    },
    [setFloatingReference],
  );
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context, { escapeKey: !secondaryOpen }),
    useRole(context, { role: 'dialog' }),
  ]);
  const close = () =>
    flushSync(() => {
      setOpen(false);
      setSecondaryOpen(false);
    });
  const closeSecondary = () => {
    flushSync(() => setSecondaryOpen(false));
    refs.floating.current
      ?.querySelector<HTMLElement>('.cascading-menu-trigger')
      ?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        type="button"
        className="doc-toolbar__menu-trigger"
        aria-label={label}
        ref={setReference}
        {...getReferenceProps({
          onMouseDown: (event: MouseEvent) => event.preventDefault(),
        })}
      >
        {label}
        <ChevronDown strokeWidth={1.75} size={14} aria-hidden />
      </button>
      {open && (
        <FloatingPortal root={portalRoot}>
          <FloatingFocusManager
            context={context}
            modal={false}
            returnFocus={false}
          >
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className="doc-toolbar-menu"
              {...getFloatingProps({
                'aria-label': label,
                onKeyDown(event) {
                  if (
                    event.key === 'Escape' ||
                    (event.key === 'ArrowLeft' && secondaryOpen)
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (secondaryOpen) closeSecondary();
                    else {
                      close();
                      (
                        refs.domReference.current as HTMLElement | null
                      )?.focus();
                    }
                    return;
                  }
                  moveMenuFocus(event);
                },
              })}
            >
              {secondary && (
                <CascadingMenuItem
                  label={secondary.label}
                  role="dialog"
                  icon={<Plus strokeWidth={1.75} size={16} aria-hidden />}
                  open={secondaryOpen}
                  onOpenChange={setSecondaryOpen}
                >
                  {secondary.render(close)}
                </CascadingMenuItem>
              )}
              {children(close)}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
