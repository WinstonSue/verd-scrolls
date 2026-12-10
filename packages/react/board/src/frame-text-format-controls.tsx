import { FrameSettingsControl } from './frame-settings';
import {
  Alignment,
  boardTextFormatState,
  type BoardTextDocument,
  type BoardTextFormatDefaults,
  type BoardTextFormatPatch,
} from '@w-sue/board-common';
import { Bold, Italic, Strikethrough, Underline } from 'lucide-react';
import { useMemo } from 'react';
import { useFrameI18n } from './frame-i18n';
import { useFrameTheme } from './frame-theme';
import { FrameColorInput } from './frame-color-input';

const FONT_SIZES = [10, 12, 13, 14, 16, 18, 20, 24, 28, 32];

/**
 * Shared whole-document text controls. `document` supplies the leaves,
 * `defaults` resolve absent marks (theme color, domain font size),
 * `readonly` mirrors host lock/pending state, and `onChange` receives the
 * patch to commit through the caller's transaction path.
 */
export function BoardTextFormatControls({
  document,
  defaults,
  readonly,
  onChange,
  showThemeFollow = true,
}: {
  document: BoardTextDocument;
  defaults: BoardTextFormatDefaults;
  readonly?: boolean;
  onChange(patch: BoardTextFormatPatch): void;
  /** Whether "跟随主题" clears the color override. */
  showThemeFollow?: boolean;
}) {
  const { language } = useFrameI18n();
  const zh = language === 'zh';
  const theme = useFrameTheme();
  const state = boardTextFormatState(document, {
    ...defaults,
    followThemeColors: theme.adaptive,
  });
  const sizeValue = String(state.fontSize ?? defaults.fontSize ?? '');
  const sizes = useMemo(() => {
    const explicit = parseFloat(sizeValue);
    return [
      ...new Set([
        ...FONT_SIZES,
        ...(Number.isFinite(explicit) ? [explicit] : []),
      ]),
    ].sort((a, b) => a - b);
  }, [sizeValue]);
  return (
    <>
      <div
        className="frame-property-icons"
        role="toolbar"
        aria-label={zh ? '文字格式' : 'Text marks'}
      >
        {(
          [
            ['bold', zh ? '粗体' : 'Bold', Bold],
            ['italic', zh ? '斜体' : 'Italic', Italic],
            ['underline', zh ? '下划线' : 'Underline', Underline],
            ['strike', zh ? '删除线' : 'Strikethrough', Strikethrough],
          ] as const
        ).map(([mark, label, Icon]) => (
          <button
            key={mark}
            type="button"
            aria-label={`Format ${mark}`}
            title={label}
            aria-pressed={state[mark] === 'mixed' ? 'mixed' : state[mark]}
            disabled={readonly || state.empty}
            onClick={() => onChange({ [mark]: state[mark] !== true })}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      <label>
        {zh ? '字号' : 'Font size'}
        <FrameSettingsControl
          field={{
            key: 'Text font size',
            editor: 'select',
            props: {
              'aria-label': 'Text font size',
              disabled: readonly || state.empty,
              children: (
                <>
                  {state.fontSize === 'mixed' && (
                    <option value="" disabled>
                      {zh ? '混合值' : 'Mixed values'}
                    </option>
                  )}
                  <option value="default">
                    {zh ? '默认' : 'Default'}
                    {defaults.fontSize
                      ? zh
                        ? `（${parseFloat(defaults.fontSize)}）`
                        : ` (${parseFloat(defaults.fontSize)})`
                      : ''}
                  </option>
                  {sizes.map((size) => (
                    <option key={size} value={`${size}px`}>
                      {size}
                    </option>
                  ))}
                </>
              ),
            },
          }}
          value={state.fontSize === 'mixed' ? '' : sizeValue}
          onCommit={(value) => {
            if (value === 'default') onChange({ fontSize: null });
            else onChange({ fontSize: value });
          }}
        />
      </label>
      <label className="frame-color-row">
        <span>{zh ? '文字颜色' : 'Text color'}</span>
        <span className="frame-color-row__controls">
          <FrameColorInput
            aria-label="Text color"
            disabled={readonly || state.empty}
            data-mixed={state.color === 'mixed' || undefined}
            value={
              /^#[0-9a-f]{6}$/i.test(String(state.color))
                ? String(state.color)
                : (defaults.color ?? '#475569')
            }
            onValue={(value) => onChange({ color: value })}
          />
          {showThemeFollow && (
            <button
              type="button"
              className="frame-color-row__chip"
              disabled={readonly || state.empty || state.color === undefined}
              onClick={() => onChange({ color: null })}
            >
              {zh ? '跟随主题' : 'Theme'}
            </button>
          )}
          {state.color === 'mixed' && <span>{zh ? '混合值' : 'Mixed'}</span>}
        </span>
      </label>
      <label>
        {zh ? '对齐' : 'Alignment'}
        <FrameSettingsControl
          field={{
            key: 'Text alignment',
            editor: 'select',
            props: {
              'aria-label': 'Text alignment',
              disabled: readonly,
              children: (
                <>
                  {state.align === 'mixed' && (
                    <option value="" disabled>
                      {zh ? '混合值' : 'Mixed values'}
                    </option>
                  )}
                  <option value="left">{zh ? '左对齐' : 'Left'}</option>
                  <option value="center">{zh ? '居中' : 'Center'}</option>
                  <option value="right">{zh ? '右对齐' : 'Right'}</option>
                </>
              ),
            },
          }}
          value={
            state.align === 'mixed'
              ? ''
              : (state.align ?? defaults.align ?? 'left')
          }
          onCommit={(value) => onChange({ align: value as Alignment })}
        />
      </label>
      {state.empty && (
        <p role="note">
          {zh
            ? '输入笔记内容后可调整文字样式'
            : 'Enter note content to adjust text styling'}
        </p>
      )}
    </>
  );
}
