import {
  useCallback,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import {
  useWorkspaceDesignVariables,
  WorkspaceButton,
} from '../workspace-design';
import { X } from 'lucide-react';
import { PortalRootContext } from './portal-root';
import { useWorkspaceNativeDialog } from './workspace-dialog-focus';
export function VmDialog({
  title,
  children,
  footer,
  onClose,
  closeLabel = 'Close',
  busy = false,
  restoreFocus = true,
  activation,
  className = '',
  ...props
}: Omit<ComponentProps<'dialog'>, 'title' | 'onClose'> & {
  title?: ReactNode;
  footer?: ReactNode;
  onClose(): void;
  closeLabel?: string;
  busy?: boolean;
  restoreFocus?: boolean;
  activation?: 'pointer' | 'keyboard';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const designVariables = useWorkspaceDesignVariables();
  const [portalRoot, setPortalRoot] = useState<HTMLDialogElement | null>(null);
  const id = useId();
  const setDialogRef = useCallback((node: HTMLDialogElement | null) => {
    ref.current = node;
    setPortalRoot(node);
  }, []);
  useWorkspaceNativeDialog(ref, {
    restoreFocus,
    activation,
    initialFocus:
      'input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
  });
  return (
    <dialog
      {...props}
      ref={setDialogRef}
      style={{ ...designVariables, ...props.style }}
      className={`vm-dialog ${className}`}
      aria-labelledby={title ? id : props['aria-labelledby']}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <PortalRootContext.Provider value={portalRoot}>
        {title && (
          <header className="vm-dialog__header">
            <h2 id={id} className="vm-dialog__title">
              {title}
            </h2>
            <WorkspaceButton
              intent="ghost"
              size="small"
              icon={<X size={16} strokeWidth={1.75} aria-hidden />}
              aria-label={closeLabel}
              disabled={busy}
              onClick={onClose}
            />
          </header>
        )}
        <div className="vm-dialog__body">{children}</div>
        {footer && <footer className="vm-dialog__footer">{footer}</footer>}
      </PortalRootContext.Provider>
    </dialog>
  );
}
