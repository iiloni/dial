import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      DIAL_TEST_POSTGRES: process.env.DIAL_DB_TESTS === '1' ? (process.env.DATABASE_URL ?? '') : '',
      // The stack's Electric, which follows that database.
      DIAL_TEST_ELECTRIC: process.env.DIAL_DB_TESTS === '1' ? (process.env.ELECTRIC_URL ?? '') : '',
      DIAL_TEST_ELECTRIC_SECRET: process.env.ELECTRIC_SECRET ?? '',
      DATABASE_URL: 'postgres://dial:dial@localhost:5432/dial_test',
      ELECTRIC_URL: 'http://localhost:3001',
      ELECTRIC_SECRET: 'test-electric-secret',
      BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret',
      BETTER_AUTH_URL: 'http://localhost:3000',
    },
  },
});
