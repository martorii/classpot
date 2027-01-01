import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { addMember, createGym, createPerson, createSession, inTransaction, queryAs, type GymFixture } from "./helpers";

const list = "select * from public.list_attendance($1, current_date - 30, current_date + 30)";
const mark = "select public.set_attendance($1, $2)";

interface Listed {
  id: string;
  editable: boolean;
  people: { bookingId: string; name: string; attendance: string | null }[];
}

const listFor = async (db: Client, person: string, gym: GymFixture): Promise<Listed[]> =>
  (await queryAs(db, person, list, [gym.id])).rows;

const profileOf = async (db: Client, gymId: string, userId: string): Promise<string> =>
  (await db.query("select id from public.gym_profiles where gym_id = $1 and user_id = $2", [gymId, userId])).rows[0].id;

/** A class led by this instructor, with the gym's member booked. Returns the class and the booking. */
async function taughtClass(db: Client, gym: GymFixture, instructor: string, startsIn = "-1 hour") {
  const session = await createSession(db, gym.id, { capacity: 10, startsIn });
  await db.query("update public.class_sessions set instructor_id = $1 where id = $2", [
    await profileOf(db, gym.id, instructor),
    session,
  ]);
  const { rows } = await db.query(
    "insert into public.bookings (gym_id, session_id, profile_id) values ($1, $2, $3) returning id",
    [gym.id, session, await profileOf(db, gym.id, gym.member)],
  );
  return { session, booking: rows[0].id as string };
}

async function addInstructor(db: Client, gymId: string): Promise<string> {
  const person = await createPerson(db);
  await db.query(
    "insert into public.gym_profiles (gym_id, user_id, role, name) values ($1, $2, 'instructor', 'Other')",
    [gymId, person],
  );
  return person;
}

const attendanceOf = async (db: Client, booking: string) =>
  (await db.query("select attendance from public.bookings where id = $1", [booking])).rows[0].attendance;

describe("the instructor's view", () => {
  it("has only their own classes, and the admin's has all of them", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const other = await addInstructor(db, gym.id);
      const mine = await taughtClass(db, gym, gym.instructor);
      const theirs = await taughtClass(db, gym, other);

      expect((await listFor(db, gym.instructor, gym)).map((s) => s.id)).toEqual([mine.session]);
      expect((await listFor(db, other, gym)).map((s) => s.id)).toEqual([theirs.session]);
      // Also the class without an instructor that every gym starts with.
      expect((await listFor(db, gym.admin, gym)).map((s) => s.id).sort()).toEqual(
        [gym.session, mine.session, theirs.session].sort(),
      );
      await expect(queryAs(db, gym.instructor, mark, [theirs.booking, "attended"])).rejects.toThrow("booking_not_found");
      expect(await attendanceOf(db, theirs.booking)).toBeNull();
    }));

  it("is closed to members, people from other gyms and signed-out visitors", () =>
    inTransaction(async (db) => {
      const [gym, elsewhere] = [await createGym(db), await createGym(db)];
      const { booking } = await taughtClass(db, gym, gym.instructor);
      for (const person of [gym.member, elsewhere.admin, elsewhere.instructor]) {
        expect(await listFor(db, person, gym)).toEqual([]);
        await expect(queryAs(db, person, mark, [booking, "attended"])).rejects.toThrow("booking_not_found");
      }
      await expect(queryAs(db, null, list, [gym.id])).rejects.toThrow(/permission denied/);
      await expect(queryAs(db, null, mark, [booking, "attended"])).rejects.toThrow(/permission denied/);
    }));

  it("names the people booked and shows nothing about their plans", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { booking, session } = await taughtClass(db, gym, gym.instructor);
      const [listed] = await listFor(db, gym.instructor, gym);
      expect(listed!.people).toEqual([{ bookingId: booking, name: "The member", attendance: null }]);
      expect(Object.keys(listed!).sort()).toEqual(
        "cancelled capacity class_type duration_minutes editable id instructor people started starts_at".split(" "),
      );

      const member = await profileOf(db, gym.id, gym.member);
      expect((await queryAs(db, gym.instructor, "select * from public.list_entitlements($1)", [member])).rows).toEqual([]);
      for (const table of ["entitlements", "credit_periods", "credit_entries", "bookings"]) {
        const { rows } = await queryAs(
          db,
          gym.instructor,
          table === "entitlements"
            ? "select 1 from public.entitlements where profile_id = $1"
            : `select 1 from public.${table} where gym_id = $1`,
          [table === "entitlements" ? member : gym.id],
        );
        expect(rows, table).toEqual([]);
      }
      for (const [sql, values] of [
        ["select public.assign_product($1, $2, current_date, null)", [member, gym.unlimited]],
        ["select public.adjust_credits($1, 1)", [gym.pack]],
        ["select public.end_entitlement($1)", [gym.pack]],
        ["select public.cancel_session($1, true)", [session]],
      ] as const) {
        await expect(queryAs(db, gym.instructor, sql, [...values])).rejects.toThrow("not_allowed");
      }
    }));
});

