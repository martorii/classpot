import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { createGym, createPerson, gymTables, inTransaction, queryAs, type GymFixture } from "./helpers";

/** The query's rows, or none if the database refused it outright. */
async function rowsOrRefused(run: Promise<{ rows: unknown[] }>): Promise<unknown[]> {
  try {
    return (await run).rows;
  } catch (error) {
    expect((error as { code?: string }).code).toBe("42501"); // insufficient_privilege
    return [];
  }
}

const snapshot = async (db: Client, table: string) =>
  (await db.query(`select to_jsonb(t) as row from public.${table} t order by 1`)).rows;

/** A valid new row for each table. A new table with gym data must be added here. */
const newRow: Record<string, (gym: GymFixture, userId: string) => Record<string, unknown>> = {
  gyms: () => ({ slug: `new-${randomUUID().slice(0, 8)}`, name: "New", time_zone: "Europe/Madrid" }),
  gym_profiles: (gym, user_id) => ({ gym_id: gym.id, user_id, role: "admin", name: "Intruder" }),
  invites: (gym) => ({
    gym_id: gym.id,
    email: "x@example.com",
    role: "admin",
    token_hash: Buffer.from(randomUUID()),
  }),
  class_sessions: (gym) => ({
    gym_id: gym.id,
    class_type_id: gym.classType,
    starts_at: "2100-01-01",
    duration_minutes: 60,
    capacity: 10,
  }),
  alerts: (gym) => ({ gym_id: gym.id, booking_id: gym.booking, kind: "booked", dedupe_key: randomUUID() }),
  waitlist_entries: (gym) => ({ gym_id: gym.id, session_id: gym.session, profile_id: gym.adminProfile }),
  class_types: (gym) => ({ gym_id: gym.id, name: "Fake" }),
  class_templates: (gym) => ({
    gym_id: gym.id,
    class_type_id: gym.classType,
    weekdays: "{1}",
    start_time: "18:00",
    duration_minutes: 60,
    capacity: 10,
    starts_on: "2100-01-01",
  }),
  bookings: (gym) => ({ gym_id: gym.id, session_id: gym.session, profile_id: gym.adminProfile }),
  products: (gym) => ({ gym_id: gym.id, kind: "unlimited", name: "Fake" }),
  product_class_types: (gym) => ({ gym_id: gym.id, product_id: gym.unlimited, class_type_id: gym.classType }),
  entitlements: (gym) => ({
    gym_id: gym.id,
    profile_id: gym.adminProfile,
    product_id: gym.unlimited,
    starts_on: "2027-01-01",
  }),
  credit_periods: (gym) => ({
    gym_id: gym.id,
    entitlement_id: gym.pack,
    starts_on: "2100-01-01",
    ends_on: "2100-01-31",
  }),
  credit_entries: (gym) => ({ gym_id: gym.id, period_id: gym.creditPeriod, amount: 100, reason: "added" }),
};

