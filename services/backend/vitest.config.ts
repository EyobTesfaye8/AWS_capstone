import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'testing',
      JWT_SECRET: 'testing',
      AWS_REGION: 'testing',
      AWS_ACCESS_KEY_ID: 'testing',
      AWS_SECRET_ACCESS_KEY: 'testing',
      S3_BUCKET: 'testing',
      R2_ENDPOINT: 'testing',
      R2_ACCESS_KEY_ID: 'testing',
      R2_SECRET_ACCESS_KEY: 'testing',
      R2_BUCKET: 'testing',
      CV_SERVICE_URL: 'testing',
      CV_API_KEY: '',
      AGENT_SERVICE_URL: 'testing',
      RAG_SERVICE_URL: 'testing',
      RAG_API_KEY: '',
    },
  },
});
