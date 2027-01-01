import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { beforeEach, describe, expect, it } from "vitest";
import { sendDueAlerts, type AlertTransports, type DueAlert } from "@/core/alerts";
import type { Database } from "@/lib/database.types";
import {
  addMember,
  allAtOnce,
  connect,
  createGym,
  createPerson,
  createSession,
  inTransaction,
  queryAs,
  saveAs,
  withSavedGym,
  type GymFixture,
} from "./helpers";

const status = JSON.parse(execSync("pnpm --silent supabase status -o json", { encoding: "utf8" }));
const service = createClient<Database>(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

const join = "select public.join_waitlist($1)";
const leave = "select public.leave_waitlist($1)";
const book = "select public.book_session($1) as id";
const cancel = "select public.cancel_booking($1)";

beforeEach(async () => {
  // The sender takes whatever is due, so nothing may be left over from elsewhere.
  const db = await connect();
  await db.query("delete from public.alerts");
  await db.end();
});

/** The "spot opened" alerts that the sender would send now. */
async function spotAlerts(): Promise<DueAlert[]> {
  const sent: DueAlert[] = [];
  const transports: AlertTransports = {
    write: () => ({ title: "t", body: "b", url: "u" }),
    push: async () => "sent",
    email: async (_, __, alert) => void sent.push(alert),
  };
  const result = await sendDueAlerts(service, transports);
  if (!result.ok) throw new Error(result.error);
  return sent.filter(({ kind }) => kind === "spot");
}

const emailsOf = async (db: Client, people: string[]): Promise<string[]> =>
  (await db.query("select email from auth.users where id = any ($1) order by email", [people])).rows.map(
    ({ email }) => email,
  );

const alerted = async () => (await spotAlerts()).map(({ email }) => email).sort();

const waiting = async (db: Client, session: string): Promise<string[]> =>
  (
    await db.query(
      `select p.user_id from public.waitlist_entries w join public.gym_profiles p on p.id = w.profile_id
       where w.session_id = $1`,
      [session],
    )
  ).rows
    .map(({ user_id }) => user_id)
    .sort();

interface Full {
  session: string;
  /** Has the only spot. */
  holder: string;
  booking: string;
  /** On the waitlist. */
  waiters: string[];
}

/** A class with one spot, taken, and some people waiting for it. */
async function fullClass(db: Client, gym: GymFixture, { waiters = 2, startsIn = "3 days" } = {}): Promise<Full> {
  const session = await createSession(db, gym.id, { capacity: 1, startsIn });
  const holder = await addMember(db, gym.id);
  const booking = (await saveAs(db, holder, book, [session])).rows[0].id;
  const people: string[] = [];
  for (let i = 0; i < waiters; i++) {
    const person = await addMember(db, gym.id);
    await saveAs(db, person, join, [session]);
    people.push(person);
  }
  await db.query("delete from public.alerts");
  return { session, holder, booking, waiters: people.sort() };
}

/** A member who holds a pack with this many credits, and nothing else. */
async function addPackMember(db: Client, gym: GymFixture, credits: number): Promise<string> {
  const person = await addMember(db, gym.id, { plan: false });
  const { rows } = await saveAs(
    db,
    gym.admin,
    `select public.assign_product(
       (select id from public.gym_profiles where user_id = $1 and gym_id = $2),
       (select id from public.products where gym_id = $2 and kind = 'pack'), current_date, null) as id`,
    [person, gym.id],
  );
  await saveAs(db, gym.admin, "select public.adjust_credits($1, $2)", [rows[0].id, credits - 5]);
  return person;
}

const creditsOf = async (db: Client, userId: string) =>
  (
    await db.query(
      `select sum(c.balance)::int as balance, count(e.id) filter (where e.reason = 'used')::int as used
       from public.credit_periods c
       join public.entitlements held on held.id = c.entitlement_id
       join public.gym_profiles p on p.id = held.profile_id
       left join public.credit_entries e on e.period_id = c.id and e.reason = 'used'
       where p.user_id = $1`,
      [userId],
    )
  ).rows[0];

describe("joining", () => {
  it("needs a plan or credit", () =>
    withSavedGym(async (db, gym) => {
      const { session } = await fullClass(db, gym, { waiters: 0 });
      const withoutPlan = await addMember(db, gym.id, { plan: false });
      await expect(saveAs(db, withoutPlan, join, [session])).rejects.toThrow("no_plan");
      const withoutCredit = await addPackMember(db, gym, 1);
      await saveAs(db, withoutCredit, book, [await createSession(db, gym.id, { capacity: 5 })]);
      await expect(saveAs(db, withoutCredit, join, [session])).rejects.toThrow("no_credits");
      expect(await waiting(db, session)).toEqual([]);
    }));

  it("uses no credit, and joining twice changes nothing", () =>
    withSavedGym(async (db, gym) => {
      const { session } = await fullClass(db, gym, { waiters: 0 });
      const person = await addPackMember(db, gym, 2);
      await saveAs(db, person, join, [session]);
      await saveAs(db, person, join, [session]);
      expect(await waiting(db, session)).toEqual([person]);
      expect(await creditsOf(db, person)).toEqual({ balance: 2, used: 0 });
    }));

  it("is only for full classes, for people who haven't booked them", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder } = await fullClass(db, gym, { waiters: 0 });
      const person = await addMember(db, gym.id);
      await expect(saveAs(db, holder, join, [session])).rejects.toThrow("already_booked");
      const open = await createSession(db, gym.id, { capacity: 5 });
      await expect(saveAs(db, person, join, [open])).rejects.toThrow("spot_available");
      await expect(saveAs(db, await createPerson(db), join, [session])).rejects.toThrow("session_not_found");
      await expect(saveAs(db, null, join, [session])).rejects.toMatchObject({ code: "42501" });
    }));

  it("can be undone by leaving, which only removes the person's own place", () =>
    withSavedGym(async (db, gym) => {
      const { session, booking, holder, waiters } = await fullClass(db, gym);
      const [first, second] = waiters as [string, string];
      await saveAs(db, first, leave, [session]);
      expect(await waiting(db, session)).toEqual([second]);
      await saveAs(db, holder, cancel, [booking]);
      expect(await alerted()).toEqual(await emailsOf(db, [second]));
    }));

  it("shows in the person's own timetable only", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder, waiters } = await fullClass(db, gym, { waiters: 1 });
      const onWaitlist = async (person: string) =>
        (
          await saveAs(
            db,
            person,
            "select on_waitlist from public.list_sessions($1, current_date, current_date + 7) where id = $2",
            [gym.id, session],
          )
        ).rows[0].on_waitlist;
      expect(await onWaitlist(waiters[0]!)).toBe(true);
      expect(await onWaitlist(holder)).toBe(false);
    }));
});

