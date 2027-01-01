import { listMyProfiles } from "@/core/gyms";
import { failure, success } from "@/core/result";
import { listSessions } from "@/core/sessions";
import { apiResponse } from "@/lib/api";

/** Upcoming classes in one of the person's gyms. */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/gyms/[gym]/sessions">) {
  const { gym: slug } = await params;
  return apiResponse(request, async (db, userId) => {
    const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
    if (!mine) return failure({ message: "gym_not_found" });
    return success({ timeZone: mine.gym.time_zone, sessions: await listSessions(db, mine.gym.id) });
  });
}
