import { expect, test } from "@playwright/test";

test("opens in Spanish and switches to English", async ({ page }) => {
  await page.goto("/es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reservas de clases, sin complicaciones");

  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Class bookings made simple");
});

for (const [language, path] of [["es-ES", "/es"], ["en-GB", "/en"], ["fr-FR", "/es"]] as const) {
  test(`sends a ${language} browser to ${path}`, async ({ browser }) => {
    const context = await browser.newContext({ locale: language });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await context.close();
  });
}
