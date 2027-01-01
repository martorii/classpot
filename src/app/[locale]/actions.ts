"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { safeNextPath, sendSignInCode, verifySignInCode } from "@/core/auth";
import { acceptInvite, createGym, createInvite, joinGym, type InviteRole } from "@/core/gyms";
import type { ErrorCode } from "@/core/result";
import { bookSession, cancelBooking, createSession, setSessionCapacity } from "@/core/sessions";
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

export async function createSessionAction(_: FormState, form: FormData): Promise<FormState> {
  const created = await createSession(await createRequestClient(), {
    gymId: text(form, "gymId"),
    title: text(form, "title"),
    startsAt: text(form, "startsAt"),
    durationMinutes: Number(text(form, "duration")),
    capacity: Number(text(form, "capacity")),
  });
  if (!created.ok) return { error: created.error };
  revalidatePath("/[locale]/g/[gym]", "layout");
  return {};
}

export async function setCapacityAction(_: FormState, form: FormData): Promise<FormState> {
  const changed = await setSessionCapacity(
    await createRequestClient(),
    text(form, "sessionId"),
    Number(text(form, "capacity")),
  );
  if (!changed.ok) return { error: changed.error };
  revalidatePath("/[locale]/g/[gym]", "layout");
  return {};
}

export async function bookAction(_: FormState, form: FormData): Promise<FormState> {
  const booked = await bookSession(await createRequestClient(), text(form, "sessionId"));
  // Also after a failure: the class may have filled up since the page was opened.
  revalidatePath("/[locale]/g/[gym]", "layout");
  return booked.ok ? {} : { error: booked.error };
}

export async function cancelBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const cancelled = await cancelBooking(await createRequestClient(), text(form, "bookingId"));
  revalidatePath("/[locale]/g/[gym]", "layout");
  return cancelled.ok ? {} : { error: cancelled.error };
}