describe("a gym's data", () => {
  it("can't be read, added, changed or deleted by anyone from another gym", () =>
    inTransaction(async (db) => {
      const [own, other] = [await createGym(db), await createGym(db)];
      const outsider = await createPerson(db);
      const tables = await gymTables(db);
      expect(tables.map((t) => t.table).sort()).toEqual(Object.keys(newRow).sort());

      for (const { table, gymColumn } of tables) {
        const before = await snapshot(db, table);
        const count = await db.query(`select 1 from public.${table} where ${gymColumn} = $1`, [other.id]);
        expect(count.rows.length, `${table} has rows to protect`).toBeGreaterThan(0);

        for (const person of [own.admin, own.instructor, own.member, outsider, null]) {
          const attempt = (sql: string, values: unknown[]) => rowsOrRefused(queryAs(db, person, sql, values));
          const row = newRow[table]!(other, person ?? outsider);
          const columns = Object.keys(row);
          expect(
            await attempt(`select ${gymColumn} from public.${table} where ${gymColumn} = $1`, [other.id]),
          ).toEqual([]);
          await attempt(
            `insert into public.${table} (${columns}) values (${columns.map((_, i) => `$${i + 1}`)})`,
            Object.values(row),
          );
          await attempt(`update public.${table} set created_at = now() - interval '1 day' where ${gymColumn} = $1`, [
            other.id,
          ]);
          await attempt(`delete from public.${table} where ${gymColumn} = $1`, [other.id]);
          expect(await snapshot(db, table), `${table} is unchanged`).toEqual(before);
        }
      }
    }));

  it("is visible to its own people according to their role", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const count = async (person: string, table: string) =>
        (await queryAs(db, person, `select id from public.${table}`)).rows.length;

      expect(await count(gym.admin, "gym_profiles")).toBe(3);
      expect(await count(gym.admin, "invites")).toBe(1);
      expect(await count(gym.admin, "class_templates")).toBe(1);
      expect(await count(gym.admin, "bookings")).toBe(1);
      expect(await count(gym.member, "bookings")).toBe(1);
      expect(await count(gym.instructor, "bookings")).toBe(0);
      expect(await count(gym.admin, "waitlist_entries")).toBe(1);
      expect(await count(gym.instructor, "waitlist_entries")).toBe(1);
      expect(await count(gym.member, "waitlist_entries")).toBe(0);
      // Everyone has an unlimited plan, and the member also has a pack.
      expect(await count(gym.admin, "entitlements")).toBe(4);
      expect(await count(gym.member, "entitlements")).toBe(2);
      expect(await count(gym.instructor, "entitlements")).toBe(1);
      for (const table of ["credit_periods", "credit_entries"]) {
        expect(await count(gym.admin, table)).toBe(1);
        expect(await count(gym.member, table)).toBe(1);
        expect(await count(gym.instructor, table)).toBe(0);
      }
      for (const person of [gym.instructor, gym.member]) {
        expect(await count(person, "gyms")).toBe(1);
        expect(await count(person, "class_sessions")).toBe(1);
        expect(await count(person, "class_types")).toBe(1);
        expect(await count(person, "products")).toBe(2);
        expect(await count(person, "class_templates")).toBe(0);
        expect(await count(person, "gym_profiles")).toBe(1);
        expect(await count(person, "invites")).toBe(0);
      }
    }));

  it("lets the platform owner list gyms but not the people in them", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const owner = await createPerson(db);
      await db.query("insert into public.platform_owners values ($1)", [owner]);
      expect((await queryAs(db, owner, "select id from public.gyms where id = $1", [gym.id])).rows).toHaveLength(1);
      expect((await queryAs(db, owner, "select id from public.gym_profiles")).rows).toEqual([]);
      expect((await queryAs(db, owner, "select id from public.invites")).rows).toEqual([]);
    }));
});

/** Finds tables that could leak: no row security, or gym data with no access rule. */
async function unprotectedTables(db: Client): Promise<string[]> {
  const { rows } = await db.query(`
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))
    order by 1`);
  return rows.map((row) => row.relname);
}

describe("access rules", () => {
  it("exist on every table", () =>
    inTransaction(async (db) => {
      expect(await unprotectedTables(db)).toEqual([]);
    }));

  it("are reported missing on a new table without them", () =>
    inTransaction(async (db) => {
      await db.query("create table public.forgotten (id int, gym_id uuid)");
      expect(await unprotectedTables(db)).toEqual(["forgotten"]);
    }));

  it("keep new tables and functions closed until access is granted", () =>
    inTransaction(async (db) => {
      const person = await createPerson(db);
      await db.query("create table public.forgotten (id int)");
      await db.query("create function public.forgotten_function() returns int language sql as 'select 1'");
      for (const caller of [person, null]) {
        await expect(queryAs(db, caller, "select * from public.forgotten")).rejects.toThrow(/permission denied/);
        await expect(queryAs(db, caller, "select public.forgotten_function()")).rejects.toThrow(/permission denied/);
      }
    }));
});
