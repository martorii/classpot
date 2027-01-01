import { getCalendarFeed, writeCalendar } from "@/core/calendar";
import { calendarTexts } from "@/lib/calendar-text";
import { createPublicClient } from "@/lib/supabase";

const headers = { "Cache-Control": "private, no-store" };

/** Read by calendar apps, which can't sign in: the token in the address is the key. */
export async function GET(_: Request, { params }: RouteContext<"/api/calendar/[token]">) {
  const token = (await params).token.match(/^([0-9a-f]{64})\.ics$/)?.[1];
  const feed = token ? await getCalendarFeed(createPublicClient(), token) : null;
  if (!feed) return new Response("Not found", { status: 404, headers });
  return new Response(writeCalendar(feed.events, calendarTexts(feed.locale)), {
    headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8" },
  });
}
