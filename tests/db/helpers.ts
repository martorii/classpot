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

/** Like queryAs, and saves the change so that other connections can see it. */
export async function saveAs(db: Client, userId: string | null, sql: string, values: unknown[] = []) {
  await db.query("begin");
  try {
    const result = await queryAs(db, userId, sql, values);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

export interface GymFixture {
  id: string;
  slug: string;
  admin: string;
  instructor: string;
  member: string;
  /** Starts tomorrow, with 10 spots. The member has booked one. */
  session: string;
  booking: string;
  adminProfile: string;
  classType: string;
  /** The product everyone has. */
  unlimited: string;
  /** The member's pack, and the period that holds its credits. */
  pack: string;
  creditPeriod: string;
}

/**
 * A gym with one person in each role, one open invite, one class, one booking, one place on a waitlist and one weekly class.
 * Everyone has an unlimited plan, and the member also has a pack with 5 credits for Yoga.
 */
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
  await db.query("insert into public.products (gym_id, kind, name) values ($1, 'unlimited', 'Unlimited')", [id]);
  for (const person of Object.values(people)) await giveUnlimited(db, id, person);
  const session = await createSession(db, id, { capacity: 10 });
  const booking = await db.query(
    `insert into public.bookings (gym_id, session_id, profile_id)
     select gym_id, $1, id from public.gym_profiles where gym_id = $2 and user_id = $3 returning id`,
    [session, id, people.member],
  );
  await db.query(
    `insert into public.waitlist_entries (gym_id, session_id, profile_id)
     select gym_id, $1, id from public.gym_profiles where gym_id = $2 and user_id = $3`,
    [session, id, people.instructor],
  );
  const { rows: types } = await db.query("select id from public.class_types where gym_id = $1", [id]);
  // Far in the future, so that it creates no dates yet.
  await db.query(
    `insert into public.class_templates (
       gym_id, class_type_id, weekdays, start_time, duration_minutes, capacity, starts_on
     ) values ($1, $2, '{1}', '18:00', 60, 10, '2100-01-01')`,
    [id, types[0].id],
  );
  await db.query(
    `with product as (
       insert into public.products (gym_id, kind, name, classes, valid_days) values ($1, 'pack', 'Yoga pack', 5, 90)
       returning id
     ), covers as (
       insert into public.product_class_types (product_id, class_type_id, gym_id) select id, $2, $1 from product
     ), held as (
       insert into public.entitlements (gym_id, profile_id, product_id, starts_on, ends_on)
       select $1, p.id, product.id, current_date, current_date + 89
       from product, public.gym_profiles p where p.user_id = $3 returning id
     )
     insert into public.credit_periods (gym_id, entitlement_id, starts_on, ends_on)
     select $1, id, current_date, current_date + 89 from held`,
    [id, types[0].id, people.member],
  );
  await db.query(
    `insert into public.credit_entries (gym_id, period_id, amount, reason)
     select gym_id, id, 5, 'added' from public.credit_periods where gym_id = $1`,
    [id],
  );
  const admin = await db.query("select id from public.gym_profiles where user_id = $1", [people.admin]);
  const plans = await db.query(
    `select c.entitlement_id as pack, c.id as "creditPeriod",
       (select id from public.products where gym_id = $1 and kind = 'unlimited') as unlimited
     from public.credit_periods c where c.gym_id = $1`,
    [id],
  );
  return {
    id,
    slug,
    ...people,
    session,
    booking: booking.rows[0].id,
    adminProfile: admin.rows[0].id,
    classType: types[0].id,
    ...plans.rows[0],
  };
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

/** Adds a class directly, skipping the app's checks, so it can also be in the past. */
export async function createSession(
  db: Client,
  gymId: string,
  { capacity, startsIn = "1 day" }: { capacity: number; startsIn?: string },
): Promise<string> {
  const { rows } = await db.query(
    `insert into public.class_sessions (gym_id, class_type_id, starts_at, duration_minutes, capacity)
     values ($1, private.find_or_add_class_type($1, 'Yoga'), now() + $2::interval, 60, $3) returning id`,
    [gymId, startsIn, capacity],
  );
  return rows[0].id;
}

const giveUnlimited = (db: Client, gymId: string, userId: string) =>
  db.query(
    `insert into public.entitlements (gym_id, profile_id, product_id, starts_on)
     select p.gym_id, p.id, product.id, '2020-01-01'
     from public.gym_profiles p join public.products product on product.gym_id = p.gym_id and product.kind = 'unlimited'
     where p.gym_id = $1 and p.user_id = $2`,
    [gymId, userId],
  );

/** A member with an unlimited plan, or without any. */
export async function addMember(db: Client, gymId: string, { plan = true } = {}): Promise<string> {
  const person = await createPerson(db);
  await db.query("insert into public.gym_profiles (gym_id, user_id, name) values ($1, $2, 'Member')", [gymId, person]);
  if (plan) await giveUnlimited(db, gymId, person);
  return person;
}

/** For tests with simultaneous requests: saves a gym that other connections can see, and removes it afterwards. */
export async function withSavedGym(run: (db: Client, gym: GymFixture) => Promise<void>): Promise<void> {
  const db = await connect();
  const gym = await createGym(db);
  try {
    await run(db, gym);
  } finally {
    await db.query("delete from auth.users where id in (select user_id from public.gym_profiles where gym_id = $1)", [
      gym.id,
    ]);
    await db.query("delete from public.gyms where id = $1", [gym.id]);
    await db.end();
  }
}

/** Sends all requests at the same moment, each on its own connection. Returns "ok" or the error for each. */
export async function allAtOnce(requests: { as: string; sql: string; values: unknown[] }[]): Promise<string[]> {
  const connections = await Promise.all(requests.map(() => connect()));
  try {
    return await Promise.all(
      requests.map(async ({ as, sql, values }, index) => {
        const db = connections[index]!;
        await db.query("begin");
        try {
          await queryAs(db, as, sql, values);
          await db.query("commit");
          return "ok";
        } catch (error) {
          await db.query("rollback");
          return (error as Error).message;
        }
      }),
    );
  } finally {
    await Promise.all(connections.map((db) => db.end()));
  }
}
