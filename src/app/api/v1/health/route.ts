import { isDatabaseReachable } from "@/core/health";
import { createPublicClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const reachable = await isDatabaseReachable(async (signal) => {
    const { data, error } = await createPublicClient().rpc("health_check").abortSignal(signal);
    if (error) console.error("Health check failed:", error.message);
    return data === true;
  });
  return Response.json(
    { database: reachable ? "ok" : "unreachable", region: process.env.VERCEL_REGION ?? "local" },
    { status: reachable ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
