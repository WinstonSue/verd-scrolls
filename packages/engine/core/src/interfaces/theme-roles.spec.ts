import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFrameCell, type NodeCell } from '../cell/types';
import { ThemeColorMode } from './theme';
import { themeConfig } from './theme-config';
import {
  BoardThemeDefinitions,
  colorContrast,
  resolveBoardTheme,
  resolveCellAppearance,
  resolveThemeRole,
  resolveThemeSeries,
  type BoardThemeLevel,
  type BoardThemePalette,
  type BoardThemeRole,
  type BoardThemeTone,
} from './theme-presentation';

const levels: readonly BoardThemeLevel[] = ['subtle', 'normal', 'strong'];
const roles: readonly BoardThemeRole[] = [
  'neutral',
  'primary',
  'secondary',
  'tertiary',
  'annotation',
];
const opaqueHex = /^#[\da-f]{6}$/i;
const assertReadableTone = (tone: BoardThemeTone, theme: BoardThemePalette) => {
  for (const color of Object.values(tone)) expect(color).toMatch(opaqueHex);
  expect(colorContrast(tone.fill, tone.textColor)).toBeGreaterThanOrEqual(4.5);
  expect(colorContrast(tone.fill, tone.strokeColor)).toBeGreaterThanOrEqual(3);
  expect(
    colorContrast(theme.background, tone.strokeColor),
  ).toBeGreaterThanOrEqual(3);
};

describe('diagram theme roles and category families', () => {
  it.each(Object.values(ThemeColorMode))(
    '%s has coordinated, distinct and readable ramps in both appearances',
    (id) => {
      for (const appearance of ['light', 'dark'] as const) {
        const theme = resolveBoardTheme({ themeColorMode: id }, appearance);
        expect(theme.series).toHaveLength(6);
        expect(
          new Set(
            theme.series!.map(
              (_, index) => resolveThemeSeries(theme, index).fill,
            ),
          ).size,
        ).toBe(6);
        for (const role of roles) {
          expect(
            new Set(
              levels.map((level) => resolveThemeRole(theme, role, level).fill),
            ).size,
          ).toBe(3);
          for (const level of levels)
            assertReadableTone(resolveThemeRole(theme, role, level), theme);
        }
        for (let index = 0; index < 6; index++) {
          expect(
            new Set(
              levels.map(
                (level) => resolveThemeSeries(theme, index, level).fill,
              ),
            ).size,
          ).toBe(3);
          for (const level of levels)
            assertReadableTone(resolveThemeSeries(theme, index, level), theme);
        }
        for (const level of levels) {
          expect(resolveThemeRole(theme, 'primary', level)).toBe(
            resolveThemeSeries(theme, 0, level),
          );
          expect(resolveThemeRole(theme, 'secondary', level)).toBe(
            resolveThemeSeries(theme, 1, level),
          );
          expect(resolveThemeRole(theme, 'tertiary', level)).toBe(
            resolveThemeSeries(theme, 2, level),
          );
        }
        expect(resolveThemeRole(theme, 'primary')).toBe(
          theme.roles!.primary.normal,
        );
      }
      const light = BoardThemeDefinitions[id].light,
        dark = BoardThemeDefinitions[id].dark;
      for (const role of roles)
        for (const level of levels)
          expect(resolveThemeRole(light, role, level).fill).not.toBe(
            resolveThemeRole(dark, role, level).fill,
          );
    },
  );

  it('wraps category indices without random or order-dependent results', () => {
    const theme = resolveBoardTheme(undefined, 'dark');
    expect(resolveThemeSeries(theme, 6)).toBe(resolveThemeSeries(theme, 0));
    expect(resolveThemeSeries(theme, -1)).toBe(resolveThemeSeries(theme, 5));
    expect(resolveThemeSeries(theme, 1.8)).toBe(resolveThemeSeries(theme, 1));
    expect(resolveThemeSeries(theme, Number.NaN)).toBe(
      resolveThemeSeries(theme, 0),
    );
    expect(resolveThemeSeries(theme, Infinity)).toBe(
      resolveThemeSeries(theme, 0),
    );
  });

  it('supports older custom theme palettes without adding fields or changing existing colors', () => {
    const {
      roles: _roles,
      series: _series,
      ...legacy
    } = BoardThemeDefinitions.retro.dark;
    const before = JSON.stringify(legacy);
    for (const role of roles)
      for (const level of levels)
        assertReadableTone(resolveThemeRole(legacy, role, level), legacy);
    assertReadableTone(
      resolveThemeSeries({ ...legacy, series: [] }, 2),
      legacy,
    );
    expect(JSON.stringify(legacy)).toBe(before);
    expect(legacy).not.toHaveProperty('roles');
    expect(legacy).not.toHaveProperty('series');
  });

  it('adjusts borders for an explicit canvas background without mutating the shared ramps', () => {
    const theme = resolveBoardTheme(
      {
        themeColorMode: ThemeColorMode.dark,
        backgroundMode: 'custom',
        boardBackground: '#ffffff',
      },
      'dark',
    );
    const before = JSON.stringify(theme);
    for (const role of roles)
      for (const level of levels) {
        const shared = theme.roles![role][level];
        const tone = resolveThemeRole(theme, role, level);
        const score = (stroke: string) =>
          Math.min(
            colorContrast(tone.fill, stroke),
            colorContrast(theme.background, stroke),
          );
        expect(colorContrast(tone.fill, tone.textColor)).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(score(tone.strokeColor)).toBeGreaterThanOrEqual(
          score(shared.strokeColor),
        );
      }
    assertReadableTone(resolveThemeRole(theme, 'primary', 'subtle'), theme);
    expect(JSON.stringify(theme)).toBe(before);
    expect(theme.roles).not.toBe(BoardThemeDefinitions.dark.dark.roles);
    expect(theme.canvas).toBe('#ffffff');
    expect(resolveThemeSeries(theme, 0).fill).not.toBe(
      resolveThemeSeries(BoardThemeDefinitions.dark.dark, 0).fill,
    );
  });

  it('supplies defaults without overriding custom colors or legacy rendering', () => {
    const theme = resolveBoardTheme(undefined, 'dark');
    const tone = resolveThemeRole(theme, 'secondary', 'strong');
    const cell: NodeCell = {
      ...createFrameCell('node'),
      cellType: 'node',
      kind: 'geometry',
      appearance: {
        fill: '#ffffff',
        strokeColor: '#123456',
        colorSources: { fill: 'custom', strokeColor: 'custom' },
      },
    };
    expect(resolveCellAppearance(cell, theme, tone)).toMatchObject(
      cell.appearance!,
    );
    expect(
      resolveCellAppearance(
        { ...cell, appearance: { fill: '#f00', strokeColor: '#00f' } },
        resolveBoardTheme(),
        tone,
      ),
    ).toMatchObject({ fill: '#f00', strokeColor: '#00f' });
  });
});

