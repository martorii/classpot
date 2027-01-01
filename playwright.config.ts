import { defineConfig, devices } from "@playwright/test";

// The same settings the app uses.
process.loadEnvFile(".env.local");

const port = 3100;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${port}` },
  // Tests run against the production build, so run `pnpm build` first.
  webServer: { command: `pnpm start --port ${port}`, port, reuseExistingServer: false },
});
