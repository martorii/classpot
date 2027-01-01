import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { allAtOnce, createGym, inTransaction, queryAs, withSavedGym, type GymFixture } from "./helpers";

interface Weekly {
  type?: string;
  instructor?: string | null;
  weekdays?: number[];
  time?: string;
  capacity?: number;
}

const createSql = "select public.create_template($1, $2, $3, $4, $5, 60, $6, $7) as id";

async function createWeekly(db: Client, gym: GymFixture, weekly: Weekly = {}, startsOn = "2020-01-01") {
  const { type = "Yoga", instructor = null, weekdays = [1, 3], time = "18:00", capacity = 10 } = weekly;
  const { rows } = await queryAs(db, gym.admin, createSql, [
    gym.id,
    type,
    instructor,
    weekdays,
    time,
    capacity,
    startsOn,
  ]);
  return rows[0].id as string;
}

const updateWeekly = (db: Client, gym: GymFixture, template: string, weekly: Weekly, confirmed = false) => {
  const { type = "Yoga", instructor = null, weekdays = [1, 3], time = "18:00", capacity = 10 } = weekly;
  return queryAs(db, gym.admin, "select public.update_template($1, $2, $3, $4, $5, 60, $6, $7)", [
    template,
    type,
    instructor,
    weekdays,
    time,
    capacity,
    confirmed,
  ]);
};

const stop = (db: Client, person: string, template: string, confirmed = false) =>
  queryAs(db, person, "select public.stop_template($1, $2)", [template, confirmed]);

const cancelDate = (db: Client, person: string, session: string, confirmed = false) =>
  queryAs(db, person, "select public.cancel_session($1, $2)", [session, confirmed]);

const book = async (db: Client, person: string, session: string): Promise<string> =>
  (await queryAs(db, person, "select public.book_session($1) as id", [session])).rows[0].id;

/** The weekly class's dates, with times as the gym's clock shows them. */
async function datesOf(db: Client, template: string) {
  const { rows } = await db.query(
    `select s.id, to_char(s.starts_at at time zone g.time_zone, 'YYYY-MM-DD') as day,
       to_char(s.starts_at at time zone g.time_zone, 'ID')::int as weekday,
       to_char(s.starts_at at time zone g.time_zone, 'HH24:MI') as time,
       to_char(s.starts_at at time zone 'UTC', 'HH24:MI') as utc,
       s.capacity, s.edited, s.cancelled_at is not null as cancelled
     from public.class_sessions s join public.gyms g on g.id = s.gym_id
     where s.template_id = $1 order by s.starts_at`,
    [template],
  );
  return rows as {
    id: string;
    day: string;
    weekday: number;
    time: string;
    utc: string;
    capacity: number;
    edited: boolean;
    cancelled: boolean;
  }[];
}

const bookingStatus = async (db: Client, booking: string) =>
  (await db.query("select status from public.bookings where id = $1", [booking])).rows[0].status;

