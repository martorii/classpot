import { timingSafeEqual } from "node:crypto";
import { sendDueAlerts } from "@/core/alerts";
import { alertTransports } from "@/lib/alert-transports";
import { createServiceClient } from "@/lib/supabase";

export const maxDuration = 60;

function authorised(request: Request, secret: string) {
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Called by the database: see supabase/migrations. Not part of the public API. */
export async function POST(request: Request): Promise<Response> {
  const { ALERTS_SECRET } = process.env;
  if (!ALERTS_SECRET) return Response.json({ error: "not_set_up" }, { status: 503 });
  if (!authorised(request, ALERTS_SECRET)) return Response.json({ error: "not_allowed" }, { status: 401 });
  // The database calls the address people use, so links can point to the same one.
  const appUrl = process.env.APP_URL ?? new URL(request.url).origin;
  const result = await sendDueAlerts(createServiceClient(), alertTransports(appUrl));
  return result.ok ? Response.json(result.data) : Response.json({ error: result.error }, { status: 500 });
}
