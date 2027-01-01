import { success } from "@/core/result";
import { joinWaitlist, leaveWaitlist } from "@/core/sessions";
import { apiResponse } from "@/lib/api";

type Context = RouteContext<"/api/v1/sessions/[session]/waitlist">;

/** Puts the person on the waitlist of a full class. */
export async function POST(request: Request, { params }: Context) {
  const { session } = await params;
  return apiResponse(
    request,
    async (db) => {
      const joined = await joinWaitlist(db, session);
      return joined.ok ? success({}) : joined;
    },
    201,
  );
}

/** Takes the person off it. */
export async function DELETE(request: Request, { params }: Context) {
  const { session } = await params;
  return apiResponse(request, async (db) => {
    const left = await leaveWaitlist(db, session);
    return left.ok ? success({}) : left;
  });
}
