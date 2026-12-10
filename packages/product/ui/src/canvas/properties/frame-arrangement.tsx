import { useActionSource } from '@w-sue/board-react-actions';
import {
  frameSelectionActionId,
  FrameSettingsControl,
} from '@w-sue/board-react';
import {
  collectLayoutPlacementBlocks,
  frameScene,
  isFrameCell,
  resolveCellArrangementScope,
  type CellLayoutStyle,
  type CellSelection,
  type CellStore,
} from '@w-sue/board-core';
import type {
  FrameActionContext,
  FrameCanvasController,
  FrameSelectionOperation,
} from '@w-sue/board-react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Group,
  Lock,
  Scan,
  Sparkles,
  Ungroup,
  Unlock,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createVerdFramePluginSet } from '../frame-plugins';
import { useI18n } from '../../i18n';
import { FrameTooltip, frameDisabledReason } from '../toolbar/frame-tooltip';
import { FrameRoutingButton } from './frame-routing-button';
import { aiOptimizeLabel } from '../../shared/preferences/agent-preferences';

function arrangementSelection(
  context: FrameActionContext,
  fileId: string,
): CellSelection {
  const focus = context.selectionFocus ?? [];
  const start = focus.indexOf(fileId);
  return {
    focus: start < 0 ? [fileId] : focus.slice(start),
    ids: [...context.selectionIds],
  };
}

