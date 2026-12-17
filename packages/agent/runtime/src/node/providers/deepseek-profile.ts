import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseDocument } from 'yaml';

type Mapping = Record<string, unknown>;
function object(value: unknown): Mapping {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('DSH_INVALID_PROFILE');
  return value as Mapping;
}
function pick(value: unknown, keys: string[]) {
  const record = object(value);
  return Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(record, key))
      .map((key) => [key, record[key]]),
  );
}

// Never load the desktop plugin stack or copy credentials into a CLI patch.
function desktopModel(source: string) {
  const doc = parseDocument(source);
  if (doc.errors.length) throw new Error('DSH_INVALID_PROFILE');
  const entries: unknown = doc.toJS({ maxAliasCount: 0 });
  if (entries == null) return;
  if (!Array.isArray(entries)) throw new Error('DSH_INVALID_PROFILE');
  const plugins = entries.map(object).reverse();
  function config(id: string) {
    const entry = plugins.find((item) => item['id'] === id);
    return entry && entry['disabled'] !== true
      ? object(entry['config'] ?? {})
      : undefined;
  }
  const selected = config('agent-default-model');
  if (!selected) return;
  const { provider, model } = selected;
  if (
    typeof provider !== 'string' ||
    !provider.trim() ||
    typeof model !== 'string' ||
    !model.trim()
  )
    throw new Error('DSH_INVALID_PROFILE');
  const routes = object(config('llm-pi-ai')?.['providers'] ?? {});
  const route = Object.hasOwn(routes, provider)
    ? pick(routes[provider], [
        'displayName',
        'api',
        'baseURL',
        'apiKeyEnv',
        'defaultInput',
        'models',
      ])
    : undefined;
  if (route?.['models'] !== undefined) {
    if (!Array.isArray(route['models'])) throw new Error('DSH_INVALID_PROFILE');
    route['models'] = route['models']
      .filter((item) => object(item)['id'] === model)
      .map((item) =>
        pick(item, [
          'id',
          'name',
          'contextWindow',
          'input',
          'maxTokens',
          'reasoning',
        ]),
      );
  }
  return { provider, model, route };
}

export async function harnessModelPatch(override?: string) {
  let selected: ReturnType<typeof desktopModel>;
  if (override)
    selected = {
      provider: 'deepseek-official',
      model: override,
      route: undefined,
    };
  else {
    const home = process.env['DSH_HOME'] || path.join(os.homedir(), '.dsh');
    if (!path.isAbsolute(home)) throw new Error('DSH_INVALID_PROFILE');
    try {
      const source = await fs.readFile(
        path.join(home, 'profiles', 'desktop', 'cordis.patch.yml'),
        'utf8',
      );
      selected = desktopModel(source);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw new Error('DSH_INVALID_PROFILE');
    }
  }
  if (!selected) return;
  const { provider, model, route } = selected;
  return [
    { id: 'agent-default-model', config: { provider, model } },
    ...(route
      ? [{ id: 'llm-pi-ai', config: { providers: { [provider]: route } } }]
      : []),
    { id: 'credentials', disabled: false },
  ];
}
