import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { connect } from "../tests/db/helpers";

const mailbox = "http://127.0.0.1:54324/api/v1";

export const newEmail = (name: string) => `${name}-${randomUUID().slice(0, 8)}@example.com`;

async function emailsFor(address: string): Promise<{ ID: string }[]> {
  const query = encodeURIComponent(`to:${address}`);
  return (await (await fetch(`${mailbox}/search?query=${query}`)).json()).messages;
}

/** The newest email for this address in the local mailbox, once more than "seen" have arrived. */
async function newEmailFor(address: string, seen: number): Promise<{ Subject: string; Text: string }> {
  let id = "";
  await expect(async () => {
    const messages = await emailsFor(address);
    expect(messages.length).toBeGreaterThan(seen);
    id = messages[0]!.ID;
  }).toPass({ timeout: 10_000 });
  return (await fetch(`${mailbox}/message/${id}`)).json();
}

/** Signs in on the sign-in page that is already open. Returns the email that carried the code. */
export async function signIn(page: Page, email: string) {
  const seen = (await emailsFor(email)).length;
  await page.getByLabel(/Email address|Correo electrónico/).fill(email);
  await page.getByRole("button", { name: /Continue|Continuar/ }).click();
  const code = page.getByLabel(/Code sent|Código enviado/);
  await expect(code).toBeVisible();
  const message = await newEmailFor(email, seen);
  await code.fill(message.Text.match(/\b\d{6}\b/)![0]);
  await page.getByRole("button", { name: /Continue|Continuar/ }).click();
  await expect(page.getByRole("button", { name: /Sign out|Salir/ })).toBeVisible();
  return message;
}

/** A separate browser session, signed in as a new visitor at the given path. */
export async function openAs(browser: Browser, email: string, path = "/en/gyms"): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(path);
  const signInLink = page.getByRole("link", { name: /^Sign in/ });
  if (await signInLink.isVisible()) await signInLink.click();
  await signIn(page, email);
  return page;
}

export async function makeOwner(email: string) {
  const db = await connect();
  await db.query("insert into public.platform_owners select id from auth.users where email = $1", [email]);
  await db.end();
}

/**
 * Creates a gym and adds people who have already signed in. Skips the invites, which gyms.spec.ts covers.
 * Everyone gets an unlimited plan, unless "plans" is false.
 */
export async function createGymWith(people: { email: string; name: string; role: "member" | "instructor" | "admin" }[], { plans = true } = {}) {
  const slug = `gym-${randomUUID().slice(0, 8)}`;
  const db = await connect();
  await db.query("insert into public.gyms (slug, name, time_zone) values ($1, $1, 'Atlantic/Canary')", [slug]);
  for (const { email, name, role } of people) {
    await db.query(
      `insert into public.gym_profiles (gym_id, user_id, role, name)
       select gyms.id, users.id, $3, $4 from public.gyms, auth.users where slug = $1 and email = $2`,
      [slug, email, role, name],
    );
  }
  if (plans) {
    await db.query(
      `with product as (
         insert into public.products (gym_id, kind, name) select id, 'unlimited', 'Unlimited' from public.gyms where slug = $1
         returning id, gym_id
       )
       insert into public.entitlements (gym_id, profile_id, product_id, starts_on)
       select p.gym_id, p.id, product.id, '2020-01-01' from product join public.gym_profiles p on p.gym_id = product.gym_id`,
      [slug],
    );
  }
  await db.end();
  return slug;
}

/** What a native app would do: trade an emailed code for an access token. */
export async function getAccessToken(email: string): Promise<string> {
  const auth = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!).auth;
  const seen = (await emailsFor(email)).length;
  await auth.signInWithOtp({ email });
  const token = (await newEmailFor(email, seen)).Text.match(/\b\d{6}\b/)![0];
  const { data, error } = await auth.verifyOtp({ email, token, type: "email" });
  if (error) throw error;
  return data.session!.access_token;
}

/** Adds a one-off class from the admin's classes page, and opens its week. */
export async function addOneOffClass(admin: Page, slug: string, name: string, startsAt: string, spots: number) {
  await admin.goto(`/en/g/${slug}/admin/classes`);
  const form = admin.locator("details", { hasText: "Add a one-off class" });
  await form.locator("summary").click();
  await form.getByLabel("Class type").fill(name);
  await form.getByLabel("Date and time").fill(startsAt);
  await form.getByLabel("Spots").fill(String(spots));
  await form.getByRole("button", { name: "Add class" }).click();
  await form.getByRole("link", { name: "See that week" }).click();
}
