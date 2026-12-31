import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "next-env.d.ts", "playwright-report/**", "test-results/**", "supabase/.temp/**"]),
  {
    // Business rules must not depend on screens, so native apps can reuse them.
    files: ["src/core/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["@/app/*", "next", "next/*", "react", "react-dom", "next-intl"] }],
    },
  },
]);
