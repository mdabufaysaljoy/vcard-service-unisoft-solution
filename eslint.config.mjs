import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import next from 'eslint-config-next/core-web-vitals';
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/.next-verify/**',
      '**/next-env.d.ts',
      '**/node_modules/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  {
    files: ['infra/mongo/*.js'],
    languageOptions: {
      globals: {
        rs: 'readonly',
        db: 'readonly',
        sleep: 'readonly',
        Mongo: 'readonly',
      },
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...next,
  {
    files: ['infra/mongo/release-*.js'],
    // mongosh executes these administrative scripts as CommonJS.
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    settings: { next: { rootDir: 'apps/web/' } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
    },
  },
);
