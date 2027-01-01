import { expect, test } from "@playwright/test";
import { addOneOffClass, createGymWith, newEmail, openAs } from "./helpers";

test("admin gives a pack, and a member spends its only credit, gets it back, and loses it by cancelling late", async ({ browser }) => {
  const [adminEmail, memberEmail] = [newEmail("admin"), newEmail("mia")];
  const admin = await openAs(browser, adminEmail);
  const member = await openAs(browser, memberEmail);
  const slug = await createGymWith(
    [
      { email: adminEmail, name: "Ada", role: "admin" },
      { email: memberEmail, name: "Mia", role: "member" },
    ],
    { plans: false },
  );
  // Less than 7 days away, which is the longest deadline.
  const soon = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await addOneOffClass(admin, slug, "Yoga", `${soon}T18:00`, 5);
  await addOneOffClass(admin, slug, "Spin", `${soon}T19:00`, 5);

  await member.goto(`/en/g/${slug}?week=${soon}`);
  const [yoga, spin] = ["Yoga", "Spin"].map((name) => member.getByRole("article", { name })) as [
    ReturnType<typeof member.getByRole>,
    ReturnType<typeof member.getByRole>,
  ];
  await expect(member.getByText("You don't have a plan.")).toBeVisible();
  await yoga.getByRole("button", { name: "Book" }).click();
  await expect(yoga.getByRole("alert")).toContainText("You don't have a plan for this class");

  // Staff need no plan.
  await admin.goto(`/en/g/${slug}?week=${soon}`);
  await admin.getByRole("article", { name: "Yoga" }).getByRole("button", { name: "Book" }).click();
  await expect(admin.getByRole("article", { name: "Yoga" })).toContainText("You're booked");

  await admin.goto(`/en/g/${slug}/admin/plans`);
  const form = admin.locator("details", { hasText: "Add a pack" });
  await form.locator("summary").click();
  await form.getByLabel("Name").fill("Trial");
  await form.getByLabel("Number of classes").fill("1");
  await form.getByLabel("Days it lasts").fill("30");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(admin.getByRole("article", { name: "Trial" })).toContainText("Pack of 1 class · Lasts 30 days");

  await admin.goto(`/en/g/${slug}/admin`);
  await admin.getByRole("link", { name: "Mia" }).click();
  await admin.getByLabel("Plan or pack").selectOption("Trial");
  await admin.getByRole("button", { name: "Give a plan or pack" }).click();
  const held = admin.getByRole("article", { name: "Trial" });
  await expect(held).toContainText("1 class left");

  await member.reload();
  const mine = member.getByRole("article", { name: "Trial" });
  await yoga.getByRole("button", { name: "Book" }).click();
  await expect(mine).toContainText("0 classes left");
  await spin.getByRole("button", { name: "Book" }).click();
  await expect(spin.getByRole("alert")).toContainText("You have no classes left");
  await yoga.getByRole("button", { name: "Cancel booking" }).click();
  await expect(mine).toContainText("1 class left");

  // The gym sets a deadline that has already passed, so cancelling now loses the class.
  await yoga.getByRole("button", { name: "Book" }).click();
  await expect(yoga).toContainText("to get your class back");
  await admin.goto(`/en/g/${slug}/admin`);
  await admin.getByLabel("Hours before the class").fill("168");
  await admin.getByRole("button", { name: "Save" }).click();
  await admin.reload();
  await expect(admin.getByLabel("Hours before the class")).toHaveValue("168");
  // The open page still shows the old deadline, so the member is warned before anything happens.
  await yoga.getByRole("button", { name: "Cancel booking" }).click();
  await expect(yoga.getByRole("alert")).toContainText("you will lose this class");
  await expect(yoga).toContainText("It's too late to get your class back");
  await yoga.getByRole("button", { name: "Yes, continue" }).click();
  await expect(yoga.getByRole("button", { name: "Book" })).toBeVisible();
  await expect(mine).toContainText("0 classes left");

  await admin.getByRole("link", { name: "Mia" }).click();
  await expect(admin.getByRole("listitem")).toContainText([
    /Cancelled too late: Yoga.*-1/,
    /Cancelled booking: Yoga.*\+1/,
    /Booking: Yoga.*-1/,
    /Added.*\+1/,
  ]);
  await held.getByText("Change").click();
  await held.getByRole("button", { name: "End now" }).click();
  await expect(admin.getByText("No plans.")).toBeVisible();
  await spin.getByRole("button", { name: "Book" }).click();
  await expect(spin.getByRole("alert")).toContainText("You don't have a plan for this class");
});
