import type { BoardAppearance, ThemeColorMode } from './theme';

export interface ThemeBaseConfig {
  readonly background: string;
  readonly surface: string;
  readonly header: string;
  readonly text: string;
  readonly stroke: string;
  /** Theme accent is independent of the first categorical family. */
  readonly accent: string;
  readonly grid?: string;
  readonly seriesSeeds: ThemeSeriesSeeds;
}

type ThemeSeriesSeeds = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
];
interface ThemeConfigEntry {
  readonly light: ThemeBaseConfig;
  readonly dark: ThemeBaseConfig;
  readonly nativeAppearance: BoardAppearance;
  readonly legacy: {
    readonly boardBackground: string;
    readonly textColor: string;
    readonly historicBackground: string;
  };
}

export const themeStyleLevels = ['container', 'node', 'emphasis'] as const;
export const themeLevelAliases = {
  container: 'subtle',
  node: 'normal',
  emphasis: 'strong',
} as const;
type StyleAmounts = Readonly<Record<(typeof themeStyleLevels)[number], number>>;
const legacyText = '#333333';

/** Color data only. Names remain in i18n; presentation derives all paint. */
export const themeConfig = {
  // Purple, red/rose, yellow/ochre, teal, blue, grass/olive in every theme.
  styleColors: [
    'series-1',
    'series-2',
    'series-3',
    'series-4',
    'series-5',
    'series-6',
  ],
  styleAmounts: {
    light: { container: 0.06, node: 0.13, emphasis: 0.24 },
    dark: { container: 0.1, node: 0.19, emphasis: 0.3 },
  } satisfies Record<BoardAppearance, StyleAmounts>,
  neutralAmounts: {
    container: 0.03,
    node: 0.07,
    emphasis: 0.14,
  } satisfies StyleAmounts,
  appearance: {
    light: { grid: '#cbd5e1', note: '#fef9c3', annotationSeed: '#c9971a' },
    dark: { grid: '#323741', note: '#3b3218', annotationSeed: '#d6b24c' },
  },
  readability: {
    dark: '#0f172a',
    light: '#ffffff',
    maximumContrastDark: '#000000',
  },
  legacy: {
    defaultText: legacyText,
    canvas: '#f8fafc',
    frameStroke: '#cbd5e1',
    nodeStroke: '#64748b',
  },
  themes: {
    default: {
      light: {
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
      },
      dark: {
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
      },
      nativeAppearance: 'light',
      legacy: {
        boardBackground: '#ffffff',
        textColor: legacyText,
        historicBackground: '#f8fafc',
      },
    },
    colorful: {
      light: {
        background: '#ffffff',
        surface: '#ffffff',
        header: '#f5f3ff',
        text: '#111827',
        stroke: '#64748b',
        accent: '#7c3aed',
        grid: '#d4d9e2',
        seriesSeeds: [
          '#7c3aed',
          '#f43f5e',
          '#f59e0b',
          '#06b6a4',
          '#2563eb',
          '#65a30d',
        ],
      },
      dark: {
        background: '#141519',
        surface: '#1d1f26',
        header: '#272936',
        text: '#edf0f5',
        stroke: '#949eae',
        accent: '#a78bfa',
        grid: '#2c303b',
        seriesSeeds: [
          '#b48cff',
          '#ff6e8a',
          '#ffc642',
          '#34d8c4',
          '#60a0ff',
          '#9bd643',
        ],
      },
      nativeAppearance: 'light',
      legacy: {
        boardBackground: '#ffffff',
        textColor: legacyText,
        historicBackground: '#f8fafc',
      },
    },
    soft: {
      light: {
        background: '#faf9f6',
        surface: '#ffffff',
        header: '#f1eee8',
        text: '#3c3a38',
        stroke: '#7e7973',
        accent: '#567ba3',
        grid: '#d9d4cb',
        seriesSeeds: [
          '#8671a3',
          '#bd6d7c',
          '#b88b4a',
          '#4f908a',
          '#567ba3',
          '#73945f',
        ],
      },
      dark: {
        background: '#1c1b19',
        surface: '#252421',
        header: '#302e2a',
        text: '#eae6df',
        stroke: '#9e9890',
        accent: '#8cb0d4',
        grid: '#35322d',
        seriesSeeds: [
          '#b7a2d1',
          '#df9aa6',
          '#dab47c',
          '#82bdb7',
          '#8cb0d4',
          '#a2bf8f',
        ],
      },
      nativeAppearance: 'light',
      legacy: {
        boardBackground: '#f5f5f5',
        textColor: legacyText,
        historicBackground: '#f8fafc',
      },
    },
    retro: {
      light: {
        background: '#f7f4e9',
        surface: '#fffdf6',
        header: '#ede7d5',
        text: '#3f3529',
        stroke: '#7f694f',
        accent: '#9a582e',
        grid: '#d8cfb8',
        seriesSeeds: [
          '#8c5e7f',
          '#bf5343',
          '#a66d29',
          '#387a66',
          '#567099',
          '#7d853a',
        ],
      },
      dark: {
        background: '#22201d',
        surface: '#2d2a25',
        header: '#39352e',
        text: '#ede4d5',
        stroke: '#ad9f8c',
        accent: '#dfa968',
        grid: '#3d3932',
        seriesSeeds: [
          '#c898b7',
          '#e08d7b',
          '#dfa968',
          '#7eb8a3',
          '#8ea9cf',
          '#bdbd72',
        ],
      },
      nativeAppearance: 'light',
      legacy: {
        boardBackground: '#f9f8ed',
        textColor: legacyText,
        historicBackground: '#f8fafc',
      },
    },
    dark: {
      light: {
        background: '#f2f8f9',
        surface: '#ffffff',
        header: '#e3f1f3',
        text: '#1b353b',
        stroke: '#557880',
        accent: '#0d9488',
        grid: '#c4dadf',
        seriesSeeds: [
          '#736fa8',
          '#ba6682',
          '#bf8c42',
          '#0d9488',
          '#3682b8',
          '#609964',
        ],
      },
      dark: {
        background: '#151a1a',
        surface: '#1d2526',
        header: '#263133',
        text: '#e3eff0',
        stroke: '#8ca5a8',
        accent: '#4fd1c5',
        grid: '#2b383a',
        seriesSeeds: [
          '#aba6db',
          '#e096ae',
          '#e3b874',
          '#4fd1c5',
          '#78bae8',
          '#96c998',
        ],
      },
      nativeAppearance: 'dark',
      legacy: {
        boardBackground: '#141414',
        textColor: '#FFFFFF',
        historicBackground: '#141414',
      },
    },
  } satisfies Record<ThemeColorMode, ThemeConfigEntry>,
} as const;
