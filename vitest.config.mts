import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/*.test.ts"] } },
      // Needs the local database: `pnpm db:start`. One file at a time, because some tests
      // save data that others would see.
      { extends: true, test: { name: "db", include: ["tests/db/*.test.ts"], fileParallelism: false } },
    ],
  },
});
