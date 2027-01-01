import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { CalendarLink } from "@/components/calendar-link";
import { BookingControls, WeekTimetable } from "@/components/class-list";
import { Page } from "@/components/page";
import { PhoneAlerts } from "@/components/phone-alerts";
import { HeldPlan } from "@/components/plan";
import { getCalendarToken } from "@/core/calendar";
import { addDays, localDay, parseDay, startOfWeek } from "@/core/dates";
import { getGymName, listMyProfiles } from "@/core/gyms";
import { listEntitlements } from "@/core/plans";
import { listSessions } from "@/core/sessions";
import { Link } from "@/i18n/navigation";
import { getSession } from "@/lib/session";
import { joinGymAction } from "../../actions";

export default async function GymPage({ params, searchParams }: PageProps<"/[locale]/g/[gym]">) {
  const { gym: slug } = await params;
  const { db, userId } = await getSession();
  const [gymName, profiles] = await Promise.all([getGymName(db, slug), userId ? listMyProfiles(db, userId) : []]);
  if (!gymName) notFound();
  const mine = profiles.find(({ gym }) => gym.slug === slug);
  const others = profiles.filter(({ gym }) => gym.slug !== slug);
  const timeZone = mine?.gym.time_zone ?? "UTC";
  const now = new Date();
  const today = localDay(now, timeZone);
  const week = startOfWeek(parseDay((await searchParams).week) ?? today);
  const [sessions, plans] = mine
    ? await Promise.all([listSessions(db, mine.gym.id, week, addDays(week, 6)), listEntitlements(db, mine.id)])
    : [[], []];
  const calendarToken = userId && mine ? await getCalendarToken(db, userId) : null;
  const t = await getTranslations("Gym");
  const tRoles = await getTranslations("Roles");
  return (
    <Page signedIn={!!userId}>
      <h1>{gymName}</h1>
      {!userId && (
        <Link href={{ pathname: "/login", query: { next: `/g/${slug}` } }} className="button">
          {t("signInToJoin")}
        </Link>
      )}
      {userId && !mine && (
        <ActionForm action={joinGymAction} submitLabel={t("join")}>
          <input type="hidden" name="slug" value={slug} />
          <label>
            {t("yourName")}
            <input name="name" autoComplete="name" required maxLength={80} />
          </label>
        </ActionForm>
      )}
      {mine && <p>{t("welcome", { name: mine.name, role: tRoles(mine.role) })}</p>}
      {mine && mine.role !== "member" && (
        <p>
          <Link href={`/g/${slug}/attendance`}>{t("attendance")}</Link>
        </p>
      )}
      {mine?.role === "admin" && <Link href={`/g/${slug}/admin`}>{t("manage")}</Link>}
      {mine && (
        <WeekTimetable sessions={sessions} timeZone={timeZone} week={week} path={`/g/${slug}`}>
          {(session) => (
            <BookingControls
              session={session}
              timeZone={timeZone}
              now={now}
              usesCredits={mine.role === "member" && !plans.some(({ kind }) => kind === "unlimited")}
            />
          )}
        </WeekTimetable>
      )}
      {mine?.role === "member" && (
        <section>
          <h2>{t("myPlans")}</h2>
          {plans.length === 0 && <p>{t("noPlans")}</p>}
          {plans.map((held) => (
            <article key={held.id} aria-label={held.name}>
              <HeldPlan held={held} today={today} />
            </article>
          ))}
        </section>
      )}
      {mine && <CalendarLink token={calendarToken} />}
      {mine && process.env.VAPID_PUBLIC_KEY && <PhoneAlerts publicKey={process.env.VAPID_PUBLIC_KEY} />}
      {others.length > 0 && (
        <nav aria-label={t("otherGyms")}>
          <h2>{t("otherGyms")}</h2>
          <ul>
            {others.map(({ gym }) => (
              <li key={gym.id}>
                <Link href={`/g/${gym.slug}`}>{gym.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </Page>
  );
}
