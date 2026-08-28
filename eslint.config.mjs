/** תצורת ESLint (flat config). הרצה: npm run lint */
const browserGlobals = {
  window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly',
  console: 'readonly', chrome: 'readonly', globalThis: 'readonly', module: 'writable',
  Node: 'readonly', MutationObserver: 'readonly', requestAnimationFrame: 'readonly',
  getComputedStyle: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly',
  importScripts: 'readonly', URL: 'readonly', Buffer: 'readonly', process: 'readonly',
};

export default [
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'script',
      globals: browserGlobals,
    },
    rules: {
      'no-unused-vars': ['error', { args: 'after-used' }],
      'no-undef': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
      'no-implicit-globals': 'off',
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { sourceType: 'module' },
  },
];
