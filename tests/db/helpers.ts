import { randomUUID } from "node:crypto";
import { Client } from "pg";

const connectionString = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export async function connect(): Promise<Client> {
  const db = new Client({ connectionString });
  await db.connect();
  return db;
}

/** Runs the test in a transaction that is always undone, so tests can't affect each other. */
export async function inTransaction(run: (db: Client) => Promise<void>): Promise<void> {
  const db = await connect();
  try {
    await db.query("begin");
    await run(db);
  } finally {
    await db.query("rollback");
    await db.end();
  }
}

export async function createPerson(db: Client, email = `${randomUUID()}@example.com`): Promise<string> {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [id, email]);
  return id;
}

/** Runs one query with exactly the access that person has in the app. Null means signed out. */
export async function queryAs(db: Client, userId: string | null, sql: string, values: unknown[] = []) {
  await db.query("savepoint before_person");
  try {
    await db.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      userId ? JSON.stringify({ sub: userId, role: "authenticated" }) : "",
    ]);
    const result = await db.query(sql, values);
    await db.query("reset role");
    return result;
  } catch (error) {
    await db.query("rollback to savepoint before_person");
    throw error;
  }
}

export interface GymFixture {
  id: string;
  slug: string;
  admin: string;
  instructor: string;
  member: string;
}

/** A gym with one person in each role and one open invite. */
export async function createGym(db: Client): Promise<GymFixture> {
  const slug = `gym-${randomUUID().slice(0, 8)}`;
  const { rows } = await db.query(
    "insert into public.gyms (slug, name, time_zone) values ($1, $1, 'Europe/Madrid') returning id",
    [slug],
  );
  const id: string = rows[0].id;
  const people = { admin: "", instructor: "", member: "" };
  for (const role of ["admin", "instructor", "member"] as const) {
    people[role] = await createPerson(db);
    await db.query("insert into public.gym_profiles (gym_id, user_id, role, name) values ($1, $2, $3, $4)", [
      id,
      people[role],
      role,
      `The ${role}`,
    ]);
  }
  await db.query(
    "insert into public.invites (gym_id, email, role, token_hash) values ($1, 'invited@example.com', 'admin', $2)",
    [id, Buffer.from(randomUUID())],
  );
  return { id, slug, ...people };
}

/** Every table that holds gym data: "gyms" itself and any table with a gym_id. */
export async function gymTables(db: Client): Promise<{ table: string; gymColumn: string }[]> {
  const { rows } = await db.query(`
    select c.relname as "table", case when c.relname = 'gyms' then 'id' else 'gym_id' end as "gymColumn"
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and (c.relname = 'gyms' or exists (
        select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'gym_id' and not a.attisdropped))
    order by 1`);
  return rows;
}
