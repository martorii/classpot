import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { beforeEach, describe, expect, it } from "vitest";
import { sendDueAlerts, type AlertTransports, type DueAlert, type PushSubscriptionData } from "@/core/alerts";
import type { Database } from "@/lib/database.types";
import { addMember, connect, inTransaction, queryAs as queryInTransaction, withSavedGym, type GymFixture } from "./helpers";

const status = JSON.parse(execSync("pnpm --silent supabase status -o json", { encoding: "utf8" }));
const service = createClient<Database>(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });

/** Like queryAs, and saves the change so that the sender can see it. */
async function queryAs(db: Client, userId: string | null, sql: string, values: unknown[] = []) {
  await db.query("begin");
  try {
    const result = await queryInTransaction(db, userId, sql, values);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

beforeEach(async () => {
  // The sender takes whatever is due, so nothing may be left over from elsewhere.
  const db = await connect();
  await db.query("delete from public.alerts");
  await db.end();
});

/** Stands in for the push services and the email provider, and notes what they were given. */
function fakeTransports(behaviour: { push?: "sent" | "gone" | "failed"; emailFails?: boolean } = {}) {
  const emails: DueAlert[] = [];
  const pushes: (DueAlert & { to: string })[] = [];
  const transports: AlertTransports = {
    write: () => ({ title: "t", body: "b", url: "u" }),
    push: async (to, _, alert) => {
      pushes.push({ ...alert, to: to.endpoint });
      return behaviour.push ?? "sent";
    },
    email: async (_, __, alert) => {
      if (behaviour.emailFails) throw new Error("The provider is down");
      emails.push(alert);
    },
  };
  return { transports, emails, pushes };
}

async function send(behaviour?: Parameters<typeof fakeTransports>[0]) {
  const fake = fakeTransports(behaviour);
  const result = await sendDueAlerts(service, fake.transports);
  if (!result.ok) throw new Error(result.error);
  return { ...fake, ...result.data };
}

const emailOf = async (db: Client, userId: string): Promise<string> =>
  (await db.query("select email from auth.users where id = $1", [userId])).rows[0].email;

const speak = (db: Client, userId: string, locale: string) =>
  db.query("update auth.users set raw_user_meta_data = jsonb_build_object('locale', $2::text) where id = $1", [
    userId,
    locale,
  ]);

const book = async (db: Client, person: string, session: string): Promise<string> =>
  (await queryAs(db, person, "select public.book_session($1) as id", [session])).rows[0].id;

const admin = (db: Client, gym: GymFixture, sql: string, values: unknown[]) => queryAs(db, gym.admin, sql, values);

/** A class some days ahead, without bookings. */
async function addClass(db: Client, gym: GymFixture, startsIn = "3 days"): Promise<string> {
  const { rows } = await db.query(
    `insert into public.class_sessions (gym_id, class_type_id, starts_at, duration_minutes, capacity)
     values ($1, $2, now() + $3::interval, 60, 10) returning id`,
    [gym.id, gym.classType, startsIn],
  );
  return rows[0].id;
}

/** Runs with a saved gym, and a member who has no alerts waiting yet. */
const withMember = (run: (db: Client, gym: GymFixture, member: string, email: string) => Promise<void>) =>
  withSavedGym(async (db, gym) => {
    const member = await addMember(db, gym.id);
    await db.query("delete from public.alerts");
    await run(db, gym, member, await emailOf(db, member));
  });

const pending = async (db: Client) =>
  (await db.query("select kind from public.alerts where sent_at is null and dropped_at is null")).rows.length;

/** As if the waiting time had passed. */
const wait = (db: Client) => db.query("update public.alerts set next_attempt_at = now() where sent_at is null");

const subscribe = (db: Client, userId: string, run = queryAs) => {
  const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
  return run(db, userId, "select public.save_push_subscription($1, $2, $3)", [
    endpoint,
    "B".repeat(87),
    "a".repeat(22),
  ]).then(() => endpoint);
};

describe("what is sent", () => {
  it("confirms a booking once, in the member's language", () =>
    withMember(async (db, gym, member, email) => {
      await speak(db, member, "en");
      await book(db, member, await addClass(db, gym));

      // Two senders at the same moment, and a third afterwards.
      const runs = [...(await Promise.all([send(), send()])), await send()];
      const emails = runs.flatMap((run) => run.emails);
      expect(emails).toHaveLength(1);
      expect(emails[0]).toMatchObject({
        kind: "booked",
        email,
        locale: "en",
        gymSlug: gym.slug,
        timeZone: "Europe/Madrid",
        classes: [{ name: "Yoga" }],
      });
    }));

  it("uses Spanish for someone whose language isn't known", () =>
    withMember(async (db, gym, member) => {
      await book(db, member, await addClass(db, gym));
      expect((await send()).emails[0]!.locale).toBe("es");
    }));

  it("tells people when their class moves or changes instructor, but not about other edits", () =>
    withMember(async (db, gym, member) => {
      const session = await addClass(db, gym);
      await book(db, member, session);
      await send();
      const update = (time: string, capacity: number) =>
        admin(db, gym, "select public.update_session($1, 'Yoga', null, $2, 60, $3)", [session, time, capacity]);
      await update("2100-05-01 18:00", 10);
      expect((await send()).emails).toMatchObject([{ kind: "changed", classes: [{ name: "Yoga" }] }]);
      await update("2100-05-01 18:00", 12);
      expect((await send()).emails).toEqual([]);
    }));

  it("sends one message for all the dates that a change to a weekly class affects", () =>
    withMember(async (db, gym, member) => {
      const { rows } = await admin(
        db,
        gym,
        "select public.create_template($1, 'Yoga', null, '{1,2,3,4,5,6,7}', '23:00', 60, 10, current_date + 2) as id",
        [gym.id],
      );
      const template = rows[0].id;
      const dates = await db.query(
        "select id from public.class_sessions where template_id = $1 order by starts_at limit 3",
        [template],
      );
      for (const { id } of dates.rows) await book(db, member, id);
      await send();

      await admin(
        db,
        gym,
        "select public.update_template($1, 'Yoga', null, '{1,2,3,4,5,6,7}', '22:00', 60, 10, false)",
        [template],
      );
      const moved = (await send()).emails;
      expect(moved).toHaveLength(1);
      expect(moved[0]).toMatchObject({ kind: "changed" });
      expect(moved[0]!.classes).toHaveLength(3);

      await admin(db, gym, "select public.stop_template($1, true)", [template]);
      const stopped = (await send()).emails;
      expect(stopped).toHaveLength(1);
      expect(stopped[0]).toMatchObject({ kind: "cancelled" });
      expect(stopped[0]!.classes).toHaveLength(3);
    }));

  it("tells people when the gym cancels a class, but not when they cancel themselves", () =>
    withMember(async (db, gym, member, email) => {
      const other = await addMember(db, gym.id);
      const session = await addClass(db, gym);
      const booking = await book(db, member, session);
      await book(db, other, session);
      await send();

      await queryAs(db, member, "select public.cancel_booking($1)", [booking]);
      expect((await send()).emails).toEqual([]);

      await admin(db, gym, "select public.cancel_session($1, true)", [session]);
      const { emails } = await send();
      expect(emails).toMatchObject([{ kind: "cancelled" }]);
      expect(emails[0]!.email).not.toBe(email);
    }));

  it("reminds once, a day ahead, and again if the class moves", () =>
    withMember(async (db, gym, member) => {
      const session = await addClass(db, gym, "3 days");
      await book(db, member, session);
      const late = await addClass(db, gym, "5 hours");
      await book(db, member, late);
      await send();
      const remind = async () => {
        await db.query("select private.queue_reminders()");
        return (await send()).emails.filter(({ kind }) => kind === "reminder");
      };
      // The class in 3 days is too far off, and the other was booked too late to need one.
      expect(await remind()).toEqual([]);

      // As if two days and a few hours had passed since booking.
      await db.query("update public.bookings set created_at = now() - interval '5 days' where session_id = $1", [session]);
      await db.query("update public.class_sessions set starts_at = now() + interval '20 hours' where id = $1", [session]);
      expect(await remind()).toMatchObject([{ classes: [{ name: "Yoga" }] }]);
      expect(await remind()).toEqual([]);

      await db.query("update public.class_sessions set starts_at = now() + interval '22 hours' where id = $1", [session]);
      expect(await remind()).toHaveLength(1);
    }));

  it("drops what is no longer worth sending", () =>
    withMember(async (db, gym, member) => {
      const started = await addClass(db, gym);
      await book(db, member, started);
      await db.query("update public.class_sessions set starts_at = now() - interval '1 minute' where id = $1", [started]);
      const booking = await book(db, member, await addClass(db, gym));
      await queryAs(db, member, "select public.cancel_booking($1)", [booking]);

      expect((await send()).emails).toEqual([]);
      expect(await pending(db)).toBe(0);
    }));
});

describe("failures", () => {
  it("tries again after a wait, and sends it only once", () =>
    withMember(async (db, gym, member) => {
      await book(db, member, await addClass(db, gym));

      expect(await send({ emailFails: true })).toMatchObject({ sent: 0, failed: 1 });
      // Not straight away.
      expect(await send()).toMatchObject({ sent: 0, failed: 0 });

      await wait(db);
      expect((await send()).emails).toHaveLength(1);
      await wait(db);
      expect((await send()).emails).toEqual([]);
    }));

  it("tries again if the sender stopped half-way", () =>
    withMember(async (db, gym, member) => {
      await book(db, member, await addClass(db, gym));
      // Claimed, and never finished.
      expect((await service.rpc("claim_alerts", {})).data).toHaveLength(1);
      expect((await send()).emails).toEqual([]);
      await wait(db);
      expect((await send()).emails).toHaveLength(1);
    }));

  it("gives up after eight attempts", () =>
    withMember(async (db, gym, member) => {
      await book(db, member, await addClass(db, gym));
      for (let attempt = 1; attempt <= 8; attempt++) {
        await wait(db);
        expect((await send({ emailFails: true })).failed, `attempt ${attempt}`).toBe(1);
      }
      expect(await pending(db)).toBe(0);
    }));
});

describe("phone or email", () => {
  it("uses the phone and no email when there is a subscription", () =>
    withMember(async (db, gym, member) => {
      const phone = await subscribe(db, member);
      await book(db, member, await addClass(db, gym));
      const { pushes, emails, sent } = await send();
      expect(pushes.map(({ to }) => to)).toEqual([phone]);
      expect({ emails, sent }).toEqual({ emails: [], sent: 1 });
    }));

  it("removes expired subscriptions and emails instead", () =>
    withMember(async (db, gym, member) => {
      await subscribe(db, member);
      await book(db, member, await addClass(db, gym));
      const { emails } = await send({ push: "gone" });
      expect(emails).toHaveLength(1);
      expect((await db.query("select 1 from public.push_subscriptions where user_id = $1", [member])).rows).toEqual([]);
    }));

  it("tries the phone again, rather than emailing, when the push service is down", () =>
    withMember(async (db, gym, member) => {
      await subscribe(db, member);
      await book(db, member, await addClass(db, gym));
      expect(await send({ push: "failed" })).toMatchObject({ emails: [], failed: 1 });
      await wait(db);
      expect(await send()).toMatchObject({ emails: [], sent: 1 });
    }));

  it("counts as sent once any of a person's devices has it", () =>
    withMember(async (db, gym, member) => {
      const works = await subscribe(db, member);
      await subscribe(db, member);
      await book(db, member, await addClass(db, gym));
      const fake = fakeTransports();
      fake.transports.push = async (to: PushSubscriptionData) => (to.endpoint === works ? "sent" : "failed");
      expect(await sendDueAlerts(service, fake.transports)).toEqual({ ok: true, data: { sent: 1, failed: 0 } });
    }));
});

describe("access", () => {
  it("keeps the queue and other people's phones out of reach", () =>
    inTransaction(async (db) => {
      const [owner, stranger] = [randomUUID(), randomUUID()];
      for (const id of [owner, stranger]) {
        await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);
      }
      const phone = await subscribe(db, owner, queryInTransaction);
      const count = async (person: string) =>
        (await queryInTransaction(db, person, "select 1 from public.push_subscriptions")).rows.length;
      expect(await count(owner)).toBe(1);
      expect(await count(stranger)).toBe(0);
      await queryInTransaction(db, stranger, "select public.delete_push_subscription($1)", [phone]);
      expect(await count(owner)).toBe(1);

      for (const sql of [
        "select * from public.claim_alerts()",
        "select public.finish_alerts('{}', true)",
        "select public.remove_push_subscription('x')",
        "select * from public.alerts",
      ]) {
        for (const person of [owner, null]) {
          await expect(queryInTransaction(db, person, sql), sql).rejects.toMatchObject({ code: "42501" });
        }
      }
    }));

  it("only accepts the browsers' own push services", () =>
    inTransaction(async (db) => {
      const person = randomUUID();
      await db.query("insert into auth.users (id, email) values ($1, 'p@example.com')", [person]);
      const save = (endpoint: string) =>
        queryInTransaction(db, person, "select public.save_push_subscription($1, $2, $3)", [
          endpoint,
          "B".repeat(87),
          "a".repeat(22),
        ]);
      for (const host of ["web.push.apple.com", "updates.push.services.mozilla.com", "db5.notify.windows.com"]) {
        await save(`https://${host}/abc`);
      }
      for (const url of [
        "http://fcm.googleapis.com/x",
        "https://example.com/x",
        "https://fcm.googleapis.com.evil.test/x",
        "https://evil.test/fcm.googleapis.com/",
        "https://127.0.0.1/x",
      ]) {
        await expect(save(url), url).rejects.toThrow("invalid_input");
      }
    }));
});
