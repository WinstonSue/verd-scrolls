import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
} from '@floating-ui/react';
import { FrameTooltip, frameDisabledReason } from './frame-tooltip';
import { usePortalRoot } from '../../shared/components/portal-root';
import { useI18n } from '../../i18n';
import { FrameIconButton } from './frame-icon-button';

export interface FrameToolMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  reason?: string;
}

export function FrameToolMenu({
  label,
  icon,
  items,
  value,
  disabled,
  onChange,
}: {
  label: string;
  icon: LucideIcon;
  items: readonly FrameToolMenuItem[];
  value: string;
  disabled?: boolean;
  onChange(tool: string): void;
}) {
  const { language } = useI18n();
  const portalRoot = usePortalRoot();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const listRef = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = items.findIndex((item) => item.id === value);
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: 'right-start',
    strategy: 'fixed',
    middleware: [
      offset(8),
      flip(),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, availableWidth, elements }) {
          elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
          elements.floating.style.maxWidth = `${Math.max(0, availableWidth)}px`;
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const click = useClick(context, { enabled: !disabled });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'menu' });
  const navigation = useListNavigation(context, {
    listRef,
    activeIndex,
    selectedIndex: selectedIndex < 0 ? null : selectedIndex,
    onNavigate: setActiveIndex,
    focusItemOnOpen: true,
    loop: true,
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions(
    [click, dismiss, role, navigation],
  );
  useEffect(() => {
    setOpen(false);
  }, [value, disabled]);
  return (
    <>
      <FrameIconButton
        label={label}
        icon={icon}
        pressed={selectedIndex >= 0}
        disabled={disabled}
        onClick={() => {}}
        buttonRef={refs.setReference}
        buttonProps={getReferenceProps()}
        hasPopup
        tooltipDisabled={open}
        tooltipPlacement="right"
      />
      {open && (
        <FloatingPortal root={portalRoot}>
          <FloatingFocusManager
            context={context}
            modal={false}
            initialFocus={-1}
          >
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className="frame-tool-menu"
              {...getFloatingProps({ 'aria-label': label })}
            >
              {items.map(
                (
                  {
                    id,
                    label,
                    icon: Icon,
                    shortcut,
                    checked,
                    disabled: itemDisabled,
                    reason,
                  },
                  index,
                ) => (
                  <FrameTooltip
                    key={id}
                    disabled={itemDisabled}
                    content={
                      itemDisabled
                        ? frameDisabledReason(reason, language)
                        : undefined
                    }
                  >
                    <button
                      ref={(node) => {
                        listRef.current[index] = node;
                      }}
                      type="button"
                      role="menuitemradio"
                      disabled={itemDisabled}
                      aria-label={label}
                      aria-keyshortcuts={shortcut}
                      aria-checked={checked ?? id === value}
                      tabIndex={activeIndex === index ? 0 : -1}
                      {...getItemProps({
                        onClick: () => {
                          onChange(id);
                          setOpen(false);
                        },
                      })}
                    >
                      <Icon size={16} aria-hidden />
                      <span>{label}</span>
                      {shortcut && <kbd aria-hidden>{shortcut}</kbd>}
                    </button>
                  </FrameTooltip>
                ),
              )}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
