/** Reasons an action can fail. Each has a text in the "Errors" section of the translations. */
export const errorCodes = [
  "not_allowed",
  "invalid_input",
  "slug_taken",
  "gym_not_found",
  "invite_invalid",
  "invite_wrong_email",
  "session_not_found",
  "session_past",
  "session_full",
  "spot_available",
  "already_booked",
  "no_plan",
  "no_credits",
  "booking_not_found",
  "late_cancellation",
  "session_cancelled",
  "capacity_below_bookings",
  "has_bookings",
  "session_not_started",
  "attendance_closed",
  "template_stopped",
  "product_not_found",
  "not_enough_credits",
  "code_invalid",
  "too_many_attempts",
  "unexpected",
] as const;

export type ErrorCode = (typeof errorCodes)[number];
export type Result<T> = { ok: true; data: T } | Failure;
/** "count" says how many bookings a "has_bookings" warning is about. */
export type Failure = { ok: false; error: ErrorCode; count?: number };

export function success<T>(data: T): Result<T> {
  return { ok: true, data };
}

/** Database functions report failures as one of our codes. Anything else is a bug or an outage. */
export function failure({ message, code, details }: { message: string; code?: string; details?: string }): Failure {
  // Something that isn't a valid ID, date or number.
  if (code?.startsWith("22")) return { ok: false, error: "invalid_input" };
  if (message === "has_bookings") return { ok: false, error: message, count: Number(details) };
  const error = errorCodes.find((known) => known === message);
  if (!error) console.error("Unexpected failure:", message);
  return { ok: false, error: error ?? "unexpected" };
}

/** For reads. They fail only on a bug or an outage, so this throws instead of returning a Result. */
export function rows<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error || data === null) throw new Error(error?.message ?? "No data");
  return data;
}
