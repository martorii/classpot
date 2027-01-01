import { expect, test } from "@playwright/test";
import { connect, createSession } from "../tests/db/helpers";
import { createGymWith, newEmail, openAs } from "./helpers";

const mailbox = "http://127.0.0.1:54324/api/v1";

test("a member waits for a full class, is told when a spot opens, and claims it after a warning", async ({
  browser,
  request,
}) => {
  const [holderEmail, waiterEmail] = [newEmail("mia"), newEmail("leo")];
  const holder = await openAs(browser, holderEmail);
  const waiter = await openAs(browser, waiterEmail);
  const slug = await createGymWith(
    [
      { email: holderEmail, name: "Mia", role: "member" },
      { email: waiterEmail, name: "Leo", role: "member" },
    ],
    { plans: false },
  );
  const db = await connect();
  const { rows: gyms } = await db.query("select id from public.gyms where slug = $1", [slug]);
  // Soon enough that cancelling is already too late to get the class back.
  await createSession(db, gyms[0].id, { capacity: 1, startsIn: "2 hours" });
  const { rows } = await db.query(
    "select (starts_at at time zone 'Atlantic/Canary')::date::text as day from public.class_sessions where gym_id = $1",
    [gyms[0].id],
  );
  // A pack, so that the late warning applies.
  await db.query(
    `with product as (
       insert into public.products (gym_id, kind, name, classes, valid_days) values ($1, 'pack', 'Pack', 5, 90)
       returning id
     ), held as (
       insert into public.entitlements (gym_id, profile_id, product_id, starts_on, ends_on)
       select p.gym_id, p.id, product.id, current_date - 1, current_date + 89
       from product, public.gym_profiles p where p.gym_id = $1 returning id
     )
     insert into public.credit_periods (gym_id, entitlement_id, starts_on, ends_on)
     select $1, id, current_date - 1, current_date + 89 from held`,
    [gyms[0].id],
  );
  await db.query(
    `insert into public.credit_entries (gym_id, period_id, amount, reason)
     select gym_id, id, 5, 'added' from public.credit_periods where gym_id = $1`,
    [gyms[0].id],
  );
  await db.end();

  const path = `/en/g/${slug}?week=${rows[0].day}`;
  const yoga = (page: typeof holder) => page.getByRole("article", { name: "Yoga" });
  await holder.goto(path);
  await yoga(holder).getByRole("button", { name: "Book" }).click();
  await expect(yoga(holder)).toContainText("You're booked");

  await waiter.goto(path);
  await expect(yoga(waiter)).toContainText("Full");
  await yoga(waiter).getByRole("button", { name: "Join waitlist" }).click();
  await expect(yoga(waiter)).toContainText("You're on the waitlist");

  await yoga(holder).getByRole("button", { name: "Cancel booking" }).click();
  await yoga(holder).getByRole("button", { name: "Yes, continue" }).click();
  await expect(yoga(holder)).toContainText("1 spot left");

  const sent = await request.post("/api/internal/send-alerts", {
    headers: { Authorization: `Bearer ${process.env.ALERTS_SECRET}` },
  });
  expect(sent.status()).toBe(200);
  const query = encodeURIComponent(`to:${waiterEmail} subject:opened`);
  const found = async () => (await (await request.get(`${mailbox}/search?query=${query}`)).json()).messages;
  await expect.poll(async () => (await found()).length).toBe(1);

  await waiter.reload();
  await expect(yoga(waiter)).toContainText("If you book and then cancel, you lose the class.");
  await yoga(waiter).getByRole("button", { name: "Book" }).click();
  await expect(yoga(waiter)).toContainText("You're booked");
  await expect(yoga(waiter)).not.toContainText("waitlist");
});
