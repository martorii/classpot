import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { addMember, allAtOnce, createGym, inTransaction, queryAs, withSavedGym, type GymFixture } from "./helpers";

// Dates are far in the future, so that these tests never depend on today's date.

interface Product {
  kind: "unlimited" | "limited" | "pack";
  classes?: number;
  period?: "week" | "month";
  days?: number;
  types?: string[];
}

const createProduct = async (db: Client, gym: GymFixture, product: Product, as = gym.admin): Promise<string> =>
  (
    await queryAs(db, as, "select public.create_product($1, $2, 'Plan', $3, $4, $5, $6) as id", [
      gym.id,
      product.kind,
      product.classes ?? null,
      product.period ?? null,
      product.days ?? null,
      product.types ?? [],
    ])
  ).rows[0].id;

const profileOf = async (db: Client, gymId: string, person: string): Promise<string> =>
  (await db.query("select id from public.gym_profiles where gym_id = $1 and user_id = $2", [gymId, person])).rows[0].id;

const assignSql = "select public.assign_product($1, $2, $3, $4) as id";

/** Creates the product and gives it to the person. Returns the entitlement. */
async function give(db: Client, gym: GymFixture, person: string, product: Product, from = "2090-01-01", to?: string) {
  const values = [await profileOf(db, gym.id, person), await createProduct(db, gym, product), from, to ?? null];
  return (await queryAs(db, gym.admin, assignSql, values)).rows[0].id as string;
}

/** A class at 18:00 on that day, in the gym's own time. */
async function classOn(db: Client, gym: GymFixture, day: string, type = "Yoga"): Promise<string> {
  const { rows } = await db.query(
    `insert into public.class_sessions (gym_id, class_type_id, starts_at, duration_minutes, capacity)
     values ($1, private.find_or_add_class_type($1, $2), ($3::date + time '18:00') at time zone 'Europe/Madrid', 60, 20)
     returning id`,
    [gym.id, type, day],
  );
  return rows[0].id;
}

const bookSql = "select public.book_session($1) as id";
const book = async (db: Client, person: string, session: string): Promise<string> =>
  (await queryAs(db, person, bookSql, [session])).rows[0].id;
const cancel = (db: Client, person: string, booking: string) =>
  queryAs(db, person, "select public.cancel_booking($1)", [booking]);

/** What paid for a booking. */
const paidBy = async (db: Client, booking: string): Promise<string | null> =>
  (await db.query("select entitlement_id from public.bookings where id = $1", [booking])).rows[0].entitlement_id;

/** The credits left in each period, oldest first. */
const balances = async (db: Client, entitlement: string): Promise<number[]> =>
  (
    await db.query("select balance from public.credit_periods where entitlement_id = $1 order by starts_on", [
      entitlement,
    ])
  ).rows.map((row) => row.balance);

/** Periods whose balance isn't the sum of their entries, or doesn't match the bookings that use them. */
const wrongPeriods = async (db: Client, gymId: string) =>
  (
    await db.query(
      `select c.id, c.balance, e.* from public.credit_periods c
       cross join lateral (
         select coalesce(sum(amount), 0) as total,
           coalesce(sum(amount) filter (where reason not in ('used', 'returned')), 0) as given
         from public.credit_entries where period_id = c.id
       ) e
       cross join lateral (
         select count(*) as spent from public.bookings where credit_period_id = c.id and (status <> 'cancelled' or cancelled_late)
       ) b
       where c.gym_id = $1 and (c.balance < 0 or c.balance <> e.total or c.balance <> e.given - b.spent)`,
      [gymId],
    )
  ).rows;

