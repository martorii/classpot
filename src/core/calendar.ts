import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// The calendar feed, in the iCalendar format (RFC 5545). What goes in it is decided
// by the database: see supabase/migrations.

type Db = SupabaseClient<Database>;

/** One booked class. */
export interface CalendarEvent {
  sessionId: string;
  profileId: string;
  classType: string;
  gym: string;
  instructor: string | null;
  startsAt: string;
  durationMinutes: number;
  /** By the gym. */
  cancelled: boolean;
}

export interface CalendarFeed {
  locale: string;
  events: CalendarEvent[];
}

/** The words of the calendar, in the person's language. */
export interface CalendarTexts {
  name: string;
  cancelled(classType: string): string;
  instructor(name: string): string;
}

/** The token in the person's link, or null if they haven't made one. */
export async function getCalendarToken(db: Db, userId: string): Promise<string | null> {
  const found = rows(await db.from("calendar_tokens").select("token").eq("user_id", userId));
  return found[0]?.token ?? null;
}

/** With "replace", the old link stops working. Without it, an existing one is kept. */
export async function createCalendarToken(db: Db, replace: boolean): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_calendar_token", { replace });
  return error ? failure(error) : success(data);
}

/** Null if the token isn't, or is no longer, anyone's. */
export async function getCalendarFeed(db: Db, token: string): Promise<CalendarFeed | null> {
  const { data, error } = await db.rpc("calendar_feed", { token });
  // An outage must not look like an empty calendar, which would remove the person's classes.
  if (error) throw new Error(error.message);
  return data as CalendarFeed | null;
}

export const calendarPath = (token: string) => `/api/calendar/${token}.ics`;

const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");

/** Lines may be 75 bytes at most. Longer ones go on, after a space, without splitting a character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let folded = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}

/** In UTC, so every calendar shows the right time whatever the clocks do: 20270710T170000Z. */
const utc = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

export function writeCalendar(events: CalendarEvent[], texts: CalendarTexts, now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Classpot//Classpot//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escape(texts.name)}`,
    // How often to look again. Each calendar app decides for itself whether to listen.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const event of events) {
    const start = new Date(event.startsAt);
    lines.push(
      "BEGIN:VEVENT",
      // The same for a class however it changes, so calendars update it instead of adding another.
      `UID:${event.sessionId}.${event.profileId}@classpot`,
      `DTSTAMP:${utc(now)}`,
      `DTSTART:${utc(start)}`,
      `DTEND:${utc(new Date(start.getTime() + event.durationMinutes * 60_000))}`,
      `SUMMARY:${escape(event.cancelled ? texts.cancelled(event.classType) : event.classType)}`,
      `LOCATION:${escape(event.gym)}`,
      ...(event.instructor ? [`DESCRIPTION:${escape(texts.instructor(event.instructor))}`] : []),
      ...(event.cancelled ? ["STATUS:CANCELLED", "TRANSP:TRANSPARENT"] : ["STATUS:CONFIRMED"]),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map((line) => `${fold(line)}\r\n`).join("");
}
