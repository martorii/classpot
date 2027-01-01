import { listAttendance } from "@/core/attendance";
import { addDays, localDay, parseDay } from "@/core/dates";
import { listMyProfiles } from "@/core/gyms";
import { failure, success } from "@/core/result";
import { apiResponse } from "@/lib/api";

const longestRange = 62;

/**
 * Classes that an instructor or admin takes attendance for, with who is booked. "from" and "to"
 * are days on the gym's calendar, such as 2027-01-31, both included. Without them, it covers today.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/gyms/[gym]/attendance">) {
  const { gym: slug } = await params;
  const query = new URL(request.url).searchParams;
  return apiResponse(request, async (db, userId) => {
    const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
    if (!mine) return failure({ message: "gym_not_found" });
    if (mine.role === "member") return failure({ message: "not_allowed" });
    const timeZone = mine.gym.time_zone;
    const from = query.has("from") ? parseDay(query.get("from")) : localDay(new Date(), timeZone);
    const to = query.has("to") ? parseDay(query.get("to")) : from;
    if (!from || !to || to > addDays(from, longestRange)) return failure({ message: "invalid_input" });
    return success({ timeZone, sessions: await listAttendance(db, mine.gym.id, from, to) });
  });
}