describe("a plan", () => {
  it("is needed by members to book", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      await expect(book(db, person, await classOn(db, gym, "2090-01-10"))).rejects.toThrow("no_plan");
    }));

  it("isn't needed by admins and instructors, and booking never uses their credits", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const pack = await give(db, gym, person, { kind: "pack", classes: 2, days: 30 });
      const book2090 = async () => book(db, person, await classOn(db, gym, "2090-01-10"));
      const asMember = await book2090();
      for (const role of ["instructor", "admin"]) {
        await db.query("update public.gym_profiles set role = $1 where user_id = $2", [role, person]);
        const booking = await book2090();
        expect(await paidBy(db, booking)).toBeNull();
        await cancel(db, person, booking);
        await book(db, person, await classOn(db, gym, "2095-01-10")); // long after the pack expires
      }
      expect(await balances(db, pack)).toEqual([1]);
      await cancel(db, person, asMember);
      expect(await balances(db, pack)).toEqual([2]);
      expect(await wrongPeriods(db, gym.id)).toEqual([]);
    }));

  it("without a limit allows any number of classes, from its first day to its last", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      await give(db, gym, person, { kind: "unlimited" }, "2090-01-01", "2090-01-31");
      for (const day of ["2090-01-01", "2090-01-01", "2090-01-02", "2090-01-15", "2090-01-31"]) {
        await book(db, person, await classOn(db, gym, day));
      }
      for (const day of ["2089-12-31", "2090-02-01"]) {
        await expect(book(db, person, await classOn(db, gym, day))).rejects.toThrow("no_plan");
      }
    }));

  it("with X classes per month starts afresh each month, without carrying any over", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const plan = await give(db, gym, person, { kind: "limited", classes: 2, period: "month" }, "2090-01-15");
      await book(db, person, await classOn(db, gym, "2090-01-15")); // leaves one unused
      for (const day of ["2090-02-15", "2090-03-14"]) await book(db, person, await classOn(db, gym, day));
      await expect(book(db, person, await classOn(db, gym, "2090-02-20"))).rejects.toThrow("no_credits");
      await book(db, person, await classOn(db, gym, "2090-02-14")); // still the first month
      await expect(book(db, person, await classOn(db, gym, "2090-02-14"))).rejects.toThrow("no_credits");
      await book(db, person, await classOn(db, gym, "2090-03-15"));
      expect(await balances(db, plan)).toEqual([0, 0, 1]);
    }));

  it("with X classes per week starts afresh each week, counting from its first day", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const plan = await give(db, gym, person, { kind: "limited", classes: 1, period: "week" }, "2090-01-04");
      await book(db, person, await classOn(db, gym, "2090-01-10"));
      await expect(book(db, person, await classOn(db, gym, "2090-01-04"))).rejects.toThrow("no_credits");
      await book(db, person, await classOn(db, gym, "2090-01-11"));
      expect(await balances(db, plan)).toEqual([0, 0]);
    }));

  it("splits every day into exactly one month, even when it starts on the 31st", () =>
    inTransaction(async (db) => {
      const { rows } = await db.query(
        `select distinct first_day::text, last_day::text
         from generate_series('2092-01-31'::timestamp, '2092-05-30', '1 day') day
         cross join lateral private.period_around('2092-01-31', 'month', day::date) order by 1`,
      );
      expect(rows.map((row) => [row.first_day, row.last_day])).toEqual([
        ["2092-01-31", "2092-02-28"],
        ["2092-02-29", "2092-03-30"],
        ["2092-03-31", "2092-04-29"],
        ["2092-04-30", "2092-05-30"],
      ]);
    }));

  it("uses the class's date on the gym's own calendar", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      await give(db, gym, person, { kind: "unlimited" }, "2090-01-01", "2090-01-31");
      const session = await classOn(db, gym, "2090-01-31");
      // 00:30 on 1 February in Madrid is still 31 January in the Canary Islands, and in UTC.
      await db.query("update public.class_sessions set starts_at = '2090-01-31T23:30Z' where id = $1", [session]);
      await expect(book(db, person, session)).rejects.toThrow("no_plan");
      await db.query("update public.gyms set time_zone = 'Atlantic/Canary' where id = $1", [gym.id]);
      await book(db, person, session);
    }));

  it("limited to some class types can't be used for others", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const person = await addMember(db, gym.id, { plan: false });
      const [yoga, spin] = [await classOn(db, gym, "2090-01-10"), await classOn(db, gym, "2090-01-10", "Spin")];
      for (const product of [
        { kind: "unlimited" },
        { kind: "limited", classes: 5, period: "month" },
        { kind: "pack", classes: 5, days: 30 },
      ] as Product[]) {
        const held = await give(db, gym, person, { ...product, types: [gym.classType] });
        await expect(book(db, person, spin)).rejects.toThrow("no_plan");
        const booking = await book(db, person, yoga);
        expect(await paidBy(db, booking)).toBe(held);
        await cancel(db, person, booking);
        await queryAs(db, gym.admin, "select public.end_entitlement($1)", [held]);
      }
      await expect(
        createProduct(db, gym, { kind: "unlimited", types: [other.classType] }),
      ).rejects.toThrow("invalid_input");
    }));
});

