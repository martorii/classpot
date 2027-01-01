import { listMyProfiles } from "@/core/gyms";
import { listEntitlements } from "@/core/plans";
import { failure, success } from "@/core/result";
import { apiResponse } from "@/lib/api";

/** The plans and packs the person has in one of their gyms, with the classes left. */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/gyms/[gym]/plans">) {
  const { gym: slug } = await params;
  return apiResponse(request, async (db, userId) => {
    const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
    if (!mine) return failure({ message: "gym_not_found" });
    return success({ plans: await listEntitlements(db, mine.id) });
  });
}
