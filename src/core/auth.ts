import type { Database } from "@/lib/database.types";
import type { AuthError, SupabaseClient } from "@supabase/supabase-js";
import { failure, success, type Result } from "./result";

type Db = SupabaseClient<Database>;

function authFailure(error: AuthError) {
  if (error.status === 429) return failure({ message: "too_many_attempts" });
  if (error.code === "otp_expired") return failure({ message: "code_invalid" });
  if (error.code === "validation_failed" || error.code === "email_address_invalid") return failure({ message: "invalid_input" });
  return failure({ message: error.message });
}

/** Emails a one-time code. The answer is the same whether or not the address is known. */
export async function sendSignInCode(db: Db, email: string, locale: string): Promise<Result<null>> {
  // The language is stored with the login so that emails can use it.
  const { error } = await db.auth.signInWithOtp({ email, options: { data: { locale } } });
  return error ? authFailure(error) : success(null);
}

export async function verifySignInCode(db: Db, email: string, code: string, locale: string): Promise<Result<null>> {
  const { data, error } = await db.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) return authFailure(error);
  if (data.user && data.user.user_metadata.locale !== locale) await rememberLanguage(db, locale);
  return success(null);
}

/** Stored with the login, for emails and alerts. */
export async function rememberLanguage(db: Db, locale: string): Promise<void> {
  const { error } = await db.auth.updateUser({ data: { locale } });
  if (error) console.error("Could not remember the language:", error.message);
}

/** Where to go after signing in. Only plain paths inside the app, so a link can't send people elsewhere. */
export function safeNextPath(next: unknown): string {
  return typeof next === "string" && /^\/[a-z0-9][a-z0-9/-]*$/.test(next) ? next : "/gyms";
}