describe("marking attendance", () => {
  it("never changes anyone's credits", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const member = await addMember(db, gym.id, { plan: false });
      const profile = await profileOf(db, gym.id, member);
      const { rows: packs } = await db.query("select id from public.products where gym_id = $1 and kind = 'pack'", [gym.id]);
      await queryAs(db, gym.admin, "select public.assign_product($1, $2, current_date, null)", [profile, packs[0].id]);
      const session = await createSession(db, gym.id, { capacity: 10 });
      const { rows } = await queryAs(db, member, "select public.book_session($1) as id", [session]);
      await db.query("update public.class_sessions set starts_at = now() - interval '1 hour' where id = $1", [session]);
      const credits = async () =>
        (
          await db.query(
            `select c.balance, count(e.id)::int as entries from public.credit_periods c
             join public.entitlements h on h.id = c.entitlement_id join public.credit_entries e on e.period_id = c.id
             where h.profile_id = $1 group by c.id`,
            [profile],
          )
        ).rows;
      const before = await credits();
      expect(before).toEqual([{ balance: 4, entries: 2 }]);

      for (const value of ["no_show", "attended", "no_show", null]) {
        await queryAs(db, gym.admin, mark, [rows[0].id, value]);
        expect(await attendanceOf(db, rows[0].id)).toBe(value);
        expect(await credits()).toEqual(before);
      }
    }));

  it("waits until the class starts", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { booking } = await taughtClass(db, gym, gym.instructor, "1 minute");
      for (const person of [gym.instructor, gym.admin]) {
        await expect(queryAs(db, person, mark, [booking, "attended"])).rejects.toThrow("session_not_started");
      }
      expect((await listFor(db, gym.instructor, gym))[0]!.editable).toBe(false);
    }));

  it("closes for instructors after 24 hours, and the admin can still correct it", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const recent = await taughtClass(db, gym, gym.instructor, "-23 hours -59 minutes");
      await queryAs(db, gym.instructor, mark, [recent.booking, "no_show"]);

      await db.query("update public.class_sessions set starts_at = now() - interval '24 hours' where id = $1", [
        recent.session,
      ]);
      await expect(queryAs(db, gym.instructor, mark, [recent.booking, "attended"])).rejects.toThrow("attendance_closed");
      expect((await listFor(db, gym.instructor, gym))[0]!.editable).toBe(false);

      await queryAs(db, gym.admin, mark, [recent.booking, "attended"]);
      expect(await attendanceOf(db, recent.booking)).toBe("attended");
      expect((await listFor(db, gym.admin, gym)).find((s) => s.id === recent.session)!.editable).toBe(true);
    }));

  it("is refused for a cancelled booking, which also leaves the list", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { booking } = await taughtClass(db, gym, gym.instructor);
      await db.query("update public.bookings set status = 'cancelled', cancelled_at = now() where id = $1", [booking]);
      await expect(queryAs(db, gym.admin, mark, [booking, "attended"])).rejects.toThrow("booking_not_found");
      expect((await listFor(db, gym.instructor, gym))[0]!.people).toEqual([]);
    }));
});
