import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import {
  applyCellOperations,
  colorContrast,
  resolveBoardTheme,
  createCellStore,
  createFrameCell,
  ThemeColorMode,
  type FrameSnapshot,
} from '@w-sue/board-core';
import { createTestCellRegistry } from '../../../../tests/fixtures/plugins/registry';
import { createTestFramePluginSet } from '../../../../tests/fixtures/plugins/ui';
import { FrameCanvas, type FrameCanvasController } from './frame-canvas';
import { frameInteractiveColors, frameThemeStyle } from './frame-theme';
import { frameTitleStyle } from './frame-title-editor';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

it('changes cached Rough shapes and surfaces without changing content, camera, selection, or history', async () => {
  const registry = createTestCellRegistry();
  const frame = createFrameCell('root');
  frame.view = {
    theme: {
      themeColorMode: ThemeColorMode.default,
      boardBackground: '#f8fafc',
    },
  };
  const value: FrameSnapshot = {
    store: applyCellOperations(
      createCellStore(frame),
      [
        {
          type: 'insert_cell',
          parentId: 'root',
          cell: {
            id: 'shape',
            kind: 'geometry',
            cellType: 'node',
            geometry: { x: 10, y: 20, width: 120, height: 60 },
            appearance: { fill: '#fff', strokeColor: '#64748b' },
            content: { label: 'Theme test' },
          },
        },
      ],
      registry,
    ),
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container),
    controller = createRef<FrameCanvasController>(),
    onChange = vi.fn();
  const pluginSet = createTestFramePluginSet();
  const render = (appearance?: 'light' | 'dark') =>
    act(async () =>
      root.render(
        <FrameCanvas
          ref={controller}
          value={value}
          pluginSet={pluginSet}
          appearance={appearance}
          onChange={onChange}
          autoFit={false}
        />,
      ),
    );
  try {
    await render('light');
    const runtime = controller.current!.runtime;
    await act(async () => runtime.select({ focus: ['root'], ids: ['shape'] }));
    const store = JSON.stringify(runtime.store),
      camera = controller.current!.getCamera(),
      history = runtime.history;
    const svg = container.querySelector('svg')!,
      shape = () => container.querySelector('[data-cell-id="shape"]')!;
    const lightFill = shape().getAttribute('fill');
    const roughFill = () =>
      shape()
        .querySelector('[data-shape-renderer="rough"] path')
        ?.getAttribute('fill');
    const lightRough = roughFill();
    await render('dark');
    expect(container.querySelector('svg')).toBe(svg);
    expect(shape().getAttribute('fill')).not.toBe(lightFill);
    expect(roughFill()).not.toBe(lightRough);
    expect(svg.getAttribute('data-board-appearance')).toBe('dark');
    await render('light');
    expect(shape().getAttribute('fill')).toBe(lightFill);
    expect(roughFill()).toBe(lightRough);
    expect(JSON.stringify(runtime.store)).toBe(store);
    expect(runtime.selection.ids).toEqual(['shape']);
    expect(controller.current!.getCamera()).toEqual(camera);
    expect(runtime.history).toBe(history);
    expect(onChange).not.toHaveBeenCalled();
    await render();
    expect(shape().getAttribute('fill')).toBe('#fff');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('restores embedded document interactivity after changing appearance while settings suspend the canvas', async () => {
  const registry = createTestCellRegistry(),
    frame = createFrameCell('root');
  const value: FrameSnapshot = {
    store: applyCellOperations(
      createCellStore(frame),
      [
        {
          type: 'insert_cell',
          parentId: 'root',
          cell: {
            id: 'doc',
            kind: 'document-frame',
            cellType: 'node',
            geometry: { x: 0, y: 0, width: 400, height: 300 },
            data: { targetDocumentId: 'document' },
          },
        },
      ],
      registry,
    ),
  };
  const container = document.createElement('div'),
    root = createRoot(container);
  const references = {
    title: () => 'Document',
    render: (props: { readonly?: boolean }) => (
      <div data-preview-readonly={String(props.readonly)}>Body</div>
    ),
  };
  const onChange = vi.fn();
  const render = (appearance: 'light' | 'dark', suspended: boolean) =>
    act(async () =>
      root.render(
        <FrameCanvas
          value={value}
          registry={registry}
          documentReferences={references}
          appearance={appearance}
          suspended={suspended}
          onChange={onChange}
          autoFit={false}
        />,
      ),
    );
  try {
    await render('light', false);
    expect(
      container
        .querySelector('[data-preview-readonly]')!
        .getAttribute('data-preview-readonly'),
    ).toBe('false');
    await render('dark', true);
    expect(
      container
        .querySelector('[data-preview-readonly]')!
        .getAttribute('data-preview-readonly'),
    ).toBe('true');
    await render('dark', false);
    expect(
      container
        .querySelector('[data-preview-readonly]')!
        .getAttribute('data-preview-readonly'),
    ).toBe('false');
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});

it('keeps active and inactive frame titles readable without changing the theme accent', () => {
  for (const id of Object.values(ThemeColorMode)) {
    for (const appearance of ['light', 'dark'] as const) {
      const theme = resolveBoardTheme({ themeColorMode: id }, appearance);
      const before = JSON.stringify(theme);
      const style = frameThemeStyle(theme) as Record<string, string>;
      expect(style['--board-primary']).toBe(theme.accent);
      expect(
        colorContrast(theme.header, style['--board-title-active-color']),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        colorContrast(theme.header, style['--board-title-color']),
      ).toBeGreaterThanOrEqual(4.5);
      expect(JSON.stringify(theme)).toBe(before);
    }
  }
  expect(frameTitleStyle(true).color).toContain('--board-title-active-color');
  expect(frameTitleStyle(false).color).toContain('--board-title-color');
  expect(frameThemeStyle(resolveBoardTheme())).toEqual({
    '--board-unmarked-text-color': 'initial',
  });
});

it('coordinates interactive colors with adaptive themes while preserving legacy defaults', () => {
  const legacy = frameInteractiveColors(resolveBoardTheme());
  expect(legacy.stroke).toBe('#6366f1');
  expect(legacy.controlFill).toBe('#fff');
  expect(legacy.canvas).toBe('#fff');
  for (const id of Object.values(ThemeColorMode)) {
    for (const appearance of ['light', 'dark'] as const) {
      const theme = resolveBoardTheme({ themeColorMode: id }, appearance);
      const colors = frameInteractiveColors(theme);
      expect(colors.controlFill).toBe(theme.surface);
      expect(colors.canvas).toBe(theme.canvas);
      expect(
        colorContrast(colors.stroke, theme.surface),
      ).toBeGreaterThanOrEqual(3);
      expect(
        colorContrast(colors.stroke, theme.background),
      ).toBeGreaterThanOrEqual(3);
    }
  }
});