describe("a weekly class", () => {
  it("on Mondays and Wednesdays at 18:00 creates exactly those dates", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym, {}, "2090-01-01");
      expect(await datesOf(db, template)).toEqual([]);
      await db.query("select private.fill_template($1, '2090-01-18')", [template]);
      // 1 January 2090 is a Sunday.
      expect((await datesOf(db, template)).map(({ day, time }) => `${day} ${time}`)).toEqual([
        "2090-01-02 18:00",
        "2090-01-04 18:00",
        "2090-01-09 18:00",
        "2090-01-11 18:00",
        "2090-01-16 18:00",
        "2090-01-18 18:00",
      ]);
    }));

  it("is filled for the coming eight weeks as soon as it is created", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const dates = await datesOf(db, await createWeekly(db, gym));
      expect(dates.length).toBeGreaterThanOrEqual(16);
      expect(dates.length).toBeLessThanOrEqual(17);
      expect(new Set(dates.map(({ weekday }) => weekday))).toEqual(new Set([1, 3]));
    }));

  for (const [zone, winterUtc, summerUtc] of [
    ["Europe/Madrid", "17:00", "16:00"],
    ["Atlantic/Canary", "18:00", "17:00"],
  ]) {
    it(`stays at 18:00 across both clock changes in ${zone}`, () =>
      inTransaction(async (db) => {
        const gym = await createGym(db);
        await db.query("update public.gyms set time_zone = $1 where id = $2", [zone, gym.id]);
        // The clocks change on 26 March and 29 October 2090, both Sundays.
        const template = await createWeekly(db, gym, { weekdays: [6, 7, 1] }, "2090-03-20");
        await db.query("select private.fill_template($1, '2090-11-05')", [template]);
        const dates = await datesOf(db, template);
        expect(new Set(dates.map(({ time }) => time))).toEqual(new Set(["18:00"]));
        const utcOn = (day: string) => dates.find((date) => date.day === day)?.utc;
        expect([utcOn("2090-03-25"), utcOn("2090-03-26")]).toEqual([winterUtc, summerUtc]);
        expect([utcOn("2090-10-28"), utcOn("2090-10-29")]).toEqual([summerUtc, winterUtc]);

        // Changing the time afterwards keeps to the gym's clock too.
        await updateWeekly(db, gym, template, { weekdays: [6, 7, 1], time: "19:30" });
        expect(new Set((await datesOf(db, template)).map(({ time }) => time))).toEqual(new Set(["19:30"]));
      }));
  }

  it("never gets a date twice, even when filled again or at the same moment", () =>
    withSavedGym(async (db, gym) => {
      await db.query("begin");
      const template = await createWeekly(db, gym);
      await db.query("commit");
      const before = await datesOf(db, template);
      await db.query("select private.fill_all_templates()");
      expect(await datesOf(db, template)).toEqual(before);

      await db.query("delete from public.class_sessions where template_id = $1", [template]);
      // Saving without changes also fills in missing dates.
      const save = {
        as: gym.admin,
        sql: "select public.update_template($1, 'Yoga', null, '{1,3}', '18:00', 60, 10, false)",
        values: [template],
      };
      expect(new Set(await allAtOnce(Array.from({ length: 5 }, () => save)))).toEqual(new Set(["ok"]));
      expect((await datesOf(db, template)).map(({ day }) => day)).toEqual(before.map(({ day }) => day));
    }));

  it("keeps getting new dates every night", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      const before = await datesOf(db, template);
      await db.query("delete from public.class_sessions where id = $1", [before.at(-1)!.id]);
      const { rows } = await db.query("select command from cron.job where jobname = 'fill-timetable' and active");
      expect(rows).toHaveLength(1);
      await db.query(rows[0].command);
      expect((await datesOf(db, template)).map(({ day }) => day)).toEqual(before.map(({ day }) => day));
    }));
});

describe("changing one date", () => {
  it("affects only that date, and later weekly changes leave it alone", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      const before = await datesOf(db, template);
      const [, edited, cancelled] = before;
      await queryAs(db, gym.admin, "select public.update_session($1, 'Pilates', $2, $3, 45, 4)", [
        edited!.id,
        gym.adminProfile,
        `${edited!.day} 20:15`,
      ]);
      await cancelDate(db, gym.admin, cancelled!.id);

      const after = await datesOf(db, template);
      const unchanged = (date: { id: string }) => date.id !== edited!.id && date.id !== cancelled!.id;
      expect(after.filter(unchanged)).toEqual(before.filter(unchanged));
      expect(after.find(({ id }) => id === edited!.id)).toMatchObject({ time: "20:15", capacity: 4, edited: true });
      expect(after.find(({ id }) => id === cancelled!.id)).toMatchObject({ time: "18:00", cancelled: true });

      await updateWeekly(db, gym, template, { time: "19:00", capacity: 12 });
      const updated = await datesOf(db, template);
      expect(updated).toHaveLength(after.length);
      for (const date of updated) {
        if (date.id === edited!.id) expect(date).toMatchObject({ time: "20:15", capacity: 4 });
        else if (date.id === cancelled!.id) expect(date).toMatchObject({ time: "18:00", cancelled: true });
        else expect(date).toMatchObject({ time: "19:00", capacity: 12 });
      }
    }));

  it("can cancel it, after a warning if people have booked", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await expect(cancelDate(db, gym.admin, gym.session)).rejects.toMatchObject({
        message: "has_bookings",
        detail: "1",
      });
      await cancelDate(db, gym.admin, gym.session, true);
      expect(await bookingStatus(db, gym.booking)).toBe("cancelled");
      await expect(book(db, gym.member, gym.session)).rejects.toThrow("session_cancelled");
      await expect(cancelDate(db, gym.admin, gym.session, true)).rejects.toThrow("session_cancelled");
      const { rows } = await queryAs(
        db,
        gym.member,
        "select * from public.list_sessions($1, current_date, current_date + 2)",
        [gym.id],
      );
      expect(rows).toMatchObject([{ id: gym.session, cancelled: true, booked: 0, my_booking_id: null }]);
    }));
});

