import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { makeOwner, newEmail, openAs, signIn } from "./helpers";

async function createGym(owner: Page, name: string, slug: string) {
  await owner.goto("/en/owner");
  await owner.getByLabel("Name").fill(name);
  await owner.getByLabel("Short address").fill(slug);
  await owner.getByRole("button", { name: "Create gym" }).click();
  await expect(owner.getByRole("article", { name })).toBeVisible();
}

test("owner creates a gym, its admin accepts the invite, and a member can't manage it", async ({ browser }) => {
  const [ownerEmail, adminEmail, memberEmail] = [newEmail("owner"), newEmail("admin"), newEmail("member")];
  const slug = `gym-${randomUUID().slice(0, 8)}`;
  const name = `Gym ${slug}`;

  const owner = await openAs(browser, ownerEmail);
  await makeOwner(ownerEmail);
  await createGym(owner, name, slug);
  const card = owner.getByRole("article", { name });
  await card.getByText("Invite an admin").click();
  await card.getByLabel("Email address").fill(adminEmail);
  await card.getByRole("button", { name: "Create invite" }).click();
  const link = await card.getByLabel("Invite link").inputValue();

  // Someone else who gets hold of the link can't use it.
  const member = await openAs(browser, memberEmail, link.replace("/invite", "/en/invite"));
  await member.getByLabel("Your name").fill("Mia");
  await member.getByRole("button", { name: "Accept invite" }).click();
  await expect(member.getByText("The invite is for another email address")).toBeVisible();

  const admin = await openAs(browser, adminEmail, link.replace("/invite", "/en/invite"));
  await admin.getByLabel("Your name").fill("Ada");
  await admin.getByRole("button", { name: "Accept invite" }).click();
  await admin.getByRole("link", { name: "Manage the gym" }).click();
  await expect(admin.getByRole("heading", { name: "Manage the gym" })).toBeVisible();
  await admin.goto(link);
  await expect(admin.getByRole("heading", { name: "This invite isn't valid" })).toBeVisible();

  // Anyone can join from the gym's page, as a member only.
  await member.goto(`/en/g/${slug}`);
  await member.getByLabel("Your name").fill("Mia");
  await member.getByRole("button", { name: "Join" }).click();
  await expect(member.getByText("Your role here: Member")).toBeVisible();
  await expect(member.getByRole("link", { name: "Manage the gym" })).toHaveCount(0);
  for (const path of [`/en/g/${slug}/admin`, "/en/owner"]) {
    expect((await member.goto(path))!.status()).toBe(404);
  }
  await admin.goto(`/en/g/${slug}/admin`);
  await expect(admin.getByText("Mia")).toBeVisible();
});

test("one person in two gyms switches between them and sees only the selected one", async ({ browser }) => {
  const ownerEmail = newEmail("owner");
  const id = randomUUID().slice(0, 8);
  const owner = await openAs(browser, ownerEmail);
  await makeOwner(ownerEmail);
  const gyms = ["north", "south"].map((side) => ({ slug: `${side}-${id}`, name: `Gym ${side} ${id}` }));

  // The owner is admin of both, and each gym has one member of its own.
  for (const gym of gyms) {
    await createGym(owner, gym.name, gym.slug);
    const card = owner.getByRole("article", { name: gym.name });
    await card.getByText("Invite an admin").click();
    await card.getByLabel("Email address").fill(ownerEmail);
    await card.getByRole("button", { name: "Create invite" }).click();
    await owner.goto(await card.getByLabel("Invite link").inputValue());
    await owner.getByLabel(/Your name|Tu nombre/).fill("Olga");
    await owner.getByRole("button", { name: /Accept|Aceptar/ }).click();
    await expect(owner.getByText("Olga")).toBeVisible();

    const member = await openAs(browser, newEmail("member"), `/en/g/${gym.slug}`);
    await member.getByLabel("Your name").fill(`Member of ${gym.slug}`);
    await member.getByRole("button", { name: "Join" }).click();
    await expect(member.getByText("Your role here: Member")).toBeVisible();
  }

  await owner.goto(`/en/g/${gyms[0]!.slug}`);
  for (const [current, other] of [[gyms[0]!, gyms[1]!], [gyms[1]!, gyms[0]!]] as const) {
    await expect(owner.getByRole("heading", { level: 1, name: current.name })).toBeVisible();
    await owner.getByRole("link", { name: "Manage the gym" }).click();
    await expect(owner.getByText(`Member of ${current.slug}`)).toBeVisible();
    await expect(owner.getByText(other.slug)).toHaveCount(0);
    await owner.getByRole("link", { name: current.name }).click();
    await owner.getByRole("navigation", { name: "Switch gym" }).getByRole("link", { name: other.name }).click();
  }
});

test("signs in with a code in the chosen language, rejects a wrong one, and signs out", async ({ page }) => {
  const email = newEmail("ana");
  await page.goto("/es");
  await page.getByRole("link", { name: "Entrar" }).click();
  expect((await signIn(page, email)).Subject).toBe("Tu código de Classpot");
  await expect(page.getByRole("heading", { name: "Tus gimnasios" })).toBeVisible();
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/es$/);
  await page.goto("/en/gyms");
  await expect(page).toHaveURL(/\/en\/login/);

  await page.waitForTimeout(1000); // one code per second per address
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Code sent").fill("000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("The code is wrong or has expired.")).toBeVisible();
  await expect(page.getByLabel("Code sent")).toHaveValue("000000");

  // The language now follows the last sign-in.
  await page.goto("/en/login");
  await page.waitForTimeout(1000);
  await signIn(page, email);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await page.goto("/en/login");
  await page.waitForTimeout(1000);
  expect((await signIn(page, email)).Subject).toBe("Your Classpot code");
});
