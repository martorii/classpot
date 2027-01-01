"use server";

import { revalidatePath } from "next/cache";
import { hasLocale } from "next-intl";
import { getLocale } from "next-intl/server";
import { deletePushSubscription, savePushSubscription, type PushSubscriptionData } from "@/core/alerts";
import { setAttendance, type Attendance } from "@/core/attendance";
import { createCalendarToken } from "@/core/calendar";
import { rememberLanguage, safeNextPath, sendSignInCode, verifySignInCode } from "@/core/auth";
import { acceptInvite, createGym, createInvite, joinGym, setCancellationHours, type InviteRole } from "@/core/gyms";
import type { ErrorCode, Result } from "@/core/result";
import {
  bookSession,
  cancelBooking,
  cancelSession,
  createSession,
  joinWaitlist,
  leaveWaitlist,
  updateSession,
} from "@/core/sessions";
import { adjustCredits, archiveProduct, assignProduct, createProduct, endEntitlement, type NewProduct } from "@/core/plans";
import { routing } from "@/i18n/routing";
import { createTemplate, stopTemplate, updateTemplate } from "@/core/templates";
import { redirect } from "@/i18n/navigation";
import { createPublicClient, createRequestClient } from "@/lib/supabase";

export interface FormState {
  error?: ErrorCode;
  /** Set once the code has been sent. */
  email?: string;
  /** With "has_bookings": how many would be cancelled. */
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

/** For emails and alerts, which are written in the language the person last chose. */
export async function rememberLanguageAction(locale: string) {
  if (!hasLocale(routing.locales, locale)) return;
  const db = await createRequestClient();
  const { data } = await db.auth.getClaims();
  if (data) await rememberLanguage(db, locale);
}

export async function savePhoneAlertsAction(subscription: PushSubscriptionData): Promise<boolean> {
  const db = await createRequestClient();
  const saved = await savePushSubscription(db, subscription);
  if (saved.ok) await rememberLanguage(db, await getLocale());
  return saved.ok;
}

export async function removePhoneAlertsAction(endpoint: string) {
  await deletePushSubscription(await createRequestClient(), endpoint);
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

export async function createCalendarTokenAction(_: FormState, form: FormData): Promise<FormState> {
  const created = await createCalendarToken(await createRequestClient(), form.has("replace"));
  if (!created.ok) return { error: created.error };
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

/** Shows the result, and the gym as it is now: it may have changed since the page was opened. */
function finishGymChange(result: Result<unknown>): FormState {
  revalidatePath("/[locale]/g/[gym]", "layout");
  return result.ok ? {} : { error: result.error, count: result.count };
}

export async function createSessionAction(_: FormState, form: FormData): Promise<FormState> {
  const startsAt = text(form, "startsAt");
  const result = await createSession(await createRequestClient(), text(form, "gymId"), {
    ...classDetails(form),
    startsAt,
  });
  return { ...finishGymChange(result), addedOn: result.ok ? startsAt.slice(0, 10) : undefined };
}

export async function updateSessionAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await updateSession(await createRequestClient(), text(form, "sessionId"), {
      ...classDetails(form),
      startsAt: text(form, "startsAt"),
    }),
  );
}

export async function cancelSessionAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await cancelSession(await createRequestClient(), text(form, "sessionId"), confirmed(form)),
  );
}

export async function createTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await createTemplate(await createRequestClient(), text(form, "gymId"), {
      ...weeklyDetails(form),
      startsOn: text(form, "startsOn"),
    }),
  );
}

export async function updateTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await updateTemplate(await createRequestClient(), text(form, "templateId"), weeklyDetails(form), confirmed(form)),
  );
}

export async function stopTemplateAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await stopTemplate(await createRequestClient(), text(form, "templateId"), confirmed(form)),
  );
}

export async function bookAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(await bookSession(await createRequestClient(), text(form, "sessionId")));
}

export async function joinWaitlistAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(await joinWaitlist(await createRequestClient(), text(form, "sessionId")));
}

export async function leaveWaitlistAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(await leaveWaitlist(await createRequestClient(), text(form, "sessionId")));
}

export async function cancelBookingAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await cancelBooking(await createRequestClient(), text(form, "bookingId"), confirmed(form)),
  );
}

const optionalNumber = (form: FormData, name: string) => (text(form, name) ? Number(text(form, name)) : null);

export async function createProductAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await createProduct(await createRequestClient(), text(form, "gymId"), {
      kind: text(form, "kind") as NewProduct["kind"], // checked by the database, like the rest
      name: text(form, "name"),
      classes: optionalNumber(form, "classes"),
      period: (text(form, "period") || null) as NewProduct["period"],
      validDays: optionalNumber(form, "validDays"),
      classTypeIds: form.getAll("classTypeIds").map(String),
    }),
  );
}

export async function archiveProductAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(await archiveProduct(await createRequestClient(), text(form, "productId")));
}

export async function assignProductAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await assignProduct(await createRequestClient(), text(form, "profileId"), {
      productId: text(form, "productId"),
      startsOn: text(form, "startsOn"),
      endsOn: text(form, "endsOn") || null,
    }),
  );
}

export async function endEntitlementAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(await endEntitlement(await createRequestClient(), text(form, "entitlementId")));
}

export async function adjustCreditsAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await adjustCredits(await createRequestClient(), text(form, "entitlementId"), Number(text(form, "amount"))),
  );
}

export async function setCancellationHoursAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await setCancellationHours(await createRequestClient(), text(form, "gymId"), optionalNumber(form, "hours") ?? NaN),
  );
}

export async function setAttendanceAction(_: FormState, form: FormData): Promise<FormState> {
  return finishGymChange(
    await setAttendance(
      await createRequestClient(),
      text(form, "bookingId"),
      (text(form, "attendance") || null) as Attendance | null, // checked by the database
    ),
  );
}