it('keeps the native design palette values synchronized with the actual theme definitions', () => {
  const document = JSON.parse(
    readFileSync(
      path.resolve(
        process.cwd(),
        '../../../workspace/文档/架构/系统架构.verd-doc.json',
      ),
      'utf8',
    ),
  );
  const block = document.text.content.content.find(
    (node: { type: string; content?: { text?: string }[] }) =>
      node.type === 'codeBlock' &&
      node.content?.[0]?.text?.includes('"neutral"') &&
      node.content?.[0]?.text?.includes('"series"'),
  );
  expect(block).toBeDefined();
  const tuple = (tone: BoardThemeTone) => [
    tone.fill,
    tone.strokeColor,
    tone.textColor,
  ];
  const expected = Object.values(ThemeColorMode).flatMap((themeColorMode) =>
    (['light', 'dark'] as const).map((appearance) => {
      const theme = resolveBoardTheme({ themeColorMode }, appearance);
      return {
        theme: themeColorMode,
        appearance,
        neutral: levels.map((level) =>
          tuple(resolveThemeRole(theme, 'neutral', level)),
        ),
        annotation: levels.map((level) =>
          tuple(resolveThemeRole(theme, 'annotation', level)),
        ),
        series: Array.from({ length: 6 }, (_, index) =>
          levels.map((level) => tuple(resolveThemeSeries(theme, index, level))),
        ),
      };
    }),
  );
  expect(JSON.parse(block.content[0].text)).toEqual(expected);
});

it('aliases semantic levels without changing legacy ramps', () => {
  const theme = resolveBoardTheme(undefined, 'light');
  for (const [level, legacy] of [
    ['container', 'subtle'],
    ['node', 'normal'],
    ['emphasis', 'strong'],
  ] as const)
    expect(resolveThemeSeries(theme, 2, level)).toBe(
      resolveThemeSeries(theme, 2, legacy),
    );
});

it('gives Classic a modern indigo/slate light and dark palette harmonized with UI chrome', () => {
  expect(themeConfig.themes.default.light).toEqual({
    background: '#f8fafc',
    surface: '#ffffff',
    header: '#eef2ff',
    text: '#0f172a',
    stroke: '#64748b',
    accent: '#4f46e5',
    grid: '#cbd5e1',
    seriesSeeds: [
      '#5b6ef5',
      '#e15b75',
      '#d98a1c',
      '#129b8a',
      '#2d7ff9',
      '#5b9e32',
    ],
  });
  expect(themeConfig.themes.default.dark).toEqual({
    background: '#16181b',
    surface: '#1f2228',
    header: '#272b34',
    text: '#e8ecf2',
    stroke: '#8f9aa8',
    accent: '#818cf8',
    grid: '#2e333d',
    seriesSeeds: [
      '#8b96ff',
      '#f47c96',
      '#f0b34c',
      '#45c7b5',
      '#6aa7ff',
      '#8cc962',
    ],
  });
});

