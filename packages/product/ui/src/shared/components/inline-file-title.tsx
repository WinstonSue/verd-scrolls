import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

export interface InlineFileTitleController {
  flush(): Promise<void>;
  hasPendingChanges(): boolean;
}

interface Props {
  title: string;
  extension: string;
  locale: 'zh' | 'en';
  disabled?: boolean;
  onRename?(name: string): Promise<void>;
}

export const InlineFileTitle = forwardRef<InlineFileTitleController, Props>(
  function InlineFileTitle(
    { title, extension, locale, disabled, onRename },
    ref,
  ) {
    const [editing, setEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const pressAt = useRef<{ x: number; y: number } | null>(null);
    const draft = useRef<{ title: string; value: string } | null>(null);
    const composing = useRef(false);
    const pending = useRef<Promise<void> | null>(null);
    const deferred = useRef<(() => void) | null>(null);
    const zh = locale === 'zh';

    useLayoutEffect(() => {
      if (editing) {
        input.current?.focus();
        input.current?.select();
      }
    }, [editing]);

    const commit = (): Promise<void> => {
      if (pending.current) return pending.current;
      const current = draft.current;
      if (!current) return Promise.resolve();
      if (!onRename) {
        draft.current = null;
        setEditing(false);
        return Promise.resolve();
      }
      if (composing.current) {
        // Blur finalizes the native IME composition. Keep the draft mounted until
        // the composition event supplies the final value.
        input.current?.blur();
        if (pending.current) return pending.current;
        if (!composing.current) return commit();
        const promise = new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            deferred.current = null;
            pending.current = null;
            const message = zh
              ? '请先完成文件名输入'
              : 'Finish entering the file name';
            setError(message);
            reject(new Error(message));
          }, 1000);
          deferred.current = () => {
            clearTimeout(timeout);
            pending.current = null;
            void commit().then(resolve, reject);
          };
        });
        pending.current = promise;
        return promise;
      }
      let name = current.value.trim();
      draft.current = null;
      setEditing(false);
      if (name === current.title) return Promise.resolve();
      if (extension && name.toLowerCase().endsWith(extension.toLowerCase()))
        name = name.slice(0, -extension.length).trim();
      if (name === current.title) return Promise.resolve();
      if (current.title !== title) {
        const message = zh
          ? '文件名已变化，请重试'
          : 'The file name changed. Try again.';
        setError(message);
        return Promise.reject(new Error(message));
      }
      if (
        !name ||
        name === '.' ||
        name === '..' ||
        /[<>:"/\\|?*]/.test(name) ||
        [...name].some((char) => char.charCodeAt(0) < 32)
      ) {
        const message = zh ? '请输入有效的文件名' : 'Enter a valid file name';
        setError(message);
        return Promise.reject(new Error(message));
      }
      setSaving(true);
      const promise = Promise.resolve()
        .then(() => onRename(name))
        .catch((cause: unknown) => {
          setError(cause instanceof Error ? cause.message : String(cause));
          throw cause;
        })
        .finally(() => {
          pending.current = null;
          setSaving(false);
        });
      pending.current = promise;
      return promise;
    };
    useImperativeHandle(ref, () => ({
      flush: commit,
      hasPendingChanges: () =>
        !!pending.current ||
        (!!draft.current && draft.current.value.trim() !== draft.current.title),
    }));

    return (
      <span className="inline-file-title">
        {editing ? (
          <input
            ref={input}
            type="text"
            aria-label={zh ? '文件名' : 'File name'}
            defaultValue={draft.current?.title ?? title}
            onChange={(event) => {
              if (draft.current)
                draft.current.value = event.currentTarget.value;
            }}
            onBlur={() => void commit().catch(() => {})}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              if (draft.current)
                draft.current.value = event.currentTarget.value;
              const resume = deferred.current;
              deferred.current = null;
              resume?.();
            }}
            onKeyDown={(event) => {
              if (
                composing.current ||
                event.nativeEvent.isComposing ||
                event.keyCode === 229
              )
                return;
              if (event.key !== 'Enter' && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === 'Escape') {
                draft.current = null;
                setEditing(false);
              }
              event.currentTarget.blur();
              void commit()
                .catch(() => {})
                .finally(() =>
                  requestAnimationFrame(() => button.current?.focus()),
                );
            }}
          />
        ) : onRename ? (
          <button
            ref={button}
            type="button"
            data-testid="inline-file-title"
            aria-label={zh ? `重命名 ${title}` : `Rename ${title}`}
            title={title}
            disabled={disabled}
            aria-busy={saving}
            onPointerDown={(event) => {
              pressAt.current = { x: event.clientX, y: event.clientY };
            }}
            onClick={(event) => {
              const start = pressAt.current;
              pressAt.current = null;
              if (
                pending.current ||
                (event.detail > 0 &&
                  start &&
                  Math.hypot(event.clientX - start.x, event.clientY - start.y) >
                    4)
              )
                return;
              draft.current = { title, value: title };
              setError('');
              setEditing(true);
            }}
          >
            {title}
          </button>
        ) : (
          <span data-testid="inline-file-title" title={title}>
            {title}
          </span>
        )}
        {error && (
          <span className="inline-file-title__error" role="alert">
            {error}
          </span>
        )}
      </span>
    );
  },
);
