import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { createSessionClient } from "./lib/supabase";

const localize = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  const renewed: Parameters<ReturnType<typeof localize>["cookies"]["set"]>[] = [];
  const headers: Record<string, string> = {};

  if (request.cookies.getAll().some(({ name }) => name.startsWith("sb-"))) {
    const db = createSessionClient({
      getAll: () => request.cookies.getAll(),
      setAll: (updates, cacheHeaders) => {
        for (const { name, value, options } of updates) {
          request.cookies.set(name, value); // for the page being opened now
          renewed.push([name, value, options]); // for the browser
        }
        Object.assign(headers, cacheHeaders);
      },
    });
    // Renews the session if it is about to expire.
    await db.auth.getClaims();
  }

  const response = localize(request);
  for (const cookie of renewed) response.cookies.set(...cookie);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export const config = { matcher: "/((?!api|_next|_vercel|.*\\..*).*)" };
