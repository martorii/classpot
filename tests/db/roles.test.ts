import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { connect, createGym, createPerson, inTransaction, queryAs } from "./helpers";

const invite = async (db: Client, by: string | null, gymId: string, email: string, role: string): Promise<string> =>
  (await queryAs(db, by, "select public.create_invite($1, $2, $3) as token", [gymId, email, role])).rows[0].token;

const accept = (db: Client, by: string | null, token: string) =>
  queryAs(db, by, "select public.accept_invite($1, 'Ana') as slug", [token]);

const roleOf = async (db: Client, gymId: string, userId: string): Promise<string | undefined> =>
  (await db.query("select role from public.gym_profiles where gym_id = $1 and user_id = $2", [gymId, userId])).rows[0]
    ?.role;

describe("roles", () => {
  it("only let the platform owner create gyms", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const sql = "select public.create_gym($1, 'New gym', 'Atlantic/Canary') as id";
      const slug = `new-${randomUUID().slice(0, 8)}`;
      for (const person of [gym.admin, gym.instructor, gym.member, await createPerson(db)]) {
        await expect(queryAs(db, person, sql, [slug])).rejects.toThrow("not_allowed");
      }
      await expect(queryAs(db, null, sql, [slug])).rejects.toThrow(/permission denied/);

      const owner = await createPerson(db);
      await db.query("insert into public.platform_owners values ($1)", [owner]);
      expect((await queryAs(db, owner, sql, [slug])).rows[0].id).toBeTruthy();
      await expect(queryAs(db, owner, sql, [slug])).rejects.toThrow("slug_taken");
      await expect(queryAs(db, owner, sql, ["Not A Slug"])).rejects.toThrow("invalid_input");
    }));

  it("only let a gym's own admin invite, except that the owner can invite admins", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const owner = await createPerson(db);
      await db.query("insert into public.platform_owners values ($1)", [owner]);

      for (const person of [gym.instructor, gym.member, other.admin]) {
        await expect(invite(db, person, gym.id, "a@example.com", "instructor")).rejects.toThrow("not_allowed");
      }
      await expect(invite(db, owner, gym.id, "a@example.com", "instructor")).rejects.toThrow("not_allowed");
      expect(await invite(db, owner, gym.id, "a@example.com", "admin")).toHaveLength(64);
      expect(await invite(db, gym.admin, gym.id, "a@example.com", "instructor")).toHaveLength(64);
    }));

  it("make anyone who joins from the gym's page a member, and never lower an existing role", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await createPerson(db);
      const join = "select public.join_gym($1, 'Ana')";
      await queryAs(db, person, join, [gym.slug]);
      expect(await roleOf(db, gym.id, person)).toBe("member");
      await queryAs(db, gym.admin, join, [gym.slug]);
      expect(await roleOf(db, gym.id, gym.admin)).toBe("admin");
      await expect(queryAs(db, person, join, ["no-such-gym"])).rejects.toThrow("gym_not_found");
      await expect(queryAs(db, null, join, [gym.slug])).rejects.toThrow(/permission denied/);
    }));
});

describe("an invite", () => {
  it("gives its role once, only to the invited address", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const [invited, someoneElse] = [await createPerson(db, "ana@example.com"), await createPerson(db)];
      const token = await invite(db, gym.admin, gym.id, " Ana@Example.com ", "instructor");

      await expect(accept(db, someoneElse, token)).rejects.toThrow("invite_wrong_email");
      expect((await accept(db, invited, token)).rows[0].slug).toBe(gym.slug);
      expect(await roleOf(db, gym.id, invited)).toBe("instructor");
      await expect(accept(db, invited, token)).rejects.toThrow("invite_invalid");
      expect((await queryAs(db, null, "select * from public.get_invite($1)", [token])).rows).toEqual([]);
    }));

  it("raises a member's role but never lowers an admin's", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const emailOf = async (id: string) =>
        (await db.query("select email from auth.users where id = $1", [id])).rows[0].email;
      for (const [person, expected] of [[gym.member, "instructor"], [gym.admin, "admin"]] as const) {
        await accept(db, person, await invite(db, gym.admin, gym.id, await emailOf(person), "instructor"));
        expect(await roleOf(db, gym.id, person)).toBe(expected);
      }
    }));

  it("expires after seven days", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const person = await createPerson(db, "late@example.com");
      const token = await invite(db, gym.admin, gym.id, "late@example.com", "admin");
      const { rows } = await db.query(
        `update public.invites set expires_at = expires_at - interval '7 days'
         where email = 'late@example.com' returning expires_at = now() as expired_now`,
      );
      expect(rows[0].expired_now).toBe(true);
      await expect(accept(db, person, token)).rejects.toThrow("invite_invalid");
      expect(await roleOf(db, gym.id, person)).toBeUndefined();
    }));

  it("can't be read back from the database", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await expect(queryAs(db, gym.admin, "select token_hash from public.invites")).rejects.toThrow(
        /permission denied/,
      );
    }));

  it("works for only one of several simultaneous attempts", async () => {
    const setup = await connect();
    const email = `${randomUUID()}@example.com`;
    const gym = await createGym(setup);
    const person = await createPerson(setup, email);
    try {
      await setup.query("begin");
      const token = await invite(setup, gym.admin, gym.id, email, "admin");
      await setup.query("commit");
      const attempts = await Promise.allSettled(
        Array.from({ length: 10 }, async () => {
          const db = await connect();
          try {
            await db.query("begin");
            await accept(db, person, token);
            await db.query("commit");
          } finally {
            await db.end();
          }
        }),
      );
      expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    } finally {
      await setup.query("rollback");
      await setup.query("delete from public.gyms where id = $1", [gym.id]);
      await setup.query("delete from auth.users where id = any($1)", [
        [person, gym.admin, gym.instructor, gym.member],
      ]);
      await setup.end();
    }
  });
});
