import { expect, test } from "@playwright/test";

test("health check reaches the database", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ database: "ok" });
});