/** Full layout configuration belongs to the inspector; commands use shared Actions. */
export function FrameArrangement({
  store,
  selection,
  controller,
  optimizationController = controller,
  onOptimizeLayout,
}: {
  store: CellStore;
  selection: CellSelection;
  controller?: FrameCanvasController | null;
  optimizationController?: FrameCanvasController | null;
  onOptimizeLayout?(fileId: string, selection: CellSelection): void;
}) {
  const { t, language } = useI18n();
  useActionSource(controller?.actionSource);
  const [style, setStyle] = useState<{
    frameId: string;
    value: CellLayoutStyle;
  } | null>(null);
  const frameId =
    [...selection.focus].reverse().find((id) => isFrameCell(store.cells[id])) ??
    store.rootId;
  const defaultPlugins = useMemo(() => createVerdFramePluginSet(), []);
  const scene = frameScene(
    store,
    frameId,
    controller?.runtime?.registry ?? defaultPlugins.registry,
  );

  const alignCommands = (
    ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const
  ).map((axis, idx) => ({
    command: { type: 'align', axis } as FrameSelectionOperation,
    label: t(`arrange.${axis}`),
    Icon: [
      AlignStartVertical,
      AlignCenterVertical,
      AlignEndVertical,
      AlignStartHorizontal,
      AlignCenterHorizontal,
      AlignEndHorizontal,
    ][idx],
  }));
  const organizeCommands = [
    {
      command: { type: 'fit-content' } as FrameSelectionOperation,
      label: t('arrange.fitContent'),
      Icon: Scan,
    },
    {
      command: {
        type: 'distribute',
        axis: 'horizontal',
      } as FrameSelectionOperation,
      label: t('arrange.distributeHorizontal'),
      Icon: AlignHorizontalSpaceAround,
    },
    {
      command: {
        type: 'distribute',
        axis: 'vertical',
      } as FrameSelectionOperation,
      label: t('arrange.distributeVertical'),
      Icon: AlignVerticalSpaceAround,
    },
    {
      command: { type: 'group' } as FrameSelectionOperation,
      label: t('arrange.group'),
      Icon: Group,
    },
    {
      command: { type: 'ungroup' } as FrameSelectionOperation,
      label: t('arrange.ungroup'),
      Icon: Ungroup,
    },
    {
      command: { type: 'lock' } as FrameSelectionOperation,
      label: t('arrange.lock'),
      Icon: Lock,
    },
    {
      command: { type: 'unlock' } as FrameSelectionOperation,
      label: t('arrange.unlock'),
      Icon: Unlock,
    },
  ];
  const styles: CellLayoutStyle[] = [
    'grid',
    'horizontal',
    'vertical',
    ...(scene === 'workflow-start'
      ? ['flow' as const]
      : scene === 'architecture-layer'
        ? ['layers' as const]
        : ['relationships' as const]),
  ];
  const defaultStyle =
    scene === 'workflow-start'
      ? 'flow'
      : scene === 'architecture-layer'
        ? 'layers'
        : 'grid';
  const activeStyle = controller?.getAutoCalculation?.().layout?.style;
  const selectedStyle =
    activeStyle && styles.includes(activeStyle)
      ? activeStyle
      : style?.frameId === frameId && styles.includes(style.value)
        ? style.value
        : defaultStyle;
  useEffect(() => {
    controller?.setAutoLayoutStyle?.(selectedStyle);
  }, [controller, selectedStyle]);
  if (scene === 'mind-root' || scene === 'uml-sequence-root') return null;
  const layout: FrameSelectionOperation = {
    type: 'layout',
    style: selectedStyle,
  };
  const reason = (message?: string) =>
    message?.includes('cyclic')
      ? t('arrange.cycle')
      : message?.includes('crosses architecture')
        ? t('arrange.crossLayer')
        : message === 'layout-overlap'
          ? t('arrange.overlap')
          : message === 'no-routes-to-reset'
            ? t('arrange.noRoutes')
            : message &&
                ![
                  'pending',
                  'readonly',
                  'locked',
                  'scope-disposed',
                  'disabled',
                ].includes(message)
              ? message
              : undefined;
  let scopeKind: 'frame' | 'group' | 'selection' = 'frame';
  try {
    scopeKind = resolveCellArrangementScope(store, selection).kind;
  } catch {
    /* A removed target is disabled by the action source. */
  }
  const layoutState = controller?.getActionState(
    frameSelectionActionId(layout),
  );
  const optimizationContext =
    onOptimizeLayout && optimizationController?.getActionContext();
  const optimizationFileId = optimizationContext?.fileId;
  let canOptimize = false;
  if (
    optimizationContext &&
    optimizationFileId &&
    !optimizationContext.disabled
  ) {
    try {
      canOptimize =
        collectLayoutPlacementBlocks(
          optimizationContext.store,
          arrangementSelection(optimizationContext, optimizationFileId),
          optimizationContext.registry,
        ).length >= 2;
    } catch {
      // A displaced selection is no longer an arrangement scope.
    }
  }
  const run = (command: FrameSelectionOperation) => {
    void controller?.executeAction(frameSelectionActionId(command));
  };
  return (
    <section
      className="frame-arrangement"
      aria-label={t('arrange.title')}
      data-testid="frame-arrangement"
    >
      <h4>{t('arrange.title')}</h4>
      {selection.ids.length > 0 && (
        <>
          <div className="frame-arrangement-subrow">
            <span className="frame-arrangement-subrow__label">
              {language === 'zh' ? '对齐' : 'Align'}
            </span>
            <div className="frame-arrangement-buttons">
              {alignCommands.map(({ command, label, Icon }) => {
                const state = controller?.getActionState(
                  frameSelectionActionId(command),
                );
                return (
                  <FrameTooltip
                    key={label}
                    disabled={!state?.enabled}
                    content={
                      !state?.enabled
                        ? frameDisabledReason(state?.reason, language)
                        : label
                    }
                  >
                    <button
                      type="button"
                      aria-label={label}
                      disabled={!state?.enabled}
                      onClick={() => run(command)}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </button>
                  </FrameTooltip>
                );
              })}
            </div>
          </div>
          <div className="frame-arrangement-subrow">
            <span className="frame-arrangement-subrow__label">
              {language === 'zh' ? '分布与编组' : 'Distribute & Group'}
            </span>
            <div className="frame-arrangement-buttons">
              {organizeCommands.map(({ command, label, Icon }) => {
                const state = controller?.getActionState(
                  frameSelectionActionId(command),
                );
                return (
                  <FrameTooltip
                    key={label}
                    disabled={!state?.enabled}
                    content={
                      !state?.enabled
                        ? frameDisabledReason(state?.reason, language)
                        : label
                    }
                  >
                    <button
                      type="button"
                      aria-label={label}
                      disabled={!state?.enabled}
                      onClick={() => run(command)}
                    >
                      <Icon size={16} aria-hidden="true" />
                    </button>
                  </FrameTooltip>
                );
              })}
            </div>
          </div>
        </>
      )}
      <label>
        {t('arrange.layout')}
        <FrameSettingsControl
          field={{
            key: 'Arrangement layout',
            editor: 'select',
            props: {
              'aria-label': t('arrange.layout'),
              children: (
                <>
                  {styles.map((option) => {
                    const state = controller?.getActionState(
                      frameSelectionActionId({ type: 'layout', style: option }),
                    );
                    const explanation = reason(state?.reason);
                    return (
                      <option
                        key={option}
                        value={option}
                        disabled={!!explanation}
                      >
                        {t(
                          `arrange.${option}` as keyof import('../../i18n').Translations,
                        )}
                        {explanation ? ` — ${explanation}` : ''}
                      </option>
                    );
                  })}
                </>
              ),
            },
          }}
          value={selectedStyle}
          onCommit={(value) => {
            controller?.setAutoLayoutStyle?.(value);
            setStyle({ frameId, value });
          }}
        />
      </label>
      <FrameTooltip
        disabled={!layoutState?.enabled}
        content={
          !layoutState?.enabled
            ? frameDisabledReason(
                reason(layoutState?.reason) ?? layoutState?.reason,
                language,
              )
            : undefined
        }
        className="frame-tooltip-block"
      >
        <button
          type="button"
          data-testid="frame-auto-layout"
          disabled={!layoutState?.enabled}
          onClick={() => run(layout)}
        >
          {t(scopeKind === 'group' ? 'arrange.groupContents' : 'arrange.apply')}
        </button>
      </FrameTooltip>
      {onOptimizeLayout && optimizationFileId && (
        <button
          type="button"
          className="frame-arrangement-layout-btn"
          data-testid="frame-ai-layout"
          disabled={!canOptimize}
          onClick={() => {
            const current = optimizationController?.getActionContext();
            if (
              !current ||
              current.disabled ||
              current.fileId !== optimizationFileId
            )
              return;
            onOptimizeLayout(
              optimizationFileId,
              arrangementSelection(current, optimizationFileId),
            );
          }}
        >
          <Sparkles size={16} aria-hidden /> {aiOptimizeLabel(language)}
        </button>
      )}
      {(['layout', 'edges'] as const).map((kind) => {
        const id =
          kind === 'layout'
            ? 'canvas.layout.auto.toggle'
            : 'canvas.edges.auto.toggle';
        const state = controller?.getActionState(id);
        const config = controller?.getAutoCalculation?.()[kind];
        return (
          <label key={kind} className="frame-arrangement-auto">
            <input
              type="checkbox"
              data-testid={`frame-auto-${kind}-toggle`}
              checked={!!state?.checked}
              disabled={!state?.enabled}
              onChange={() => {
                void controller?.executeAction(id);
              }}
            />
            {language === 'zh'
              ? kind === 'layout'
                ? '自动布局节点'
                : '自动优化连线'
              : kind === 'layout'
                ? 'Auto layout nodes'
                : 'Auto optimize edges'}
            {config && (
              <span>
                {language === 'zh'
                  ? `（${{ group: '组内', frame: '当前画布', selection: '固定选区' }[config.scope.kind]}）`
                  : ` (${config.scope.kind})`}
              </span>
            )}
          </label>
        );
      })}
      <FrameRoutingButton controller={controller} />
      <p
        className="frame-arrangement-hint"
        data-testid="frame-arrangement-scope"
      >
        {reason(layoutState?.reason) ??
          t(
            scopeKind === 'group'
              ? 'arrange.scopeGroup'
              : scopeKind === 'selection'
                ? 'arrange.scopeSelection'
                : 'arrange.scopeFrame',
          )}
      </p>
      <p className="frame-arrangement-hint">{t('arrange.rerouteHint')}</p>
    </section>
  );
}