it('keeps six distinct semantic family ordinals in every appearance', () => {
  const expected = {
    default: [
      ['#5b6ef5', '#e15b75', '#d98a1c', '#129b8a', '#2d7ff9', '#5b9e32'],
      ['#8b96ff', '#f47c96', '#f0b34c', '#45c7b5', '#6aa7ff', '#8cc962'],
    ],
    colorful: [
      ['#7c3aed', '#f43f5e', '#f59e0b', '#06b6a4', '#2563eb', '#65a30d'],
      ['#b48cff', '#ff6e8a', '#ffc642', '#34d8c4', '#60a0ff', '#9bd643'],
    ],
    soft: [
      ['#8671a3', '#bd6d7c', '#b88b4a', '#4f908a', '#567ba3', '#73945f'],
      ['#b7a2d1', '#df9aa6', '#dab47c', '#82bdb7', '#8cb0d4', '#a2bf8f'],
    ],
    retro: [
      ['#8c5e7f', '#bf5343', '#a66d29', '#387a66', '#567099', '#7d853a'],
      ['#c898b7', '#e08d7b', '#dfa968', '#7eb8a3', '#8ea9cf', '#bdbd72'],
    ],
    dark: [
      ['#736fa8', '#ba6682', '#bf8c42', '#0d9488', '#3682b8', '#609964'],
      ['#aba6db', '#e096ae', '#e3b874', '#4fd1c5', '#78bae8', '#96c998'],
    ],
  };
  for (const id of Object.values(ThemeColorMode)) {
    for (const [modeIndex, appearance] of (
      ['light', 'dark'] as const
    ).entries()) {
      const theme = resolveBoardTheme({ themeColorMode: id }, appearance);
      expect(themeConfig.themes[id][appearance].seriesSeeds).toEqual(
        expected[id][modeIndex],
      );
      for (let index = 0; index < 6; index++) {
        expect(
          resolveThemeSeries(theme, index, 'node', 'overlay').fill.slice(0, 7),
        ).toBe(expected[id][modeIndex][index]);
      }
    }
  }
});

it('retains theme accents independently from categorical primary and preserves the fill weights', () => {
  for (const id of [
    ThemeColorMode.soft,
    ThemeColorMode.retro,
    ThemeColorMode.dark,
  ]) {
    for (const appearance of ['light', 'dark'] as const) {
      const theme = resolveBoardTheme({ themeColorMode: id }, appearance);
      expect(theme.accent).toBe(themeConfig.themes[id][appearance].accent);
      expect(theme.accent).not.toBe(
        resolveThemeRole(theme, 'primary', 'node', 'overlay').fill.slice(0, 7),
      );
      expect(resolveThemeRole(theme, 'primary')).toBe(
        resolveThemeSeries(theme, 0),
      );
    }
  }
  expect(themeConfig.styleAmounts).toEqual({
    light: { container: 0.06, node: 0.13, emphasis: 0.24 },
    dark: { container: 0.1, node: 0.19, emphasis: 0.3 },
  });
  expect(themeConfig.neutralAmounts).toEqual({
    container: 0.03,
    node: 0.07,
    emphasis: 0.14,
  });
});

it('gives Soft a lighter warm canvas and more separated muted hues', () => {
  expect(themeConfig.themes.soft.light).toMatchObject({
    background: '#faf9f6',
    surface: '#ffffff',
    header: '#f1eee8',
    text: '#3c3a38',
    stroke: '#7e7973',
    accent: '#567ba3',
  });
  const lightness = (hex: string) =>
    [1, 3, 5].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16), 0);
  expect(lightness(themeConfig.themes.soft.light.background)).toBeGreaterThan(
    lightness('#f3f1ef'),
  );
  // Expand the blue/teal and purple/rose hue gaps from the former palette.
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(
      (at) => parseInt(hex.slice(at, at + 2), 16) / 255,
    );
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      delta = max - min;
    const value =
      max === r
        ? (g - b) / delta
        : max === g
          ? (b - r) / delta + 2
          : (r - g) / delta + 4;
    return (value * 60 + 360) % 360;
  };
  const distance = (a: string, b: string) => {
    const value = Math.abs(hue(a) - hue(b));
    return Math.min(value, 360 - value);
  };
  const seeds = themeConfig.themes.soft.light.seriesSeeds;
  expect(distance(seeds[3], seeds[4])).toBeGreaterThan(
    distance('#8ea5a6', '#8497a5'),
  );
  expect(distance(seeds[0], seeds[1])).toBeGreaterThan(
    distance('#a295a8', '#b09a9e'),
  );
});
