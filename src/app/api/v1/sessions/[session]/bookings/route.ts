import { success } from "@/core/result";
import { bookSession } from "@/core/sessions";
import { apiResponse } from "@/lib/api";

/** Books the person into a class. */
export async function POST(request: Request, { params }: RouteContext<"/api/v1/sessions/[session]/bookings">) {
  const { session } = await params;
  return apiResponse(
    request,
    async (db) => {
      const booked = await bookSession(db, session);
      return booked.ok ? success({ id: booked.data }) : booked;
    },
    201,
  );
}
