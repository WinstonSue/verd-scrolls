import { useId, useState } from 'react';
import {
  VmDialog,
  WorkspaceButton,
  WorkspaceInput,
} from '@w-sue/verd-board-ui';
import { splitIndependentFileName } from './independent-file-name';

export function IndependentFileRenameDialog({
  name,
  locale,
  onClose,
  onRename,
}: {
  name: string;
  locale: 'zh' | 'en';
  onClose(): void;
  onRename(stem: string): Promise<unknown>;
}) {
  const zh = locale === 'zh';
  const { stem } = splitIndependentFileName(name);
  const formId = useId();
  const errorId = `${formId}-error`;
  const [value, setValue] = useState(stem);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <VmDialog
      className="independent-file-rename-dialog"
      title={zh ? '重命名文件' : 'Rename file'}
      closeLabel={zh ? '关闭' : 'Close'}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <WorkspaceButton disabled={busy} onClick={onClose}>
            {zh ? '取消' : 'Cancel'}
          </WorkspaceButton>
          <WorkspaceButton
            form={formId}
            type="submit"
            intent="primary"
            disabled={busy || !value.trim()}
          >
            {zh ? '重命名' : 'Rename'}
          </WorkspaceButton>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !value.trim()) return;
          setBusy(true);
          setError('');
          void onRename(value.trim())
            .then(onClose, (cause) => setError(String(cause)))
            .finally(() => setBusy(false));
        }}
      >
        <WorkspaceInput
          aria-label={zh ? '文件名' : 'File name'}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          status={error ? 'error' : undefined}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError('');
          }}
        />
        {error && (
          <p role="alert" id={errorId}>
            {error}
          </p>
        )}
      </form>
    </VmDialog>
  );
}
