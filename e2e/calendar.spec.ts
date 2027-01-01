import { expect, test } from "@playwright/test";
import { addOneOffClass, createGymWith, getAccessToken, newEmail, openAs } from "./helpers";

const day = `${new Date().getFullYear() + 1}-07-10`;

test("a member gets a calendar link that follows their bookings, and can reset it", async ({ browser, request }) => {
  const [adminEmail, memberEmail] = [newEmail("admin"), newEmail("mia")];
  const admin = await openAs(browser, adminEmail);
  const member = await openAs(browser, memberEmail);
  const slug = await createGymWith([
    { email: adminEmail, name: "Ada", role: "admin" },
    { email: memberEmail, name: "Mia", role: "member" },
  ]);
  await addOneOffClass(admin, slug, "Yoga", `${day}T18:00`, 5);
  await expect(admin.getByRole("article", { name: "Yoga" })).toBeVisible();

  await member.goto(`/en/g/${slug}?week=${day}`);
  await member.getByRole("article", { name: "Yoga" }).getByRole("button", { name: "Book" }).click();
  await expect(member.getByRole("article", { name: "Yoga" })).toContainText("You're booked");

  const calendar = member.getByRole("region", { name: "Calendar" });
  await calendar.getByRole("button", { name: "Get my calendar link" }).click();
  const url = await calendar.getByLabel("Your calendar link").inputValue();
  await expect(calendar.getByRole("link", { name: "Add to Apple Calendar or Outlook" })).toHaveAttribute(
    "href",
    url.replace(/^http:/, "webcal:"),
  );

  // "request" isn't signed in, like a calendar app.
  const feed = await request.get(url);
  expect(feed.headers()["content-type"]).toContain("text/calendar");
  // 18:00 in the Canary Islands in summer.
  expect(await feed.text()).toContain(`DTSTART:${day.replaceAll("-", "")}T170000Z`);

  await calendar.getByRole("button", { name: "Reset link" }).click();
  await expect(calendar.getByLabel("Your calendar link")).not.toHaveValue(url);
  expect((await request.get(url)).status()).toBe(404);
  const current = await calendar.getByLabel("Your calendar link").inputValue();
  expect((await request.get(current)).status()).toBe(200);

  // The same through the API, for apps.
  const headers = { Authorization: `Bearer ${await getAccessToken(memberEmail)}` };
  expect(await (await request.get("/api/v1/calendar", { headers })).json()).toEqual({ url: current });
  const replaced = await request.post("/api/v1/calendar", { headers });
  expect(replaced.status()).toBe(201);
  expect((await request.get(current)).status()).toBe(404);
  expect((await request.get((await replaced.json()).url)).status()).toBe(200);
  expect((await request.get("/api/v1/calendar")).status()).toBe(401);
});
