import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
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
