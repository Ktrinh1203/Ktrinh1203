import { defineConfig } from 'vitest/config';

const isolatedUrl = process.env.PHASE5C_ISOLATED_DATABASE_URL?.trim() ?? '';
if (!isolatedUrl) {
  throw new Error(
    'PHASE5C_ISOLATED_DATABASE_URL must be set to run isolated Phase 5C PostgreSQL specs.',
  );
}

let dbName = '';
try {
  const parsed = new URL(isolatedUrl);
  dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
} catch {
  throw new Error(
    `INVALID_PHASE5C_ISOLATED_DATABASE_URL: Unable to parse URL "${isolatedUrl}"`,
  );
}

if (!dbName || dbName === 'pbl4_web' || dbName === 'pbl4_web_test') {
  throw new Error(
    `FORBIDDEN_ISOLATED_DATABASE: PHASE5C_ISOLATED_DATABASE_URL must target an isolated database (neither "pbl4_web" nor "pbl4_web_test"), received "${dbName || '<empty>'}"`,
  );
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      DATABASE_URL: isolatedUrl,
      NODE_ENV: 'test',
      BCRYPT_ROUNDS: '4',
      CORS_ORIGINS: 'http://localhost:5173',
      UPLOAD_DIR: 'uploads-test',
    },
  },
});
