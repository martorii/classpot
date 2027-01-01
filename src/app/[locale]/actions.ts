"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { safeNextPath, sendSignInCode, verifySignInCode } from "@/core/auth";
import { acceptInvite, createGym, createInvite, joinGym, type InviteRole } from "@/core/gyms";
import type { ErrorCode, Result } from "@/core/result";
import { bookSession, cancelBooking, cancelSession, createSession, updateSession } from "@/core/sessions";
import { createTemplate, stopTemplate, updateTemplate } from "@/core/templates";
import { redirect } from "@/i18n/navigation";
import { createPublicClient, createRequestClient } from "@/lib/supabase";

export interface FormState {
  error?: ErrorCode;
  /** Set once the code has been sent. */
  email?: string;
  /** With "has_bookings": how many would be cancelled. Sending the form again confirms it. */
  count?: number;
  /** Set once a one-off class has been added: its date. */
  addedOn?: string;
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

const confirmed = (form: FormData) => form.has("confirmed");

/** The fields that weekly and one-off classes share. Their values are checked by the database. */
const classDetails = (form: FormData) => ({
  classType: text(form, "classType"),
  instructorId: text(form, "instructorId") || null,
  durationMinutes: Number(text(form, "duration")),
  capacity: Number(text(form, "capacity")),
});

const weeklyDetails = (form: FormData) => ({
  ...classDetails(form),
  weekdays: form.getAll("weekdays").map(Number),
  startTime: text(form, "startTime"),
});

/** Shows the result, and the timetable as it is now: it may have changed since the page was opened. */
function finishTimetableChange(result: Result<unknown>): FormState {
  revalidatePath("/[locale]/g/[gym]", "layout");
  return result.ok ? {} : { error: result.error, count: result.count };
}

export async function createSessionAction(_: FormState, form: FormData): Promise<FormState> {
  const startsAt = text(form, "startsAt");
  const result = await createSession(await createRequestClient(), text(form, "gymId"), {
    ...classDetails(form),
    startsAt,
  });
  return { ...finishTimetableChange(result), addedOn: result.ok ? startsAt.slice(0, 10) : undefined };
}

export async function updateSessionAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(
    await updateSession(await createRequestClient(), text(form, "sessionId"), {
      ...classDetails(form),
      startsAt: text(form, "startsAt"),
    }),
  );
}

export async function cancelSessionAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(
    await cancelSession(await createRequestClient(), text(form, "sessionId"), confirmed(form)),
  );
}

export async function createTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(
    await createTemplate(await createRequestClient(), text(form, "gymId"), {
      ...weeklyDetails(form),
      startsOn: text(form, "startsOn"),
    }),
  );
}

export async function updateTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(
    await updateTemplate(await createRequestClient(), text(form, "templateId"), weeklyDetails(form), confirmed(form)),
  );
}

export async function stopTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(
    await stopTemplate(await createRequestClient(), text(form, "templateId"), confirmed(form)),
  );
}

export async function bookAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(await bookSession(await createRequestClient(), text(form, "sessionId")));
}

export async function cancelBookingAction(_: FormState, form: FormData): Promise<FormState> {
  return finishTimetableChange(await cancelBooking(await createRequestClient(), text(form, "bookingId")));
}