describe("when a spot opens", () => {
  it("alerts everyone waiting, after a cancellation and again after the next one", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder, booking, waiters } = await fullClass(db, gym, { waiters: 3 });
      await saveAs(db, holder, cancel, [booking]);
      expect(await alerted()).toEqual(await emailsOf(db, waiters));
      expect(await alerted()).toEqual([]);

      // Someone who never joined the waitlist takes it, and gives it up again.
      const outsider = await addMember(db, gym.id);
      const taken = (await saveAs(db, outsider, book, [session])).rows[0].id;
      await saveAs(db, outsider, cancel, [taken]);
      expect(await alerted()).toEqual(await emailsOf(db, waiters));
      expect(await waiting(db, session)).toEqual(waiters);
    }));

  it("alerts after a late cancellation too", () =>
    withSavedGym(async (db, gym) => {
      const { holder, booking, waiters } = await fullClass(db, gym, { startsIn: "1 hour" });
      await saveAs(db, holder, "select public.cancel_booking($1, true)", [booking]);
      expect(await alerted()).toEqual(await emailsOf(db, waiters));
    }));

  it("alerts when the admin adds spots", () =>
    withSavedGym(async (db, gym) => {
      const { session, waiters } = await fullClass(db, gym);
      await saveAs(db, gym.admin, "select public.update_session($1, 'Yoga', null, '2100-05-01 18:00', 60, 2)", [session]);
      const spots = await spotAlerts();
      expect(spots.map(({ email }) => email).sort()).toEqual(await emailsOf(db, waiters));
    }));

  it("says nothing if the spot has gone by the time the alert would be sent", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder, booking } = await fullClass(db, gym);
      await saveAs(db, holder, cancel, [booking]);
      await saveAs(db, await addMember(db, gym.id), book, [session]);
      expect(await alerted()).toEqual([]);
    }));

  it("says nothing about a spot in a class that the gym cancels", () =>
    withSavedGym(async (db, gym) => {
      const { session } = await fullClass(db, gym);
      await saveAs(db, gym.admin, "select public.cancel_session($1, true)", [session]);
      const { rows } = await db.query("select 1 from public.alerts where kind = 'spot'");
      expect(rows).toEqual([]);
    }));

  it("calls the sender as soon as the change is saved", () =>
    inTransaction(async (db) => {
      // The database calls the app, so that alerts don't wait for the job that runs each minute.
      await db.query("delete from vault.secrets where name in ('alerts_url', 'alerts_secret')");
      await db.query("select vault.create_secret('http://127.0.0.1:9/send', 'alerts_url')");
      await db.query("select vault.create_secret('test', 'alerts_secret')");
      const gym = await createGym(db);
      await queryAs(db, gym.admin, "select public.update_session($1, 'Yoga', null, '2100-05-01 18:00', 60, 1)", [
        gym.session,
      ]);
      await queryAs(db, await addMember(db, gym.id), join, [gym.session]);
      await db.query("delete from public.alerts");
      const calls = async () => (await db.query("select count(*)::int as n from net.http_request_queue")).rows[0].n;
      const before = await calls();
      await queryAs(db, gym.member, cancel, [gym.booking]);
      // Deferred until the change is saved. This runs it now.
      await db.query("set constraints all immediate");
      expect(await calls()).toBe(before + 1);
    }));
});

