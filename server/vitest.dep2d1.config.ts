import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/dep2d1_remediation.unit.test.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://unused_unit_only@127.0.0.1:5432/unused_dep2d1_unit',
      BCRYPT_ROUNDS: '4',
      CORS_ORIGINS: 'http://localhost:5173',
      UPLOAD_DIR: 'uploads-test',
      NODERED_INGEST_SECRET: 'dep2d1-synthetic-nodered-secret-01',
    },
  },
});
