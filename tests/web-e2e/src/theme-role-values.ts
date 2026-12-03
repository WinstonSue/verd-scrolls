import type { Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type Tone = { fill: string; strokeColor: string; textColor: string };
type PaletteCatalog = {
  tones: Record<string, Tone>;
  canvases: Record<string, string>;
  edgeStrokes: Record<string, string>;
};
let values: Promise<PaletteCatalog> | undefined;
const customValues = new Map<string, Promise<Record<string, Tone>>>();

async function loadWorkspaceRuntime() {
  // Keep the repository's ESM validation runtime out of Playwright's CommonJS transform.
  const nativeImport = new Function('url', 'return import(url)') as (
    url: string,
  ) => Promise<any>;
  const { withWorkspaceRuntime } = await nativeImport(
    pathToFileURL(path.resolve(__dirname, '../../../scripts/workspace.mjs'))
      .href,
  );
  return withWorkspaceRuntime;
}

const keys = [
  'neutral',
  'primary',
  'secondary',
  'tertiary',
  'annotation',
  0,
  1,
  2,
  3,
  4,
  5,
] as const;

function collectTones(core: any, boardBackground?: string): PaletteCatalog {
  const tones: Record<string, Tone> = {};
  const canvases: Record<string, string> = {};
  const edgeStrokes: Record<string, string> = {};
  for (const id of Object.values(core.ThemeColorMode))
    for (const mode of ['light', 'dark']) {
      const theme = core.resolveBoardTheme(
        boardBackground
          ? {
              themeColorMode: id,
              backgroundMode: 'custom',
              boardBackground,
            }
          : { themeColorMode: id },
        mode,
      );
      canvases[`${id}/${mode}`] = theme.canvas;
      edgeStrokes[`${id}/${mode}`] = core.readableThemeStroke(
        theme.canvas,
        theme.canvas,
        theme.stroke,
      );
      for (const key of keys)
        for (const emphasis of ['subtle', 'normal', 'strong'])
          for (const paint of ['overlay', 'opaque'])
            tones[`${id}/${mode}/${key}/${emphasis}/${paint}`] =
              typeof key === 'number'
                ? core.resolveThemeSeries(theme, key, emphasis, paint)
                : core.resolveThemeRole(theme, key, emphasis, paint);
    }
  return { tones, canvases, edgeStrokes };
}

const themePalettes = () =>
  (values ??= (async () => {
    const withWorkspaceRuntime = await loadWorkspaceRuntime();
    return withWorkspaceRuntime(({ core }: any) => collectTones(core));
  })());

/** Load the source palette once; this also works against a production browser build. */
export async function roleTone(
  _page: Page,
  themeId: string,
  appearance: 'light' | 'dark',
  role: string | number = 'primary',
  level: string = 'normal',
  fillMode: 'overlay' | 'opaque' = 'opaque',
  boardBackground?: string,
): Promise<Tone> {
  if (boardBackground) {
    let custom = customValues.get(boardBackground);
    if (!custom) {
      custom = (async () => {
        const withWorkspaceRuntime = await loadWorkspaceRuntime();
        return withWorkspaceRuntime(
          ({ core }: any) => collectTones(core, boardBackground).tones,
        );
      })();
      customValues.set(boardBackground, custom);
    }
    return (await custom)[
      `${themeId}/${appearance}/${role}/${level}/${fillMode}`
    ];
  }
  return (await themePalettes()).tones[
    `${themeId}/${appearance}/${role}/${level}/${fillMode}`
  ];
}

export async function themeCanvas(
  _page: Page,
  themeId: string,
  appearance: 'light' | 'dark',
): Promise<string> {
  return (await themePalettes()).canvases[`${themeId}/${appearance}`];
}

export async function themeEdgeStroke(
  themeId: string,
  appearance: 'light' | 'dark',
): Promise<string> {
  return (await themePalettes()).edgeStrokes[`${themeId}/${appearance}`];
}
