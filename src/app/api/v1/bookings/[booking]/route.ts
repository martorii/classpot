import { success } from "@/core/result";
import { cancelBooking } from "@/core/sessions";
import { apiResponse } from "@/lib/api";

/** Cancels one of the person's own bookings. */
export async function DELETE(request: Request, { params }: RouteContext<"/api/v1/bookings/[booking]">) {
  const { booking } = await params;
  return apiResponse(request, async (db) => {
    const cancelled = await cancelBooking(db, booking);
    return cancelled.ok ? success({ id: booking }) : cancelled;
  });
}