describe("changing the weekly class", () => {
  it("to other days warns about bookings, cancels those dates, and can be undone", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      const before = await datesOf(db, template);
      const monday = before.find(({ weekday }) => weekday === 1)!;
      const wednesday = before.find(({ weekday }) => weekday === 3)!;
      const [lost, kept] = [await book(db, gym.member, monday.id), await book(db, gym.member, wednesday.id)];

      await expect(updateWeekly(db, gym, template, { weekdays: [3, 5] })).rejects.toMatchObject({
        message: "has_bookings",
        detail: "1",
      });
      expect(await datesOf(db, template)).toEqual(before);

      await updateWeekly(db, gym, template, { weekdays: [3, 5] }, true);
      expect(new Set((await datesOf(db, template)).map(({ weekday }) => weekday))).toEqual(new Set([3, 5]));
      expect([await bookingStatus(db, lost), await bookingStatus(db, kept)]).toEqual(["cancelled", "confirmed"]);

      await updateWeekly(db, gym, template, {});
      expect((await datesOf(db, template)).map(({ day }) => day)).toEqual(before.map(({ day }) => day));
    }));

  it("can't leave any date with fewer spots than bookings", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      const before = await datesOf(db, template);
      await book(db, gym.member, before[4]!.id);
      await book(db, gym.instructor, before[4]!.id);
      await expect(updateWeekly(db, gym, template, { capacity: 1 })).rejects.toThrow("capacity_below_bookings");
      expect(await datesOf(db, template)).toEqual(before);
    }));
});

describe("stopping a weekly class", () => {
  it("warns first if there are future bookings, then ends every future date", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      const dates = await datesOf(db, template);
      const bookings = [await book(db, gym.member, dates[2]!.id), await book(db, gym.instructor, dates[5]!.id)];

      await expect(stop(db, gym.admin, template)).rejects.toMatchObject({ message: "has_bookings", detail: "2" });
      expect(await datesOf(db, template)).toEqual(dates);

      await stop(db, gym.admin, template, true);
      for (const booking of bookings) expect(await bookingStatus(db, booking)).toBe("cancelled");
      await db.query("select private.fill_all_templates()");
      expect(await datesOf(db, template)).toEqual([]);
      const { rows } = await db.query(
        "select id from public.class_sessions where id = any($1) and cancelled_at is not null",
        [dates.map(({ id }) => id)],
      );
      // Members who had booked still see the class, marked as cancelled.
      expect(rows.map(({ id }) => id).sort()).toEqual([dates[2]!.id, dates[5]!.id].sort());
      await expect(stop(db, gym.admin, template, true)).rejects.toThrow("template_stopped");
    }));

  it("needs no confirmation if nobody has booked", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const template = await createWeekly(db, gym);
      await stop(db, gym.admin, template);
      expect(await datesOf(db, template)).toEqual([]);
    }));

  it("leaves no booking behind when people book at the same moment", () =>
    withSavedGym(async (db, gym) => {
      await db.query("begin");
      const template = await createWeekly(db, gym);
      await db.query("commit");
      const dates = await datesOf(db, template);
      const requests = dates.slice(0, 15).map(({ id }) => ({
        as: gym.member,
        sql: "select public.book_session($1)",
        values: [id] as unknown[],
      }));
      requests.splice(7, 0, { as: gym.admin, sql: "select public.stop_template($1, true)", values: [template] });
      expect((await allAtOnce(requests))[7]).toBe("ok");
      const { rows } = await db.query(
        `select 1 from public.bookings b join public.class_sessions s on s.id = b.session_id
         where b.status = 'confirmed' and s.gym_id = $1 and s.id <> $2`,
        [gym.id, gym.session],
      );
      expect(rows).toEqual([]);
    }));
});

describe("the timetable", () => {
  it("can only be changed by the gym's own admin", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const template = await createWeekly(db, gym);
      for (const person of [gym.instructor, gym.member, other.admin]) {
        const asPerson = { ...gym, admin: person };
        await expect(createWeekly(db, asPerson)).rejects.toThrow("not_allowed");
        await expect(updateWeekly(db, asPerson, template, {}, true)).rejects.toThrow("not_allowed");
        await expect(stop(db, person, template, true)).rejects.toThrow("not_allowed");
        await expect(cancelDate(db, person, gym.session, true)).rejects.toThrow("not_allowed");
      }
    }));

  it("only accepts valid days and instructors from the same gym", () =>
    inTransaction(async (db) => {
      const [gym, other] = [await createGym(db), await createGym(db)];
      const { rows } = await db.query("select id from public.gym_profiles where user_id = $1", [gym.member]);
      for (const weekly of [
        { weekdays: [] },
        { weekdays: [0] },
        { weekdays: [8] },
        { type: " " },
        { instructor: other.adminProfile },
        { instructor: rows[0].id },
      ]) {
        await expect(createWeekly(db, gym, weekly)).rejects.toThrow("invalid_input");
      }
    }));

  it("reuses a class type whatever its capitals", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await createWeekly(db, gym, { type: " YOGA " });
      const { rows } = await db.query("select name from public.class_types where gym_id = $1", [gym.id]);
      expect(rows).toEqual([{ name: "Yoga" }]);
    }));
});
