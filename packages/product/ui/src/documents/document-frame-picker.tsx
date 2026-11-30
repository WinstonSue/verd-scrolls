import { useRef, useState } from 'react';
import { VmDialog } from '../shared/components/vm-dialog';
import { WorkspaceButton, WorkspaceInput } from '../shared/workspace-design';

export interface DocumentFrameChoice {
  frameId: string;
  title: string;
  path: string;
}

const labels = {
  zh: {
    title: '插入图表',
    close: '关闭',
    cancel: '取消',
    search: '搜索图表',
    empty: '工作区中没有画布',
    noMatches: '没有匹配的图表',
  },
  en: {
    title: 'Insert canvas',
    close: 'Close',
    cancel: 'Cancel',
    search: 'Search canvases',
    empty: 'No canvases in this workspace',
    noMatches: 'No matching canvases',
  },
};

export function DocumentFramePicker({
  choices,
  locale,
  busy,
  onClose,
  onSelect,
}: {
  choices: readonly DocumentFrameChoice[];
  locale: 'zh' | 'en';
  busy: boolean;
  onClose(): void;
  onSelect(frameId: string): void;
}) {
  const t = labels[locale];
  const [query, setQuery] = useState('');
  const backdropPressed = useRef(false);
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = choices.filter((frame) => {
    const text = `${frame.title} ${frame.path}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });

  return (
    <VmDialog
      className="doc-frame-picker"
      title={t.title}
      closeLabel={t.close}
      onClose={onClose}
      restoreFocus={false}
      busy={busy}
      aria-busy={busy}
      onPointerDown={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        backdropPressed.current =
          event.target === event.currentTarget &&
          (event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom);
      }}
      onClick={(event) => {
        if (
          !busy &&
          event.target === event.currentTarget &&
          backdropPressed.current
        )
          onClose();
        backdropPressed.current = false;
      }}
      footer={
        <WorkspaceButton onClick={onClose} disabled={busy}>
          {t.cancel}
        </WorkspaceButton>
      }
    >
      <WorkspaceInput
        type="search"
        aria-label={t.search}
        placeholder={t.search}
        value={query}
        disabled={busy}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
          // Chromium clears a populated search field before it cancels a dialog.
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      {matches.length ? (
        <ul className="doc-frame-picker__results">
          {matches.map((frame) => (
            <li key={frame.frameId}>
              <WorkspaceButton
                intent="ghost"
                disabled={busy}
                onClick={() => onSelect(frame.frameId)}
              >
                <span>{frame.title}</span>
                {frame.path && <small>{frame.path}</small>}
              </WorkspaceButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="vm-empty" role="status">
          {choices.length ? t.noMatches : t.empty}
        </p>
      )}
    </VmDialog>
  );
}
