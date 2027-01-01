import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import ICAL from "ical.js";
import { writeCalendar, type CalendarFeed } from "@/core/calendar";
import { calendarTexts } from "@/lib/calendar-text";
import {
  addMember,
  createGym,
  createPerson,
  inTransaction,
  queryAs,
  saveAs,
  withSavedGym,
  type GymFixture,
} from "./helpers";

// Next year, so that every date is in the future.
const year = new Date().getFullYear() + 1;

const link = async (db: Client, person: string, replace = false): Promise<string> =>
  (await queryAs(db, person, "select public.create_calendar_token($1) as token", [replace])).rows[0].token;

/** What a calendar app gets: it isn't signed in. */
const feed = async (db: Client, token: string): Promise<CalendarFeed | null> =>
  (await queryAs(db, null, "select public.calendar_feed($1) as feed", [token])).rows[0].feed;

/** The events as a calendar app reads them. */
const events = async (db: Client, token: string) =>
  new ICAL.Component(ICAL.parse(writeCalendar((await feed(db, token))!.events, calendarTexts("en"))))
    .getAllSubcomponents("vevent")
    .map((component) => ({
      uid: component.getFirstPropertyValue("uid") as string,
      title: component.getFirstPropertyValue("summary") as string,
      start: (component.getFirstPropertyValue("dtstart") as ICAL.Time).toJSDate(),
      status: component.getFirstPropertyValue("status") as string,
    }));

const addClass = async (db: Client, gym: GymFixture, startsAt: string, name = "Spin"): Promise<string> =>
  (
    await queryAs(db, gym.admin, "select public.create_session($1, $2, null, $3, 60, 10) as id", [gym.id, name, startsAt])
  ).rows[0].id;

const book = (db: Client, person: string, session: string) =>
  queryAs(db, person, "select public.book_session($1)", [session]);

const move = (db: Client, gym: GymFixture, session: string, startsAt: string) =>
  queryAs(db, gym.admin, "select public.update_session($1, 'Spin', null, $2, 60, 10)", [session, startsAt]);

const cancelByGym = (db: Client, gym: GymFixture, session: string) =>
  queryAs(db, gym.admin, "select public.cancel_session($1, true)", [session]);

/** A member who has booked nothing yet. */
const newMember = async (db: Client, gym: GymFixture) => {
  const member = await addMember(db, gym.id);
  return { member, token: await link(db, member) };
};

