import { createLibViteConfig } from '../../../scripts/lib-vite';

export default {
  ...createLibViteConfig({
    dirname: __dirname,
    name: 'markdown-to-text',
    entry: 'src/index.ts',
    cacheDir: '../../../node_modules/.vite/packages/markdown-to-text',
    // Bundle the ESM-only parser for CommonJS consumers of the editor.
  }),
  // The shared package runs in browsers and in the headless Agent. Use the
  // portable decoder instead of the browser export that needs a DOM.
  resolve: { conditions: ['module', 'development|production'] },
};
