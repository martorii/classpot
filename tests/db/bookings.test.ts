import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import {
  addMember,
  allAtOnce,
  createGym,
  createPerson,
  createSession,
  inTransaction,
  queryAs,
  withSavedGym,
} from "./helpers";

const bookSql = "select public.book_session($1) as id";
const capacitySql = "select public.update_session($1, 'Yoga', null, '2100-06-01 18:00', 60, $2)";

const book = async (db: Client, person: string | null, session: string): Promise<string> =>
  (await queryAs(db, person, bookSql, [session])).rows[0].id;

const cancel = (db: Client, person: string | null, booking: string) =>
  queryAs(db, person, "select public.cancel_booking($1)", [booking]);

const spotsTaken = async (db: Client, session: string): Promise<number> =>
  (
    await db.query("select count(*)::int as n from public.bookings where session_id = $1 and status = 'confirmed'", [
      session,
    ])
  ).rows[0].n;

const tally = (results: string[]) =>
  results.reduce<Record<string, number>>((counts, result) => {
    counts[result] = (counts[result] ?? 0) + 1;
    return counts;
  }, {});

describe("simultaneous requests", () => {
  it("fill 10 spots with exactly 10 of 50 people", () =>
    withSavedGym(async (db, gym) => {
      const session = await createSession(db, gym.id, { capacity: 10 });
      const people: string[] = [];
      for (let i = 0; i < 50; i++) people.push(await addMember(db, gym.id));
      const results = await allAtOnce(people.map((as) => ({ as, sql: bookSql, values: [session] })));
      expect(tally(results)).toEqual({ ok: 10, session_full: 40 });
      expect(await spotsTaken(db, session)).toBe(10);
    }));

  it("book one person only once", () =>
    withSavedGym(async (db, gym) => {
      const session = await createSession(db, gym.id, { capacity: 10 });
      const request = { as: gym.member, sql: bookSql, values: [session] };
      expect(tally(await allAtOnce(Array.from({ length: 10 }, () => request)))).toEqual({ ok: 1, already_booked: 9 });
      expect(await spotsTaken(db, session)).toBe(1);
    }));

  it("never overfill a class whose capacity is being lowered", () =>
    withSavedGym(async (db, gym) => {
      const session = await createSession(db, gym.id, { capacity: 10 });
      const people: string[] = [];
      for (let i = 0; i < 20; i++) people.push(await addMember(db, gym.id));
      const requests = people.map((as) => ({ as, sql: bookSql, values: [session] as unknown[] }));
      requests.splice(5, 0, { as: gym.admin, sql: capacitySql, values: [session, 5] });
      const results = await allAtOnce(requests);
      const { rows } = await db.query("select capacity from public.class_sessions where id = $1", [session]);
      // Whoever gets there first, the class ends up exactly full.
      expect(results[5]).toBe(rows[0].capacity === 5 ? "ok" : "capacity_below_bookings");
      expect(await spotsTaken(db, session)).toBe(rows[0].capacity);
    }));
});

describe("booking", () => {
  it("is refused for a second time, in the past, when full, or from outside the gym", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      await expect(book(db, gym.member, gym.session)).rejects.toThrow("already_booked");

      const past = await createSession(db, gym.id, { capacity: 10, startsIn: "-1 minute" });
      await expect(book(db, gym.member, past)).rejects.toThrow("session_past");

      const small = await createSession(db, gym.id, { capacity: 1 });
      await book(db, gym.member, small);
      await expect(book(db, gym.instructor, small)).rejects.toThrow("session_full");

      for (const person of [other.admin, other.member, await createPerson(db)]) {
        await expect(book(db, person, gym.session)).rejects.toThrow("session_not_found");
      }
      await expect(book(db, null, gym.session)).rejects.toThrow(/permission denied/);
    }));

  it("can be cancelled only by its owner and before the class, which frees the spot", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const session = await createSession(db, gym.id, { capacity: 1 });
      const booking = await book(db, gym.member, session);
      for (const person of [gym.admin, gym.instructor]) {
        await expect(cancel(db, person, booking)).rejects.toThrow("booking_not_found");
      }
      await cancel(db, gym.member, booking);
      await expect(cancel(db, gym.member, booking)).rejects.toThrow("booking_not_found");
      const second = await book(db, gym.instructor, session);
      await cancel(db, gym.instructor, second);
      await book(db, gym.member, session);

      await db.query("update public.class_sessions set starts_at = now() - interval '1 minute' where id = $1", [
        gym.session,
      ]);
      await expect(cancel(db, gym.member, gym.booking)).rejects.toThrow("session_past");
    }));
});

describe("classes", () => {
  it("can only be added and resized by the gym's own admin", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const create = "select public.create_session($1, 'Spin', null, '2100-06-01 18:00', 45, 12)";
      for (const person of [gym.instructor, gym.member, other.admin]) {
        await expect(queryAs(db, person, create, [gym.id])).rejects.toThrow("not_allowed");
        await expect(queryAs(db, person, capacitySql, [gym.session, 20])).rejects.toThrow("not_allowed");
      }
      await queryAs(db, gym.admin, create, [gym.id]);
      await queryAs(db, gym.admin, capacitySql, [gym.session, 20]);
    }));

  it("can't shrink below the people already booked", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await book(db, gym.instructor, gym.session);
      await expect(queryAs(db, gym.admin, capacitySql, [gym.session, 1])).rejects.toThrow("capacity_below_bookings");
      await queryAs(db, gym.admin, capacitySql, [gym.session, 2]);
      await expect(book(db, gym.admin, gym.session)).rejects.toThrow("session_full");
    }));

  it("use the gym's own clock, in summer and winter, and can't start in the past", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const create = "select public.create_session($1, 'Spin', null, $2, 45, 12) as id";
      for (const [zone, local, utc] of [
        ["Europe/Madrid", "2090-01-10 18:00", "2090-01-10T17:00:00.000Z"],
        ["Atlantic/Canary", "2090-01-10 18:00", "2090-01-10T18:00:00.000Z"],
        ["Europe/Madrid", "2090-07-10 18:00", "2090-07-10T16:00:00.000Z"],
        ["Atlantic/Canary", "2090-07-10 18:00", "2090-07-10T17:00:00.000Z"],
      ]) {
        await db.query("update public.gyms set time_zone = $1 where id = $2", [zone, gym.id]);
        const run = queryAs(db, gym.admin, create, [gym.id, local]);
        const { rows } = await db.query("select starts_at from public.class_sessions where id = $1", [
          (await run).rows[0].id,
        ]);
        expect(rows[0].starts_at.toISOString()).toBe(utc);
      }
      await expect(queryAs(db, gym.admin, create, [gym.id, "2020-01-01 18:00"])).rejects.toThrow("session_past");
    }));

  it("show how many spots are taken to members only, without saying by whom", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      await createSession(db, gym.id, { capacity: 10, startsIn: "-1 minute" });
      const list = async (person: string) =>
        (await queryAs(db, person, "select * from public.list_sessions($1, current_date - 1, current_date + 2)", [gym.id])).rows;
      expect(await list(gym.member)).toMatchObject([{ id: gym.session, booked: 1, my_booking_id: gym.booking }]);
      expect(await list(gym.instructor)).toMatchObject([{ id: gym.session, booked: 1, my_booking_id: null }]);
      expect(await list(other.admin)).toEqual([]);
    }));
});
