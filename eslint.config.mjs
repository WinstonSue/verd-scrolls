import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import importPlugin from 'eslint-plugin-import';
import playwright from 'eslint-plugin-playwright';
import prettier from 'eslint-plugin-prettier/recommended';

export default defineConfig([
  globalIgnores([
    '**/dist/**',
    'apps/desktop/build/**',
    'apps/service/build/**',
    'apps/service/dist-e2e-*/**',
    '**/dist-electron/**',
    '**/dist-electron-dev/**',
    '**/dist-electron-e2e/**',
    '**/coverage/**',
    '**/node_modules/**',
    '**/release/**',
    'apps/desktop/release-test/**',
    '**/out-tsc/**',
    '**/dist-e2e*/**',
    '**/release-history/**',
    '**/test-results/**',
    '**/playwright-report/**',
    '.quality/**',
    '.turbo/**',
    'pnpm-lock.yaml',
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,cjs,mjs}'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['**/*.{js,cjs}'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
      import: importPlugin,
    },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      'react/prop-types': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-this-alias': 'off',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      '@typescript-eslint/no-non-null-asserted-optional-chain': 'off',
      'no-useless-escape': 'off',
      'no-case-declarations': 'off',
      'no-prototype-builtins': 'off',
      'no-loss-of-precision': 'off',
      'prefer-const': 'off',
      'no-var': 'off',
      'no-fallthrough': 'off',
      'no-empty': 'off',
      'jsx-a11y/click-events-have-key-events': 'off',
      'jsx-a11y/no-static-element-interactions': 'off',
      'jsx-a11y/label-has-associated-control': [
        'error',
        {
          controlComponents: [
            'FrameSettingsControl',
            'FrameSettingsText',
            'FramePropertyNumber',
            'FrameMindWidthInput',
          ],
        },
      ],
    },
  },
  {
    files: ['tests/web-e2e/**/*.{js,ts}'],
    ...playwright.configs['flat/recommended'],
  },
  prettier,
]);
