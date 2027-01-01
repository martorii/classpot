import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "./database.types";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const credentials = () => [required("SUPABASE_URL"), required("SUPABASE_PUBLISHABLE_KEY")] as const;

/** Signed-out access only. The database's own access rules apply. */
export function createPublicClient() {
  return createClient<Database>(...credentials(), { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Sees and does everything. Only for background jobs, never for anything a person asks for. */
export function createServiceClient() {
  return createClient<Database>(required("SUPABASE_URL"), required("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Acts as the person the access token belongs to. For apps that call the API. */
export function createTokenClient(token: string) {
  return createClient<Database>(...credentials(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** Acts as the person whose session is in the cookies. The database's own access rules apply. */
export function createSessionClient(cookieMethods: CookieMethodsServer) {
  return createServerClient<Database>(...credentials(), {
    cookies: cookieMethods,
    // The browser never talks to Supabase directly, so scripts don't need the session.
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
  });
}

/** For pages and form actions. */
export async function createRequestClient() {
  const store = await cookies();
  return createSessionClient({
    getAll: () => store.getAll(),
    setAll: (updates) => {
      try {
        for (const { name, value, options } of updates) store.set(name, value, options);
      } catch {
        // Pages can't set cookies, only form actions can. src/proxy.ts renews sessions for pages.
      }
    },
  });
}
