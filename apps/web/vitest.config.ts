import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const testUrl = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/tuesday_test";

export default defineConfig({
  // fileURLToPath, not .pathname: a space in the checkout path would stay URL-encoded and break "@/" imports.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    env: {
      TEST_DATABASE_URL: testUrl,
      DATABASE_URL: testUrl,
      TUESDAY_E2E: "1",
      BETTER_AUTH_URL: "http://localhost:3000",
      BETTER_AUTH_SECRET: "vitest-only-secret-0123456789abcdef",
    },
    testTimeout: 20_000,
  },
});
