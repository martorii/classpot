"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { safeNextPath, sendSignInCode, verifySignInCode } from "@/core/auth";
import { acceptInvite, createGym, createInvite, joinGym, type InviteRole } from "@/core/gyms";
import type { ErrorCode } from "@/core/result";
import { redirect } from "@/i18n/navigation";
import { createPublicClient, createRequestClient } from "@/lib/supabase";

export interface FormState {
  error?: ErrorCode;
  /** Set once the code has been sent. */
  email?: string;
  /** Set once an invite has been created. */
  invitePath?: string;
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function signInAction(state: FormState, form: FormData): Promise<FormState> {
  const locale = await getLocale();
  if (!state.email) {
    const email = text(form, "email");
    // Not the request client: it would leave cookies behind that only sign-in links need.
    const sent = await sendSignInCode(createPublicClient(), email, locale);
    return sent.ok ? { email } : { error: sent.error };
  }
  const db = await createRequestClient();
  const verified = await verifySignInCode(db, state.email, text(form, "code"), locale);
  if (!verified.ok) return { ...state, error: verified.error };
  return redirect({ href: safeNextPath(form.get("next")), locale });
}

export async function signOutAction() {
  const db = await createRequestClient();
  await db.auth.signOut({ scope: "local" });
  redirect({ href: "/", locale: await getLocale() });
}

export async function createGymAction(_: FormState, form: FormData): Promise<FormState> {
  const created = await createGym(await createRequestClient(), {
    slug: text(form, "slug"),
    name: text(form, "name"),
    timeZone: text(form, "timeZone"),
  });
  if (!created.ok) return { error: created.error };
  revalidatePath("/[locale]/owner", "page");
  return {};
}

export async function createInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const created = await createInvite(await createRequestClient(), {
    gymId: text(form, "gymId"),
    email: text(form, "email"),
    role: text(form, "role") as InviteRole, // checked by the database
  });
  if (!created.ok) return { error: created.error };
  revalidatePath("/[locale]/g/[gym]/admin", "page");
  return { invitePath: `/invite/${created.data}` };
}

export async function acceptInviteAction(_: FormState, form: FormData): Promise<FormState> {
  const accepted = await acceptInvite(await createRequestClient(), text(form, "token"), text(form, "name"));
  if (!accepted.ok) return { error: accepted.error };
  return redirect({ href: `/g/${accepted.data}`, locale: await getLocale() });
}

export async function joinGymAction(_: FormState, form: FormData): Promise<FormState> {
  const joined = await joinGym(await createRequestClient(), text(form, "slug"), text(form, "name"));
  if (!joined.ok) return { error: joined.error };
  revalidatePath("/[locale]/g/[gym]", "page");
  return {};
}
