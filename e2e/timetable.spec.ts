import { expect, test } from "@playwright/test";
import { createGymWith, newEmail, openAs } from "./helpers";

/** A day next week, which is always in the future. Weekday 1 is Monday. */
function nextWeek(weekday: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + 7 + weekday - 1);
  return date.toISOString().slice(0, 10);
}

test("admin runs a weekly class: changes one date, changes them all, and stops it", async ({ browser }) => {
  const [adminEmail, memberEmail] = [newEmail("admin"), newEmail("mia")];
  const admin = await openAs(browser, adminEmail);
  const member = await openAs(browser, memberEmail);
  const slug = await createGymWith([
    { email: adminEmail, name: "Ada", role: "admin" },
    { email: memberEmail, name: "Mia", role: "member" },
  ]);
  const monday = nextWeek(1);

  await admin.goto(`/en/g/${slug}/admin/classes?week=${monday}`);
  const form = admin.locator("details", { hasText: "Add a weekly class" });
  await form.locator("summary").click();
  await form.getByLabel("Class type").fill("Spinning");
  await form.getByLabel("Instructor").selectOption("Ada");
  await form.getByLabel("Spots").fill("10");
  await form.getByLabel("Monday").check();
  await form.getByLabel("Wednesday").check();
  await form.getByLabel("Time").fill("18:00");
  await form.getByLabel("Starts on").fill(monday);
  await form.getByRole("button", { name: "Add class" }).click();

  const weekly = admin.locator("section", { has: admin.getByRole("heading", { name: "Weekly classes" }) });
  const timetable = admin.locator("section", { has: admin.getByRole("heading", { name: "Timetable" }) });
  await expect(weekly.getByRole("article")).toContainText("Monday and Wednesday at 18:00");
  const dates = timetable.getByRole("article", { name: "Spinning" });
  await expect(dates).toHaveCount(2);
  await expect(dates.first()).toContainText("with Ada");

  // Move Wednesday's class to 19:30. Monday's stays.
  await dates.last().getByText("Change this date").click();
  await dates.last().getByLabel("Date and time").fill(`${nextWeek(3)}T19:30`);
  await dates.last().getByRole("button", { name: "Save changes" }).click();
  await expect(dates.last()).toContainText("19:30");
  await expect(dates.first()).toContainText("18:00");

  await member.goto(`/en/g/${slug}?week=${monday}`);
  const mine = member.getByRole("article", { name: "Spinning" });
  await mine.first().getByRole("button", { name: "Book" }).click();
  await expect(mine.first()).toContainText("You're booked");

  // Changing every date leaves the one changed by hand alone.
  await weekly.getByText("Change", { exact: true }).click();
  await weekly.getByLabel("Spots").fill("12");
  await weekly.getByRole("button", { name: "Save changes" }).click();
  await expect(dates.first()).toContainText("1 of 12 spots taken");
  await expect(dates.last()).toContainText("0 of 10 spots taken");

  // Stopping it warns about Mia's booking first, and changes nothing until confirmed.
  await weekly.getByRole("button", { name: "Stop weekly class" }).click();
  await expect(weekly.getByRole("alert")).toContainText("1 booking will be cancelled");
  await member.reload();
  await expect(mine.first()).toContainText("You're booked");
  await weekly.getByRole("button", { name: "Yes, continue" }).click();
  await expect(weekly).toContainText("There are no weekly classes yet");

  await member.reload();
  await expect(member.getByText("You're booked")).toHaveCount(0);
  await expect(mine.first()).toContainText("Cancelled");
});