describe("a pack", () => {
  it("allows as many classes as it has credits", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const pack = await give(db, gym, person, { kind: "pack", classes: 2, days: 30 });
      const first = await book(db, person, await classOn(db, gym, "2090-01-02"));
      await book(db, person, await classOn(db, gym, "2090-01-03"));
      const third = await classOn(db, gym, "2090-01-04");
      await expect(book(db, person, third)).rejects.toThrow("no_credits");
      await cancel(db, person, first);
      expect(await balances(db, pack)).toEqual([1]);
      await book(db, person, third);
      expect(await balances(db, pack)).toEqual([0]);
      expect(await wrongPeriods(db, gym.id)).toEqual([]);
    }));

  it("can't be used after it expires, and its credits are then removed", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const pack = await give(db, gym, person, { kind: "pack", classes: 3, days: 30 });
      await book(db, person, await classOn(db, gym, "2090-01-30")); // its last day
      await expect(book(db, person, await classOn(db, gym, "2090-01-31"))).rejects.toThrow("no_plan");

      // One that ended yesterday can't book tomorrow's class.
      const { rows } = await db.query("select (current_date - 30)::text as start, (current_date - 2)::text as finish");
      const old = await give(db, gym, person, { kind: "pack", classes: 4, days: 30 }, rows[0].start, rows[0].finish);
      await expect(book(db, person, gym.session)).rejects.toThrow("no_plan");
      for (let night = 0; night < 2; night++) await db.query("select private.expire_credits()");
      expect(await balances(db, old)).toEqual([0]);
      expect(await balances(db, pack)).toEqual([2]);
      expect(await wrongPeriods(db, gym.id)).toEqual([]);
    }));

  it("can be corrected by an admin, but never below zero", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const adjust = (amount: number, held = gym.pack) =>
        queryAs(db, gym.admin, "select public.adjust_credits($1, $2)", [held, amount]);
      await adjust(3);
      await adjust(-8);
      await expect(adjust(-1)).rejects.toThrow("not_enough_credits");
      await expect(adjust(0)).rejects.toThrow("invalid_input");
      expect(await balances(db, gym.pack)).toEqual([0]);
      const plan = await give(db, gym, gym.member, { kind: "limited", classes: 2, period: "month" });
      await expect(adjust(1, plan)).rejects.toThrow("invalid_input");
    }));
});

describe("someone with several plans", () => {
  it("uses an unlimited plan first, then a limited one, then the pack that expires soonest", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const late = await give(db, gym, person, { kind: "pack", classes: 1, days: 60 });
      const soon = await give(db, gym, person, { kind: "pack", classes: 1, days: 30 });
      const limited = await give(db, gym, person, { kind: "limited", classes: 1, period: "month" });
      const unlimited = await give(db, gym, person, { kind: "unlimited" }, "2090-01-01", "2090-01-05");
      const used: (string | null)[] = [];
      for (const day of ["2090-01-05", "2090-01-06", "2090-01-07", "2090-01-08"]) {
        used.push(await paidBy(db, await book(db, person, await classOn(db, gym, day))));
      }
      expect(used).toEqual([unlimited, limited, soon, late]);
      await expect(book(db, person, await classOn(db, gym, "2090-01-09"))).rejects.toThrow("no_credits");
    }));
});

describe("ending a plan", () => {
  it("stops new bookings, keeps existing ones and removes its credits", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addMember(db, gym.id, { plan: false });
      const pack = await give(db, gym, person, { kind: "pack", classes: 3, days: 30 });
      const booking = await book(db, person, await classOn(db, gym, "2090-01-10"));
      await queryAs(db, gym.admin, "select public.end_entitlement($1)", [pack]);
      await expect(book(db, person, await classOn(db, gym, "2090-01-11"))).rejects.toThrow("no_plan");
      const { rows } = await db.query("select status from public.bookings where id = $1", [booking]);
      expect(rows[0].status).toBe("confirmed");
      expect(await balances(db, pack)).toEqual([0]);
      expect(await wrongPeriods(db, gym.id)).toEqual([]);
    }));
});

describe("plans", () => {
  it("can only be created, given, corrected and ended by the gym's own admin", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const member = await profileOf(db, gym.id, gym.member);
      for (const person of [gym.member, gym.instructor, other.admin]) {
        await expect(createProduct(db, gym, { kind: "unlimited" }, person)).rejects.toThrow("not_allowed");
        for (const [sql, values] of [
          [assignSql, [member, gym.unlimited, "2090-01-01", null]],
          ["select public.archive_product($1)", [gym.unlimited]],
          ["select public.end_entitlement($1)", [gym.pack]],
          ["select public.adjust_credits($1, 5)", [gym.pack]],
        ] as [string, unknown[]][]) {
          await expect(queryAs(db, person, sql, values)).rejects.toThrow("not_allowed");
        }
      }
      // Nor can an admin give out another gym's plan.
      await expect(
        queryAs(db, gym.admin, assignSql, [member, other.unlimited, "2090-01-01", null]),
      ).rejects.toThrow("product_not_found");
    }));

  it("that are archived can't be given to anyone, but still work for those who have them", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await queryAs(db, gym.admin, "select public.archive_product($1)", [gym.unlimited]);
      const member = await profileOf(db, gym.id, gym.member);
      await expect(
        queryAs(db, gym.admin, assignSql, [member, gym.unlimited, "2090-01-01", null]),
      ).rejects.toThrow("product_not_found");
      await book(db, gym.member, await classOn(db, gym, "2090-01-10"));
    }));

  it("need the details that fit their kind", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      for (const product of [
        { kind: "unlimited", classes: 5 },
        { kind: "limited", classes: 5 },
        { kind: "limited", period: "week" },
        { kind: "pack", classes: 5 },
        { kind: "pack", classes: 0, days: 30 },
      ] as Product[]) {
        await expect(createProduct(db, gym, product)).rejects.toThrow("invalid_input");
      }
    }));

  it("are listed with the credits left, only to their holder and the gym's admins", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const member = await profileOf(db, gym.id, gym.member);
      await give(db, gym, gym.member, { kind: "limited", classes: 3, period: "month" }, "2090-01-31");
      const list = async (person: string) =>
        (await queryAs(db, person, "select *, period_ends_on::text from public.list_entitlements($1)", [member])).rows;
      for (const person of [gym.member, gym.admin]) {
        expect(await list(person)).toMatchObject([
          { kind: "unlimited", remaining: null, class_types: [] },
          { kind: "limited", remaining: 3, period_ends_on: "2090-02-27" },
          { kind: "pack", remaining: 5, class_types: ["Yoga"] },
        ]);
      }
      for (const person of [gym.instructor, other.admin]) expect(await list(person)).toEqual([]);
    }));
});

