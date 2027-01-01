import { expect, test } from "@playwright/test";
import { addOneOffClass, createGymWith, getAccessToken, newEmail, openAs } from "./helpers";

// Far enough ahead to always be in the future, in winter and in summer.
const day = `${new Date().getFullYear() + 1}-07-10`;

test("admin adds a class, a member books and cancels, and the spot is free again", async ({ browser }) => {
  const [adminEmail, memberEmail, otherEmail] = [newEmail("admin"), newEmail("mia"), newEmail("leo")];
  const admin = await openAs(browser, adminEmail);
  const member = await openAs(browser, memberEmail);
  const other = await openAs(browser, otherEmail);
  const slug = await createGymWith([
    { email: adminEmail, name: "Ada", role: "admin" },
    { email: memberEmail, name: "Mia", role: "member" },
    { email: otherEmail, name: "Leo", role: "member" },
  ]);

  await addOneOffClass(admin, slug, "Yoga", `${day}T18:00`, 1);
  const managed = admin.getByRole("article", { name: "Yoga" });
  await expect(managed).toContainText("18:00");
  await expect(admin.getByRole("heading", { name: "July 10" })).toBeVisible();

  await member.goto(`/en/g/${slug}?week=${day}`);
  await other.goto(`/en/g/${slug}?week=${day}`);
  const [mine, theirs] = [member, other].map((page) => page.getByRole("article", { name: "Yoga" })) as [
    ReturnType<typeof member.getByRole>,
    ReturnType<typeof member.getByRole>,
  ];
  await expect(mine).toContainText("1 spot left");
  await mine.getByRole("button", { name: "Book" }).click();
  await expect(mine).toContainText("You're booked");

  // Leo's page still shows the spot, but booking it is refused.
  await theirs.getByRole("button", { name: "Book" }).click();
  await expect(theirs).toContainText("Full");

  await admin.reload();
  await expect(managed).toContainText("1 of 1 spots taken");
  await expect(managed).toContainText("Mia");

  await mine.getByRole("button", { name: "Cancel booking" }).click();
  await expect(mine).toContainText("1 spot left");
  await other.reload();
  await theirs.getByRole("button", { name: "Book" }).click();
  await expect(theirs).toContainText("You're booked");

  // The admin adds a spot, Mia takes it, and the class can't shrink again.
  await managed.getByText("Change this date").click();
  await managed.getByLabel("Spots").fill("2");
  await managed.getByRole("button", { name: "Save changes" }).click();
  await expect(managed).toContainText("1 of 2 spots taken");
  await member.reload();
  await mine.getByRole("button", { name: "Book" }).click();
  await expect(mine).toContainText("You're booked");
  await managed.getByLabel("Spots").fill("1");
  await managed.getByRole("button", { name: "Save changes" }).click();
  await expect(managed.getByRole("alert")).toContainText("More people are booked than that");

  expect((await member.goto(`/en/g/${slug}/admin/classes`))!.status()).toBe(404);
});

test("an app can list, book and cancel through the API", async ({ browser, request }) => {
  const [adminEmail, memberEmail] = [newEmail("admin"), newEmail("mia")];
  const admin = await openAs(browser, adminEmail);
  const headers = { Authorization: `Bearer ${await getAccessToken(memberEmail)}` };
  const slug = await createGymWith([
    { email: adminEmail, name: "Ada", role: "admin" },
    { email: memberEmail, name: "Mia", role: "member" },
  ]);
  await addOneOffClass(admin, slug, "Spin", `${day}T18:00`, 5);
  await expect(admin.getByRole("article", { name: "Spin" })).toBeVisible();

  const classes = `/api/v1/gyms/${slug}/sessions`;
  const list = async () => (await request.get(`${classes}?from=${day}&to=${day}`, { headers })).json();
  const { timeZone, sessions } = await list();
  expect(timeZone).toBe("Atlantic/Canary");
  expect(sessions).toMatchObject([{ classType: "Spin", cancelled: false, capacity: 5, booked: 0, myBookingId: null }]);

  const bookings = `/api/v1/sessions/${sessions[0].id}/bookings`;
  const booked = await request.post(bookings, { headers });
  expect(booked.status()).toBe(201);
  const { id } = await booked.json();
  expect((await list()).sessions).toMatchObject([{ booked: 1, myBookingId: id }]);

  const { plans } = await (await request.get(`/api/v1/gyms/${slug}/plans`, { headers })).json();
  expect(plans).toMatchObject([{ name: "Unlimited", kind: "unlimited", remaining: null }]);

  const again = await request.post(bookings, { headers });
  expect([again.status(), await again.json()]).toEqual([409, { error: "already_booked" }]);
  expect((await list()).sessions).toMatchObject([{ myBookingUsedCredit: false }]);
  expect((await request.delete(`/api/v1/bookings/${id}`, { headers })).status()).toBe(200);
  expect((await list()).sessions).toMatchObject([{ booked: 0, myBookingId: null }]);

  // Without dates, it covers the next seven days.
  expect(await (await request.get(classes, { headers })).json()).toMatchObject({ sessions: [] });
  expect((await request.get(`${classes}?from=nonsense`, { headers })).status()).toBe(400);
  expect((await request.post("/api/v1/sessions/nonsense/bookings", { headers })).status()).toBe(400);
  expect((await request.get("/api/v1/gyms/not-my-gym/sessions", { headers })).status()).toBe(404);
  // A browser session alone is not enough, and neither is a made-up token.
  expect((await admin.request.get(`/api/v1/gyms/${slug}/sessions`)).status()).toBe(401);
  expect((await request.post(bookings, { headers: { Authorization: "Bearer nonsense" } })).status()).toBe(401);
});
