import { defineConfig } from "vitest/config";

const testUrl = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/tuesday_test";
// Vitest's `test.env` reaches test workers but not globalSetup, which runs in this process.
process.env.TEST_DATABASE_URL = testUrl;

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    env: { TEST_DATABASE_URL: testUrl, DATABASE_URL: testUrl, BETTER_AUTH_SECRET: "test-only-secret-0123456789-abcdefghij" },
    testTimeout: 20_000,
  },
});
