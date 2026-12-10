import {
  defineSettings,
  type ControlProps,
  type SettingEditorProps,
  type SettingsRequest,
  type CommitResult,
} from '@w-sue/schema-settings-react';
import { ConfigPanel } from './frame-settings';
import { useContext, useId, useEffect, useRef, useState } from 'react';
import { FramePropertyContext } from './frame-property-panel';
import { NumberEditor, type NumberProps } from './frame-property-number';

export interface AppearanceSettingsValues {
  fill: string | undefined;
  strokeColor: string | undefined;
  strokeWidth: number | undefined;
  opacity: number | undefined;
  strokeStyle: 'solid' | 'dashed' | 'dotted' | undefined;
  shadow: string | undefined;
}
interface AppearanceControls extends ControlProps {
  appearanceNumber: Omit<NumberProps, 'value' | 'onCommit'>;
  appearanceRange: {
    min: number;
    max: number;
    step: number;
    ariaLabel: string;
    mixedLabel: string;
  };
  appearanceColor: {
    fallback: string;
    ariaLabel: string;
    mixedLabel: string;
    text?: boolean;
    onSelect?(value: string): void;
  };
}
function AppearanceRange({
  value,
  props,
  disabled,
  state,
  onCommit,
}: SettingEditorProps<unknown, AppearanceControls['appearanceRange']>) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const current = numeric ? value : 1;
  return (
    <>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        aria-label={props.ariaLabel}
        title={state.mixed ? props.mixedLabel : `${Math.round(current * 100)}%`}
        disabled={disabled}
        value={current}
        onChange={(event) => {
          if (!disabled) onCommit(Number(event.target.value));
        }}
      />
      <output>{state.mixed ? '—' : `${Math.round(current * 100)}%`}</output>
    </>
  );
}
function AppearanceColor({
  value,
  props,
  disabled,
  state,
  onCommit,
  identity,
}: SettingEditorProps<unknown, AppearanceControls['appearanceColor']>) {
  const descriptionId = useId();
  const [draft, setDraft] = useState(String(value ?? ''));
  const edited = useRef(false);
  const lastInput = useRef<string | undefined>(undefined);
  useEffect(() => {
    lastInput.current = undefined;
  }, [identity]);
  useEffect(() => {
    setDraft(String(value ?? ''));
    edited.current = false;
  }, [value, identity]);
  const select = (next: string) => {
    if (!disabled) (props.onSelect ?? onCommit)(next);
  };
  const commitDraft = () => {
    if (edited.current) {
      edited.current = false;
      select(draft);
    }
  };
  return (
    <>
      <input
        type={props.text ? 'text' : 'color'}
        aria-label={props.ariaLabel}
        disabled={disabled}
        data-mixed={state.mixed || undefined}
        title={state.mixed ? props.mixedLabel : undefined}
        aria-describedby={state.mixed ? descriptionId : undefined}
        value={
          props.text
            ? draft
            : /^#[0-9a-f]{6}$/i.test(String(value))
              ? String(value)
              : props.fallback
        }
        onChange={(event) => {
          if (props.text) {
            setDraft(event.target.value);
            edited.current = true;
          } else if (
            event.nativeEvent.type === 'change' &&
            lastInput.current !== event.target.value
          )
            select(event.target.value);
        }}
        onInput={
          props.text
            ? undefined
            : (event) => {
                lastInput.current = event.currentTarget.value;
                select(event.currentTarget.value);
              }
        }
        onBlur={props.text ? commitDraft : undefined}
        onKeyDown={
          props.text
            ? (event) => {
                if (event.key === 'Enter') commitDraft();
                if (event.key === 'Escape') {
                  edited.current = false;
                  setDraft(String(value ?? ''));
                }
              }
            : undefined
        }
      />
      {state.mixed && (
        <span id={descriptionId} hidden>
          {props.mixedLabel}
        </span>
      )}
    </>
  );
}
const components = {
  appearanceNumber: NumberEditor,
  appearanceRange: AppearanceRange,
  appearanceColor: AppearanceColor,
};

