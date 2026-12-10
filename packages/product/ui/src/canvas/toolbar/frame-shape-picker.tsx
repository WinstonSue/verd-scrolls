import { useId, useState, type HTMLAttributes, type Ref } from 'react';
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
} from '@floating-ui/react';
import { Waypoints, FileText } from 'lucide-react';
import { createDefaultShapeGeometryRegistry } from '@w-sue/board-core';
import { usePortalRoot } from '../../shared/components/portal-root';
import { useI18n, type Translations } from '../../i18n';

const shapes = createDefaultShapeGeometryRegistry();

const shapeGroups = [
  {
    name: { zh: '基础图形', en: 'Basic shapes' },
    shapes: [
      'rectangle',
      'roundRectangle',
      'ellipse',
      'diamond',
      'triangle',
      'parallelogram',
      'trapezoid',
      'leftArrow',
      'rightArrow',
      'cross',
      'star',
      'pentagon',
      'hexagon',
      'octagon',
      'pentagonArrow',
      'processArrow',
      'twoWayArrow',
      'comment',
      'roundComment',
      'cloud',
    ],
  },
  {
    name: { zh: '流程图', en: 'Flowchart' },
    shapes: [
      'process',
      'decision',
      'data',
      'connector',
      'terminal',
      'manualInput',
      'preparation',
      'manualLoop',
      'merge',
      'delay',
      'storedData',
      'or',
      'summingJunction',
      'predefinedProcess',
      'offPage',
      'document',
      'multiDocument',
      'database',
      'hardDisk',
      'internalStorage',
      'noteCurlyRight',
      'noteCurlyLeft',
      'noteSquare',
      'display',
    ],
  },
  {
    name: { zh: 'UML', en: 'UML' },
    shapes: [
      'actor',
      'useCase',
      'container',
      'note',
      'simpleClass',
      'activityClass',
      'branchMerge',
      'port',
      'package',
      'combinedFragment',
      'class',
      'interface',
      'object',
      'component',
      'componentBox',
      'template',
      'activation',
      'deletion',
      'assembly',
      'providedInterface',
      'requiredInterface',
    ],
  },
] as const;

/** Visual shape choices with localized names on hover and keyboard focus. */
export function FrameShapePicker({
  value,
  onChange,
  pathLabel,
  onSelectPath,
  cardLabel,
  onSelectCard,
  floatingRef,
  containerProps,
}: {
  value: string;
  onChange(shape: string): void;
  pathLabel?: string;
  onSelectPath?(): void;
  cardLabel?: string;
  onSelectCard?(): void;
  floatingRef?: Ref<HTMLDivElement>;
  containerProps?: HTMLAttributes<HTMLDivElement>;
}) {
  const { language, t } = useI18n();
  return (
    <div className="frame-shape-picker" ref={floatingRef} {...containerProps}>
      <div className="frame-shape-scroll">
        {shapeGroups.map(({ name, shapes }) => (
          <section
            className="frame-shape-group"
            key={name.en}
            aria-label={name[language]}
          >
            <h3>{name[language]}</h3>
            <div className="frame-shape-grid">
              {shapes.map((shape) => (
                <ShapeButton
                  key={shape}
                  shape={shape}
                  label={t(`shape.name.${shape}` as keyof Translations)}
                  pressed={shape === value}
                  onClick={() => onChange(shape)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {onSelectCard && (
        <button
          type="button"
          className="frame-shape-path"
          onClick={onSelectCard}
        >
          <FileText strokeWidth={1.75} size={16} aria-hidden />
          {cardLabel}
        </button>
      )}
      {onSelectPath && (
        <button
          type="button"
          className="frame-shape-path"
          onClick={onSelectPath}
        >
          <Waypoints strokeWidth={1.75} size={16} aria-hidden />
          {pathLabel}
        </button>
      )}
    </div>
  );
}

function ShapeButton({
  shape,
  label,
  pressed,
  onClick,
}: {
  shape: string;
  label: string;
  pressed: boolean;
  onClick(): void;
}) {
  const [open, setOpen] = useState(false);
  const portalRoot = usePortalRoot();
  const tooltipId = useId();
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: 'top',
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  const hover = useHover(context, {
    delay: { open: 400, close: 0 },
    move: false,
  });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([
    hover,
    focus,
    dismiss,
  ]);
  return (
    <>
      <button
        ref={refs.setReference}
        type="button"
        className="frame-shape-preview"
        aria-label={label}
        aria-pressed={pressed}
        aria-describedby={open ? tooltipId : undefined}
        data-testid={`shape-${shape}`}
        data-shape={shape}
        {...getReferenceProps({ onClick })}
      >
        <ShapeGlyph name={shape} />
      </button>
      {open && (
        <FloatingPortal root={portalRoot}>
          <div
            id={tooltipId}
            role="tooltip"
            className="frame-icon-tooltip"
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
          >
            {label}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}

function ShapeGlyph({ name }: { name: string }) {
  const geometry = shapes.get(name);
  const bounds = { x: 1, y: 1, width: 16, height: 16 };
  const parts = geometry?.parts?.(bounds) ?? [
    { d: geometry?.path(bounds) ?? '' },
  ];
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      {parts.map((part, index) => (
        <path
          key={index}
          d={part.d}
          fill={part.fill ?? 'none'}
          strokeDasharray={part.strokeDasharray}
        />
      ))}
    </svg>
  );
}
