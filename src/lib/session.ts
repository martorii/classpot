import { getLocale } from "next-intl/server";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import { createRequestClient } from "./supabase";

/** The signed-in person, or null. Checked once per request. */
export const getSession = cache(async () => {
  const db = await createRequestClient();
  const { data } = await db.auth.getClaims();
  return { db, userId: data?.claims.sub ?? null };
});

/** Sends signed-out people to the sign-in page, and back to "path" afterwards. */
export async function requireSession(path: string) {
  const { db, userId } = await getSession();
  if (!userId) {
    return redirect({ href: { pathname: "/login", query: { next: path } }, locale: await getLocale() });
  }
  return { db, userId };
}
