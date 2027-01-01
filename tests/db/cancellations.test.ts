import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { addMember, allAtOnce, createGym, createSession, inTransaction, queryAs, withSavedGym, type GymFixture } from "./helpers";

// Every gym starts with a deadline of 4 hours.

const bookSql = "select public.book_session($1) as id";
const cancelSql = "select public.cancel_booking($1, $2)";
const cancelSessionSql = "select public.cancel_session($1, true)";

const book = async (db: Client, person: string, session: string): Promise<string> =>
  (await queryAs(db, person, bookSql, [session])).rows[0].id;
const cancel = (db: Client, person: string, booking: string, acceptLate = false) =>
  queryAs(db, person, cancelSql, [booking, acceptLate]);

/** A member whose only way to book is a pack with 5 credits. */
async function addPackHolder(db: Client, gym: GymFixture): Promise<string> {
  const person = await addMember(db, gym.id, { plan: false });
  await db.query(
    `with held as (
       insert into public.entitlements (gym_id, profile_id, product_id, starts_on, ends_on)
       select $1, p.id, product.id, current_date - 1, current_date + 89
       from public.gym_profiles p, public.products product
       where p.user_id = $2 and product.gym_id = $1 and product.kind = 'pack' returning id
     )
     insert into public.credit_periods (gym_id, entitlement_id, starts_on, ends_on)
     select $1, id, current_date - 1, current_date + 89 from held`,
    [gym.id, person],
  );
  await db.query(
    `insert into public.credit_entries (gym_id, period_id, amount, reason)
     select c.gym_id, c.id, 5, 'added' from public.credit_periods c
     join public.entitlements e on e.id = c.entitlement_id join public.gym_profiles p on p.id = e.profile_id
     where p.user_id = $1`,
    [person],
  );
  return person;
}

const creditsOf = async (db: Client, person: string): Promise<number> =>
  (
    await db.query(
      `select c.balance, (select sum(amount)::int from public.credit_entries where period_id = c.id) as total
       from public.credit_periods c join public.entitlements e on e.id = c.entitlement_id
       join public.gym_profiles p on p.id = e.profile_id where p.user_id = $1`,
      [person],
    )
  ).rows.map(({ balance, total }) => {
    expect(balance).toBe(total);
    return balance;
  })[0];

const moveTo = (db: Client, session: string, startsIn: string) =>
  db.query("update public.class_sessions set starts_at = now() + $2::interval where id = $1", [session, startsIn]);

describe("cancelling", () => {
  it("one minute before the deadline returns the credit, and one minute after does not", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addPackHolder(db, gym);
      const inTime = await book(db, person, await createSession(db, gym.id, { capacity: 1, startsIn: "4 hours 1 minute" }));
      expect(await creditsOf(db, person)).toBe(4);
      await cancel(db, person, inTime);
      expect(await creditsOf(db, person)).toBe(5);

      const session = await createSession(db, gym.id, { capacity: 1, startsIn: "3 hours 59 minutes" });
      const late = await book(db, person, session);
      // Nothing changes until they accept losing it.
      await expect(cancel(db, person, late)).rejects.toThrow("late_cancellation");
      await expect(book(db, gym.member, session)).rejects.toThrow("session_full");
      await cancel(db, person, late, true);
      expect(await creditsOf(db, person)).toBe(4);
      const { rows } = await db.query("select status, cancelled_late from public.bookings where id = $1", [late]);
      expect(rows).toEqual([{ status: "cancelled", cancelled_late: true }]);
      // The spot is free again either way.
      await book(db, gym.member, session);
    }));

  it("in time returns the credit even if they accepted losing it", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addPackHolder(db, gym);
      const booking = await book(db, person, await createSession(db, gym.id, { capacity: 1, startsIn: "5 hours" }));
      await cancel(db, person, booking, true);
      expect(await creditsOf(db, person)).toBe(5);
    }));

  it("late has no penalty with an unlimited plan", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const booking = await book(db, gym.member, await createSession(db, gym.id, { capacity: 1, startsIn: "1 hour" }));
      await cancel(db, gym.member, booking);
    }));

  it("isn't possible once the class has started", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addPackHolder(db, gym);
      const session = await createSession(db, gym.id, { capacity: 1 });
      const booking = await book(db, person, session);
      await moveTo(db, session, "-1 minute");
      await expect(cancel(db, person, booking, true)).rejects.toThrow("session_past");
    }));

  it("twice returns only one credit, even at the same moment as the gym cancels the class", () =>
    withSavedGym(async (db, gym) => {
      for (let round = 0; round < 10; round++) {
        const person = await addPackHolder(db, gym);
        const session = await createSession(db, gym.id, { capacity: 5 });
        await db.query("begin");
        const booking = await book(db, person, session);
        await db.query("commit");
        const mine = { as: person, sql: cancelSql, values: [booking, true] };
        const results = await allAtOnce([mine, { as: gym.admin, sql: cancelSessionSql, values: [session] }, mine, mine]);
        for (const result of results) expect(["ok", "booking_not_found"]).toContain(result);
        expect(results[1]).toBe("ok");
        expect(await creditsOf(db, person)).toBe(5);
      }
    }));
});

