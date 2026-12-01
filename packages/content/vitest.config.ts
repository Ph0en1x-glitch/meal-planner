import { defineConfig } from "vitest/config";

// Plain tests only: no database. test/sql.test.ts needs Postgres and runs via vitest.db.config.ts.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], exclude: ["test/sql.test.ts", "**/node_modules/**"] },
});
