import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/dep4c_hardware_infra.unit.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://unused_unit_only@127.0.0.1:5432/unused_dep4c_unit',
      BCRYPT_ROUNDS: '4',
      CORS_ORIGINS: 'http://localhost:5173',
      UPLOAD_DIR: 'uploads-test',
      NODERED_INGEST_SECRET: 'dep4c-synthetic-nodered-secret-01',
    },
  },
});
