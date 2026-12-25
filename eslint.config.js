import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['**/dist/**', '**/dist-bench/**', '**/node_modules/**', '**/target/**', '**/*.html', 'studio/src/moves_prev.js'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser, ...globals.node, THREE: 'readonly' } },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-sparse-arrays': 'off',
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-restricted-imports': ['error', { patterns: [{ group: ['three/examples/*'], message: 'Import three.js addons from three/addons/... (three is pinned in package.json).' }] }],
      'no-restricted-syntax': ['error', {
        selector: "MemberExpression[computed=true][property.type='Literal'][property.raw=/^[1-9][0-9]*$/][object.property.name=/^(bones|joints)$/]",
        message: 'Address bones by name (contract/athlete.contract.json), never by index.',
      }, {
        selector: "CallExpression[callee.property.name='update']:matches([callee.object.name=/mixer$/i], [callee.object.property.name=/mixer$/i])",
        message: 'Run the mixer through mixClean (raid/src/clippose.js) so procedural layers cannot pile up on still clips.',
      }],
    },
  },
  { files: ['raid/src/clippose.js'], rules: { 'no-restricted-syntax': 'off' } },
  {
    files: ['**/*.ba.js'],
    languageOptions: { globals: { ba: 'readonly', bpy: 'readonly', D: 'readonly', C: 'readonly', params: 'readonly', fs: 'readonly', bulk: 'readonly' } },
  },
  {
    files: ['raid/src/phoneplay.mjs', 'raid/src/hand.mjs', 'raidlab/labplay.mjs', 'studio/bakerun.mjs'],
    languageOptions: { globals: { KB: 'readonly', LAB: 'readonly', WB: 'readonly' } },
  },
];