describe("the credit history", () => {
  it("can't be edited", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await expect(
        db.query("update public.credit_entries set amount = 50 where gym_id = $1", [gym.id]),
      ).rejects.toThrow("credit entries are never edited");
    }));

  it("gives one person's last credit to only one of two simultaneous bookings", () =>
    withSavedGym(async (db, gym) => {
      for (let round = 0; round < 5; round++) {
        const person = await addMember(db, gym.id, { plan: false });
        await db.query("begin");
        const pack = await give(db, gym, person, { kind: "pack", classes: 1, days: 30 });
        await db.query("commit");
        // Different classes, so the lock on the class doesn't help.
        const sessions = [await classOn(db, gym, "2090-01-10"), await classOn(db, gym, "2090-01-11")];
        const results = await allAtOnce(sessions.map((session) => ({ as: person, sql: bookSql, values: [session] })));
        expect(results.sort()).toEqual(["no_credits", "ok"]);
        expect(await balances(db, pack)).toEqual([0]);
      }
      expect(await wrongPeriods(db, gym.id)).toEqual([]);
    }));

  it("always adds up, after hundreds of random actions at the same time", () =>
    withSavedGym(async (db, gym) => {
      const people: string[] = [];
      const held: string[] = [];
      await db.query("begin");
      for (let i = 0; i < 4; i++) {
        const person = await addMember(db, gym.id, { plan: false });
        people.push(person);
        held.push(await give(db, gym, person, { kind: "pack", classes: 3, days: 60 }));
        held.push(await give(db, gym, person, { kind: "limited", classes: 2, period: "week" }));
      }
      const sessions: string[] = [];
      for (let day = 1; day <= 20; day++) {
        sessions.push(await classOn(db, gym, `2090-01-${String(day).padStart(2, "0")}`));
      }
      await db.query("commit");

      const pick = <T>(from: T[]): T => from[Math.floor(Math.random() * from.length)]!;
      const done: Record<string, number> = {};
      for (let round = 0; round < 40; round++) {
        const { rows: booked } = await db.query(
          `select b.id, p.user_id from public.bookings b join public.gym_profiles p on p.id = b.profile_id
           where b.gym_id = $1 and b.status <> 'cancelled' and b.credit_period_id is not null`,
          [gym.id],
        );
        const actions = Array.from({ length: 15 }, () => {
          const chance = Math.random();
          if (chance < 0.4 && booked.length > 0) {
            const { id, user_id } = pick(booked);
            return { as: user_id, sql: "select public.cancel_booking($1)", values: [id] };
          }
          if (chance < 0.5) {
            const amount = pick([-2, -1, 1]);
            return { as: gym.admin, sql: "select public.adjust_credits($1, $2)", values: [pick(held), amount] };
          }
          if (chance < 0.51) {
            return { as: gym.admin, sql: "select public.cancel_session($1, true)", values: [pick(sessions)] };
          }
          if (chance < 0.515) return { as: gym.admin, sql: "select public.end_entitlement($1)", values: [pick(held)] };
          return { as: pick(people), sql: bookSql, values: [pick(sessions)] };
        });
        for (const result of await allAtOnce(actions)) done[result] = (done[result] ?? 0) + 1;
        expect(await wrongPeriods(db, gym.id)).toEqual([]);
      }
      const expected = ["ok", "already_booked", "booking_not_found", "no_credits", "no_plan", "session_cancelled"];
      expected.push("not_enough_credits", "invalid_input");
      // Above all, no deadlocks.
      expect(Object.keys(done).filter((result) => !expected.includes(result))).toEqual([]);
      expect(done.ok).toBeGreaterThan(100);
    }), 60_000);
});