describe("claiming the spot", () => {
  it("goes to one of 20 people who try at once, and the rest lose nothing", () =>
    withSavedGym(async (db, gym) => {
      const session = await createSession(db, gym.id, { capacity: 1 });
      const holder = await addMember(db, gym.id);
      const booking = (await saveAs(db, holder, book, [session])).rows[0].id;
      const people: string[] = [];
      for (let i = 0; i < 20; i++) {
        const person = await addPackMember(db, gym, 3);
        await saveAs(db, person, join, [session]);
        people.push(person);
      }
      await saveAs(db, holder, cancel, [booking]);

      const results = await allAtOnce(people.map((as) => ({ as, sql: book, values: [session] })));
      expect(results.filter((result) => result === "ok")).toHaveLength(1);
      expect(results.filter((result) => result === "session_full")).toHaveLength(19);

      const winner = people[results.indexOf("ok")]!;
      const losers = people.filter((person) => person !== winner).sort();
      expect(await waiting(db, session)).toEqual(losers);
      expect(await creditsOf(db, winner)).toEqual({ balance: 2, used: 1 });
      for (const loser of losers) expect(await creditsOf(db, loser)).toEqual({ balance: 3, used: 0 });
    }));

  it("keeps the waitlist and the class consistent when joins and a cancellation arrive together", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder, booking } = await fullClass(db, gym, { waiters: 0 });
      const people: string[] = [];
      for (let i = 0; i < 10; i++) people.push(await addMember(db, gym.id));
      const results = await allAtOnce([
        ...people.map((as) => ({ as, sql: join, values: [session] })),
        { as: holder, sql: cancel, values: [booking] },
      ]);
      // Whoever got in before the cancellation is alerted. Whoever came after can just book.
      expect(results.at(-1)).toBe("ok");
      expect(results.filter((result) => result !== "ok" && result !== "spot_available")).toEqual([]);
      expect(await alerted()).toEqual(await emailsOf(db, await waiting(db, session)));
    }));
});

describe("once the class starts", () => {
  it("closes the waitlist", () =>
    withSavedGym(async (db, gym) => {
      const { session, holder, booking, waiters } = await fullClass(db, gym);
      await saveAs(db, holder, cancel, [booking]);
      await db.query("update public.class_sessions set starts_at = now() - interval '1 minute' where id = $1", [
        session,
      ]);
      expect(await alerted()).toEqual([]);
      await expect(saveAs(db, waiters[0]!, book, [session])).rejects.toThrow("session_past");
      await expect(saveAs(db, await addMember(db, gym.id), join, [session])).rejects.toThrow("session_past");
    }));
});
