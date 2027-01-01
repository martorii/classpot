import { setAttendance, type Attendance } from "@/core/attendance";
import { failure, success } from "@/core/result";
import { apiResponse } from "@/lib/api";

/** Takes { "attendance": "attended" | "no_show" | null }. Null clears the mark. */
export async function PUT(request: Request, { params }: RouteContext<"/api/v1/bookings/[booking]/attendance">) {
  const { booking } = await params;
  return apiResponse(request, async (db) => {
    const body = (await request.json().catch(() => null)) as { attendance?: Attendance | null } | null;
    // A missing value must not clear the mark. The database checks the rest.
    if (body?.attendance === undefined) return failure({ message: "invalid_input" });
    const marked = await setAttendance(db, booking, body.attendance);
    return marked.ok ? success({ id: booking, attendance: body.attendance }) : marked;
  });
}