describe("the calendar feed", () => {
  it.each([
    ["Europe/Madrid", ["17:00", "16:00", "16:00", "17:00"]],
    ["Atlantic/Canary", ["18:00", "17:00", "17:00", "18:00"]],
  ])("keeps an 18:00 class at 18:00 in %s across both clock changes", (zone, utcTimes) =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      await db.query("update public.gyms set time_zone = $1 where id = $2", [zone, gym.id]);
      const { member, token } = await newMember(db, gym);
      // Before and after the clocks go forward in March, and back in October.
      const dates = [`${year}-03-15`, `${year}-04-15`, `${year}-10-15`, `${year}-11-15`];
      for (const date of dates) await book(db, member, await addClass(db, gym, `${date}T18:00`));

      expect((await events(db, token)).map(({ start }) => start.toISOString())).toEqual(
        dates.map((date, i) => `${date}T${utcTimes[i]}:00.000Z`),
      );
    }),
  );

  it("changes a moved class where it is, and doesn't add another", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { member, token } = await newMember(db, gym);
      const session = await addClass(db, gym, `${year}-07-10T18:00`);
      await book(db, member, session);
      const [before] = await events(db, token);

      await move(db, gym, session, `${year}-07-11T09:00`);
      expect(await events(db, token)).toEqual([{ ...before, start: new Date(`${year}-07-11T07:00:00Z`) }]);
    }));

  it("marks a class the gym cancels, for those who were still booked", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { member, token } = await newMember(db, gym);
      const session = await addClass(db, gym, `${year}-07-10T18:00`);
      await book(db, member, session);
      const [before] = await events(db, token);

      await cancelByGym(db, gym, session);
      expect(await events(db, token)).toEqual([{ ...before, title: "Cancelled: Spin", status: "CANCELLED" }]);
    }));

  it("marks the dates lost when a weekly class is stopped", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const { member, token } = await newMember(db, gym);
      const template: string = (
        await queryAs(
          db,
          gym.admin,
          "select public.create_template($1, 'Spin', null, '{1,2,3,4,5,6,7}', '23:59', 60, 10, current_date) as id",
          [gym.id],
        )
      ).rows[0].id;
      const { rows } = await db.query(
        "select id from public.class_sessions where template_id = $1 and starts_at > now() order by starts_at limit 2",
        [template],
      );
      for (const { id } of rows) await book(db, member, id);
      const before = await events(db, token);
      expect(before).toHaveLength(2);

      await queryAs(db, gym.admin, "select public.stop_template($1, true)", [template]);
      expect((await events(db, token)).map(({ uid, status }) => [uid, status])).toEqual(
        before.map(({ uid }) => [uid, "CANCELLED"]),
      );
    }));

  it("drops a booking the member cancels, even if the gym cancels the class later", () =>
    // Saved, because it matters that these happen at different moments.
    withSavedGym(async (db, gym) => {
      const member = await addMember(db, gym.id);
      const token: string = (await saveAs(db, member, "select public.create_calendar_token() as token")).rows[0].token;
      // Read outside a transaction of the test's own, as queryAs needs one.
      const seen = async () => {
        await db.query("begin");
        try {
          return await events(db, token);
        } finally {
          await db.query("rollback");
        }
      };
      const bookIt = async (): Promise<string> =>
        (await saveAs(db, member, "select public.book_session($1) as id", [gym.session])).rows[0].id;
      const cancelIt = (booking: string) => saveAs(db, member, "select public.cancel_booking($1, true)", [booking]);

      const first = await bookIt();
      const [booked] = await seen();
      await cancelIt(first);
      expect(await seen()).toEqual([]);

      // Booking again brings back the same event, and only one.
      const second = await bookIt();
      expect(await seen()).toEqual([booked]);

      await cancelIt(second);
      await saveAs(db, gym.admin, "select public.cancel_session($1, true)", [gym.session]);
      expect(await seen()).toEqual([]);
    }));

  it("holds the person's own classes, from all their gyms, and nobody else's", () =>
    inTransaction(async (db) => {
      const [first, second] = [await createGym(db), await createGym(db)];
      const { member, token } = await newMember(db, first);
      await db.query("insert into public.gym_profiles (gym_id, user_id, role, name) values ($1, $2, 'admin', 'Both')", [
        second.id,
        member,
      ]);
      await book(db, member, await addClass(db, first, `${year}-07-10T18:00`, "Spin"));
      await book(db, member, await addClass(db, second, `${year}-07-11T18:00`, "Boxing"));
      const other = await newMember(db, first);
      await book(db, other.member, await addClass(db, first, `${year}-07-12T18:00`, "Pilates"));

      expect((await events(db, token)).map(({ title }) => title)).toEqual(["Spin", "Boxing"]);
      expect((await feed(db, token))!.events.map(({ gym }) => gym)).toEqual([first.slug, second.slug]);
      expect((await events(db, other.token)).map(({ title }) => title)).toEqual(["Pilates"]);
    }));
});

describe("a calendar link", () => {
  it("is long, random and different for everyone", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const tokens = [await link(db, gym.member), await link(db, gym.admin), await link(db, gym.instructor)];
      for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(new Set(tokens).size).toBe(3);
      for (const wrong of ["", "0".repeat(64), tokens[0]!.slice(1), tokens[0]!.toUpperCase()]) {
        expect(await feed(db, wrong)).toBeNull();
      }
    }));

  it("stays the same until it is reset, and then the old one is dead", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const old = await link(db, gym.member);
      expect(await link(db, gym.member)).toBe(old);
      const fresh = await link(db, gym.member, true);
      expect(fresh).not.toBe(old);
      expect(await feed(db, old)).toBeNull();
      expect((await feed(db, fresh))!.events).toHaveLength(1);
    }));

  it("can only be seen, made and reset by its owner", () =>
    inTransaction(async (db) => {
      const gym = await createGym(db);
      const token = await link(db, gym.member);
      for (const person of [gym.admin, gym.instructor, await createPerson(db)]) {
        expect((await queryAs(db, person, "select * from public.calendar_tokens")).rows).toEqual([]);
      }
      expect((await queryAs(db, gym.member, "select token from public.calendar_tokens")).rows).toEqual([{ token }]);
      await expect(queryAs(db, null, "select * from public.calendar_tokens")).rejects.toThrow(/permission denied/);
      await expect(queryAs(db, null, "select public.create_calendar_token()")).rejects.toThrow(/permission denied/);
      for (const sql of [
        "update public.calendar_tokens set token = 'x'",
        "delete from public.calendar_tokens",
        "insert into public.calendar_tokens (user_id, token) values (auth.uid(), 'x')",
      ]) {
        await expect(queryAs(db, gym.member, sql)).rejects.toThrow(/permission denied/);
      }
    }));
});
