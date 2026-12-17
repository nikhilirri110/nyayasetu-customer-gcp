// ESLint flat config (ESLint 9). Next's own presets, then a ruleset tuned so
// lint is useful from day one: rules that catch real bugs are errors; style,
// unused code and the React Compiler advisories are warnings, so an existing
// file does not fail CI for its style. Tighten a rule from "warn" to "error"
// once its warnings are fixed.
//
// The engine, voice, browser and agent-worker packages keep their own
// toolchains; they are linted for the same bug rules (async misuse included,
// launch review H-5 / L-1) but not for React rules.
const Module = require('module');
const fs = require('fs');
const path = require('path');

// The app builds with TypeScript 7, which has no JavaScript API, and
// typescript-eslint (inside eslint-config-next) refuses to load with it. The
// parser only needs TypeScript to read syntax, so inside this ESLint process
// point `typescript` at the 5.x copy the engine, voice or browser package
// installs (CI installs the engine's). Remove this once typescript-eslint
// supports TS 7, or once a TS 6 side-by-side alias is added to package.json.
const ts5 = ['engine', 'voice', 'browser']
  .map((d) => path.join(__dirname, d, 'node_modules', 'typescript'))
  .find((dir) => {
    try { return Number(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version.split('.')[0]) < 7; } catch { return false; }
  });
if (!ts5) throw new Error('eslint: needs a TypeScript 5 or 6 install for typescript-eslint; run `npm ci --prefix engine` first.');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'typescript' || request.startsWith('typescript/')) request = ts5 + request.slice('typescript'.length);
  return resolve.call(this, request, ...rest);
};

const nextVitals = require('eslint-config-next/core-web-vitals');
const nextTs = require('eslint-config-next/typescript');

const asArray = (c) => (Array.isArray(c) ? c : [c]);

module.exports = [
  {
    ignores: [
      '**/.next/**', 'out/**', '**/dist/**', '**/build/**', '**/node_modules/**', 'coverage/**',
      'public/**', 'next-env.d.ts', '**/*.min.js', 'infra/v5/pocketbase/pb_data/**',
      // PocketBase JS hooks and migrations run in PocketBase's own JS engine (globals like migrate, $app).
      'infra/v5/pocketbase/pb_hooks/**', 'infra/v5/pocketbase/pb_migrations/**', 'pocketbase/pb_hooks/**', 'pocketbase/pb_migrations/**',
      'agent-worker/**', 'demo/**', 'docs/**', '**/*.cjs',
    ],
  },
  ...asArray(nextVitals),
  ...asArray(nextTs),
  {
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      // Real bugs: errors.
      'react-hooks/rules-of-hooks': 'error',
      'no-unsafe-finally': 'error',
      'no-dupe-keys': 'error',
      'no-self-assign': 'error',
      'no-unreachable': 'error',
      'no-constant-binary-expression': 'error',
      'no-cond-assign': ['error', 'except-parens'],
      'no-sparse-arrays': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-async-promise-executor': 'error',
      '@typescript-eslint/no-misused-new': 'error',

      // Style and tidiness: warnings.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-unused-expressions': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-require-imports': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-this-alias': 'warn',
      'prefer-const': 'warn',
      'react/no-unescaped-entities': 'warn',
      'react/display-name': 'warn',
      'react/jsx-key': 'warn',
      '@next/next/no-img-element': 'warn',
      '@next/next/no-html-link-for-pages': 'warn',
      'import/no-anonymous-default-export': 'warn',
      'jsx-a11y/alt-text': 'warn',
      'react-hooks/exhaustive-deps': 'warn',
      // React Compiler advisories (eslint-plugin-react-hooks 7): useful, but
      // thousands of hits in code written before them.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/use-memo': 'warn',
      'react-hooks/incompatible-library': 'warn',
      'react-hooks/globals': 'warn',
      'react-hooks/error-boundaries': 'warn',
      'react-hooks/set-state-in-render': 'warn',
      'react-hooks/unsupported-syntax': 'warn',
      'react-hooks/config': 'warn',
      'react-hooks/gating': 'warn',
    },
  },
  {
    // Server-side packages: no React. Plain Node scripts may use require().
    files: ['engine/**/*.{js,mjs,ts}', 'voice/**/*.{js,mjs,ts}', 'browser/**/*.{js,mjs,ts}', 'scripts/**/*.{js,mjs,ts}', '**/*.mjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@next/next/no-assign-module-variable': 'off',
    },
  },
];