describe("when the gym cancels a class", () => {
  it("everyone booked gets their credit back, even after the deadline", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const people = [await addPackHolder(db, gym), await addPackHolder(db, gym), await addPackHolder(db, gym)];
      const session = await createSession(db, gym.id, { capacity: 5, startsIn: "10 minutes" });
      const bookings: string[] = [];
      for (const person of people) bookings.push(await book(db, person, session));
      // One had already cancelled too late, so they weren't booked any more.
      await cancel(db, people[2]!, bookings[2]!, true);
      await queryAs(db, gym.admin, cancelSessionSql, [session]);
      expect([await creditsOf(db, people[0]!), await creditsOf(db, people[1]!)]).toEqual([5, 5]);
      expect(await creditsOf(db, people[2]!)).toBe(4);
    }));
});

describe("the deadline", () => {
  const cancelBy = async (db: Client, gym: GymFixture, session: string): Promise<Date> =>
    (
      await queryAs(
        db,
        gym.member,
        `select cancel_by from public.list_sessions($1, current_date - 1, current_date + 30) where id = $2`,
        [gym.id, session],
      )
    ).rows[0].cancel_by;

  it("moves with the class", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await addPackHolder(db, gym);
      const session = await createSession(db, gym.id, { capacity: 5, startsIn: "1 hour" });
      const booking = await book(db, person, session);
      await expect(cancel(db, person, booking)).rejects.toThrow("late_cancellation");

      // The admin moves it to 10 days from now, at 18:00 in Madrid.
      const { rows } = await db.query("select (current_date + 10 + time '18:00')::text as day");
      await queryAs(db, gym.admin, "select public.update_session($1, 'Yoga', null, $2, 60, 5)", [session, rows[0].day]);
      const expected = await db.query(
        "select ($1::timestamp at time zone 'Europe/Madrid') - interval '4 hours' as time",
        [rows[0].day],
      );
      expect(await cancelBy(db, gym, session)).toEqual(expected.rows[0].time);
      await cancel(db, person, booking);
      expect(await creditsOf(db, person)).toBe(5);

      // And the other way round: moving it closer can make it too late.
      const again = await book(db, person, session);
      await moveTo(db, session, "2 hours");
      await expect(cancel(db, person, again)).rejects.toThrow("late_cancellation");
    }));

  it("is set by the gym's own admin, for that gym only", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const set = (person: string, hours: number | null) =>
        queryAs(db, person, "select public.set_cancellation_hours($1, $2)", [gym.id, hours]);
      for (const person of [gym.member, gym.instructor, other.admin]) {
        await expect(set(person, 1)).rejects.toThrow("not_allowed");
      }
      for (const hours of [-1, 169, null]) await expect(set(gym.admin, hours)).rejects.toThrow("invalid_input");

      const person = await addPackHolder(db, gym);
      const booking = await book(db, person, await createSession(db, gym.id, { capacity: 5, startsIn: "10 hours" }));
      await set(gym.admin, 12);
      await expect(cancel(db, person, booking)).rejects.toThrow("late_cancellation");
      await set(gym.admin, 0);
      await cancel(db, person, booking);
      expect(await creditsOf(db, person)).toBe(5);
      const { rows } = await db.query("select cancellation_hours from public.gyms where id = $1", [other.id]);
      expect(rows[0].cancellation_hours).toBe(4);
    }));
});