export type AppearanceColorSourceState = 'theme' | 'custom' | 'none' | 'mixed';

/** One declaration serves singleton embedding and the product's aggregated selection. */
export function FrameAppearanceSettings({
  values,
  colorSources,
  identity,
  language,
  profile,
  includeFill,
  includeStrokeStyle = true,
  single = false,
  disabled = false,
  strokeFallback = '#64748b',
  onCommit,
  onClear,
  onResetColor,
  onSetColor,
}: {
  values: AppearanceSettingsValues;
  colorSources?: Partial<
    Record<'fill' | 'strokeColor', AppearanceColorSourceState>
  >;
  identity: string;
  language: 'zh' | 'en';
  profile: 'editor' | 'product';
  includeFill: boolean;
  includeStrokeStyle?: boolean;
  single?: boolean;
  disabled?: boolean;
  strokeFallback?: string;
  onCommit(
    request: SettingsRequest<AppearanceSettingsValues>,
  ): CommitResult | Promise<CommitResult>;
  onClear?(key: 'fill' | 'strokeColor'): void;
  onResetColor?(key: 'fill' | 'strokeColor'): void;
  onSetColor?(key: 'fill' | 'strokeColor', value: string): void;
}) {
  const context = useContext(FramePropertyContext);
  const product = profile === 'product';
  const zh = language === 'zh';
  const mixedLabel = zh ? '混合值' : 'Mixed values';
  const label = (key: keyof AppearanceSettingsValues) =>
    !product
      ? key
      : {
          fill: zh ? '填充' : 'Fill',
          strokeColor: zh ? '描边' : 'Stroke',
          strokeWidth: zh ? '线宽' : 'Stroke width',
          opacity: zh ? '不透明度' : 'Opacity',
          strokeStyle: zh ? '线型' : 'Stroke style',
          shadow: zh ? '阴影' : 'Shadow',
        }[key];
  const color = (key: 'fill' | 'strokeColor') => ({
    key,
    label: label(key),
    editor: 'appearanceColor' as const,
    props: {
      fallback: key === 'fill' ? '#ffffff' : strokeFallback,
      ariaLabel: !product
        ? key
        : single && zh
          ? key === 'fill'
            ? '填充'
            : '描边'
          : key === 'fill'
            ? 'Fill color'
            : 'Stroke color',
      mixedLabel,
      text: !product,
      onSelect: onSetColor
        ? (value: string) => onSetColor(key, value)
        : undefined,
    },
  });
  const definition = defineSettings<
    AppearanceSettingsValues,
    void,
    AppearanceControls
  >({
    fields: [
      ...(includeFill ? [color('fill')] : []),
      color('strokeColor'),
      {
        key: 'strokeWidth',
        label: label('strokeWidth'),
        editor: 'appearanceNumber',
        props: {
          min: 0,
          step: product ? 0.5 : 1,
          'aria-label': product ? 'Stroke width' : 'strokeWidth',
        },
      },
      ...(product && includeStrokeStyle
        ? [
            {
              key: 'strokeStyle' as const,
              label: label('strokeStyle'),
              editor: 'select' as const,
              props: {
                attributes: { 'aria-label': 'Stroke style' },
                mixedLabel,
              },
              options: [
                { value: 'solid' as const, label: zh ? '实线' : 'Solid' },
                { value: 'dashed' as const, label: zh ? '虚线' : 'Dashed' },
                { value: 'dotted' as const, label: zh ? '点线' : 'Dotted' },
              ],
            },
          ]
        : []),
      product
        ? {
            key: 'opacity' as const,
            label: label('opacity'),
            editor: 'appearanceRange' as const,
            props: {
              min: 0,
              max: 1,
              step: 0.05,
              ariaLabel: 'Opacity',
              mixedLabel,
            },
          }
        : {
            key: 'opacity' as const,
            label: label('opacity'),
            editor: 'appearanceNumber' as const,
            props: {
              min: 0,
              max: 1,
              step: 0.1,
              'aria-label': 'opacity',
            },
          },
      ...(product
        ? [
            {
              key: 'shadow' as const,
              label: label('shadow'),
              editor: 'select' as const,
              props: { attributes: { 'aria-label': 'Shadow' }, mixedLabel },
              options: [
                { value: 'none', label: zh ? '无' : 'None' },
                { value: 'sm', label: zh ? '小' : 'Small' },
                { value: 'md', label: zh ? '中' : 'Medium' },
                { value: 'lg', label: zh ? '大' : 'Large' },
              ],
            },
          ]
        : []),
    ],
  });
  const states = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      { mixed: product && value === undefined },
    ]),
  );
  return (
    <ConfigPanel
      definition={definition}
      values={values}
      identity={`${context.identity}:${identity}`}
      disabled={disabled || context.disabled}
      fieldStates={states}
      components={components}
      onCommit={onCommit}
      renderField={({ key, label: title, editor }) => {
        if (product && key === 'opacity')
          return (
            <label className="frame-slider-row">
              <span>{title}</span>
              {editor}
            </label>
          );
        if (product && (key === 'fill' || key === 'strokeColor')) {
          const source = colorSources?.[key];
          const raw = values[key];
          const hexText =
            source === 'none' || raw === 'none'
              ? zh
                ? '无'
                : 'None'
              : typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw)
                ? raw.toUpperCase()
                : '—';
          const clearLabel =
            key === 'fill'
              ? zh
                ? '无填充'
                : 'No fill'
              : zh
                ? '无描边'
                : 'No stroke';
          return (
            <label className="frame-color-row">
              <span>{title}</span>
              <span className="frame-color-row__controls">
                {editor}
                <span className="frame-color-row__hex" title={hexText}>
                  {hexText}
                </span>
                {onResetColor && (
                  <button
                    type="button"
                    className="frame-color-row__chip"
                    aria-label={
                      key === 'fill'
                        ? 'Reset fill to theme'
                        : 'Reset stroke to theme'
                    }
                    aria-pressed={source === 'theme'}
                    title={zh ? '跟随主题颜色' : 'Use theme color'}
                    disabled={disabled || context.disabled}
                    onClick={() => onResetColor(key)}
                  >
                    {zh ? '主题' : 'Theme'}
                  </button>
                )}
                {onClear && (
                  <button
                    type="button"
                    className="frame-color-row__none"
                    aria-label={clearLabel}
                    aria-pressed={source === 'none' || raw === 'none'}
                    title={clearLabel}
                    disabled={disabled || context.disabled}
                    onClick={() => onClear(key)}
                  />
                )}
              </span>
            </label>
          );
        }
        return (
          <label>
            {title}
            {editor}
            {onResetColor && (key === 'fill' || key === 'strokeColor') && (
              <button
                type="button"
                aria-label={
                  key === 'fill'
                    ? 'Reset fill to theme'
                    : 'Reset stroke to theme'
                }
                disabled={disabled || context.disabled}
                onClick={() => onResetColor(key)}
              >
                {zh ? '主题颜色' : 'Theme color'}
              </button>
            )}
            {onClear && (key === 'fill' || key === 'strokeColor') && (
              <button
                type="button"
                aria-label={
                  key === 'fill'
                    ? zh
                      ? '无填充'
                      : 'No fill'
                    : zh
                      ? '无描边'
                      : 'No stroke'
                }
                onClick={() => onClear(key)}
              >
                {key === 'fill'
                  ? zh
                    ? '无填充'
                    : 'No fill'
                  : zh
                    ? '无描边'
                    : 'No stroke'}
              </button>
            )}
          </label>
        );
      }}
    />
  );
}
