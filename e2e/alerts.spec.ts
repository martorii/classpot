import { expect, test } from "@playwright/test";
import { connect, createSession } from "../tests/db/helpers";
import { createGymWith, newEmail, openAs } from "./helpers";

const mailbox = "http://127.0.0.1:54324/api/v1";

/** A gym with one member and a class in two days. */
async function gymWithClass(email: string) {
  const slug = await createGymWith([{ email, name: "Mia", role: "member" }]);
  const db = await connect();
  const { rows } = await db.query("select id from public.gyms where slug = $1", [slug]);
  await createSession(db, rows[0].id, { capacity: 5, startsIn: "2 days" });
  await db.query("update public.class_sessions set starts_at = date_trunc('week', now()) + interval '6 days 23 hours' where gym_id = $1 and now() < date_trunc('week', now()) + interval '6 days 22 hours'", [rows[0].id]);
  await db.end();
  return slug;
}

test("a booking is confirmed by email, once, in the member's language", async ({ browser, request }) => {
  const email = newEmail("mia");
  const member = await openAs(browser, email);
  const slug = await gymWithClass(email);

  // Switching language is remembered for emails.
  await member.goto(`/en/g/${slug}`);
  await member.getByRole("link", { name: "Español" }).click();
  await expect(member.getByRole("button", { name: "Reservar" })).toBeVisible();
  const language = async () => {
    const db = await connect();
    const { rows } = await db.query("select raw_user_meta_data ->> 'locale' as locale from auth.users where email = $1", [email]);
    await db.end();
    return rows[0].locale;
  };
  await expect.poll(language).toBe("es");
  await member.getByRole("button", { name: "Reservar" }).click();
  await expect(member.getByText("Tienes plaza")).toBeVisible();

  const send = (secret: string) =>
    request.post("/api/internal/send-alerts", { headers: { Authorization: `Bearer ${secret}` } });
  expect((await send("wrong")).status()).toBe(401);
  expect((await send(process.env.ALERTS_SECRET!)).status()).toBe(200);
  expect((await send(process.env.ALERTS_SECRET!)).status()).toBe(200);

  const query = encodeURIComponent(`to:${email} subject:confirmada`);
  const found = async () => (await (await request.get(`${mailbox}/search?query=${query}`)).json()).messages;
  await expect.poll(async () => (await found()).length).toBe(1);
  const message = await (await request.get(`${mailbox}/message/${(await found())[0].ID}`)).json();
  expect(message.Subject).toBe(`${slug}: Reserva confirmada`);
  expect(message.Text).toContain("Yoga");
  expect(message.Text).toContain(`/es/g/${slug}`);
});

test("a member turns phone alerts on, sees one arrive, and signing out turns them off", async ({ browser }) => {
  const email = newEmail("leo");
  const member = await openAs(browser, email);
  const slug = await gymWithClass(email);
  const context = member.context();
  await context.grantPermissions(["notifications"]);
  // The test browser can't reach a real push service, so its answer is made up.
  const endpoint = `https://fcm.googleapis.com/fcm/send/${email}`;
  await context.addInitScript((endpoint) => {
    let subscription: object | null = null;
    const fake = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }),
      unsubscribe: async () => ((subscription = null), true),
    };
    PushManager.prototype.getSubscription = async () => subscription as PushSubscription | null;
    PushManager.prototype.subscribe = async () => (subscription = fake) as unknown as PushSubscription;
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
  }, endpoint);
  const saved = async () => {
    const db = await connect();
    const { rows } = await db.query("select 1 from public.push_subscriptions where endpoint = $1", [endpoint]);
    await db.end();
    return rows.length;
  };

  await member.goto(`/en/g/${slug}`);
  await member.getByRole("button", { name: "Turn on phone alerts" }).click();
  await expect(member.getByText("Phone alerts are on for this device.")).toBeVisible();
  expect(await saved()).toBe(1);

  // Note what the service worker asks the browser to show. Whether the browser then shows it
  // depends on the machine, so that is checked by hand on real phones.
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(() => {
    const scope = self as unknown as { registration: ServiceWorkerRegistration; shown: string[] };
    scope.shown = [];
    scope.registration.showNotification = async (title, options) => void scope.shown.push(`${title} / ${options?.body}`);
  });

  // Hand the service worker a push, as the push service would.
  const cdp = await context.newCDPSession(member);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => registrations.push(...event.registrations));
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrations.length).toBeGreaterThan(0);
  const { registrationId, scopeURL } = registrations[0]!;
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(scopeURL).origin,
    registrationId,
    data: JSON.stringify({ title: "Box: Class cancelled", body: "Yoga", url: "/en/gyms", tag: "t" }),
  });
  await expect
    .poll(() => worker.evaluate(() => (self as unknown as { shown: string[] }).shown))
    .toEqual(["Box: Class cancelled / Yoga"]);

  await member.getByRole("button", { name: "Sign out" }).click();
  await expect(member.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await saved()).toBe(0);
});
