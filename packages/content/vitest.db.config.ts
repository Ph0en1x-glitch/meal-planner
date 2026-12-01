import { defineConfig } from "vitest/config";

// Database tests: the backend's local PG16 harness (shim plus all supabase/migrations) as globalSetup.
export default defineConfig({
  test: {
    include: ["test/sql.test.ts"],
    globalSetup: "../backend/test/pg.ts",
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
