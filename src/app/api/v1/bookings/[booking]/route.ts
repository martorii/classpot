import { success } from "@/core/result";
import { cancelBooking } from "@/core/sessions";
import { apiResponse } from "@/lib/api";

/**
 * Cancels one of the person's own bookings. After the gym's deadline, this fails with
 * "late_cancellation" unless "?acceptLate=true" says that they accept losing the credit.
 */
export async function DELETE(request: Request, { params }: RouteContext<"/api/v1/bookings/[booking]">) {
  const { booking } = await params;
  const acceptLate = new URL(request.url).searchParams.get("acceptLate") === "true";
  return apiResponse(request, async (db) => {
    const cancelled = await cancelBooking(db, booking, acceptLate);
    return cancelled.ok ? success({ id: booking }) : cancelled;
  });
}
