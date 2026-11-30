import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactNode,
} from 'react';
export const ManagementContext = createContext<{
  sidebar: ReactNode;
  main: ReactNode;
  toggle: ReactNode;
  resize: ReactNode;
  drawerOpen?: boolean;
  closeDrawer?(): void;
  drawerLabel?: string;
}>({
  sidebar: null,
  main: null,
  toggle: null,
  resize: null,
});
export const WorkspaceManagementSidebar = () =>
  useContext(ManagementContext).sidebar;
export const WorkspaceManagementMain = () => useContext(ManagementContext).main;

export const WorkspaceManagementToggle = () =>
  useContext(ManagementContext).toggle;

export const WorkspaceManagementResize = () =>
  useContext(ManagementContext).resize;

export function WorkspaceManagementViewport(props: ComponentProps<'main'>) {
  const { drawerOpen, closeDrawer, drawerLabel } =
    useContext(ManagementContext);
  return (
    <>
      {drawerOpen && (
        <button
          type="button"
          className="management-drawer-backdrop"
          tabIndex={-1}
          aria-label={drawerLabel}
          onClick={closeDrawer}
        />
      )}
      <main {...props} inert={drawerOpen || props.inert} />
    </>
  );
}
