import { failure, type ErrorCode, type Result } from "@/core/result";
import { createTokenClient } from "./supabase";

const statusOf: Partial<Record<ErrorCode, number>> = {
  not_allowed: 403,
  gym_not_found: 404,
  session_not_found: 404,
  booking_not_found: 404,
  session_past: 409,
  session_full: 409,
  spot_available: 409,
  session_cancelled: 409,
  session_not_started: 409,
  attendance_closed: 409,
  already_booked: 409,
  late_cancellation: 409,
  no_plan: 409,
  no_credits: 409,
  unexpected: 500,
};

const respond = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Runs an API request for the person whose access token came with it, as "Authorization: Bearer <token>".
 * Cookies are ignored on purpose, so other websites can't act for someone who is signed in here.
 * Answers with the data, or with { error: <code> }.
 */
export async function apiResponse<T>(
  request: Request,
  run: (db: ReturnType<typeof createTokenClient>, userId: string) => Promise<Result<T>>,
  successStatus = 200,
): Promise<Response> {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return respond({ error: "not_signed_in" }, 401);
  try {
    const db = createTokenClient(token);
    const { data } = await db.auth.getClaims(token).catch(() => ({ data: null }));
    if (!data?.claims.sub) return respond({ error: "not_signed_in" }, 401);
    const result = await run(db, data.claims.sub);
    return result.ok
      ? respond(result.data, successStatus)
      : respond({ error: result.error }, statusOf[result.error] ?? 400);
  } catch (error) {
    return respond({ error: failure({ message: String(error) }).error }, 500);
  }
}
