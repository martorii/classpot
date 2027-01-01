import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { WeekTimetable } from "@/components/class-list";
import { Page } from "@/components/page";
import { listAttendance, type Attendee } from "@/core/attendance";
import { addDays, localDay, parseDay, startOfWeek } from "@/core/dates";
import { listMyProfiles } from "@/core/gyms";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import { setAttendanceAction } from "../../../actions";

const marks = ["attended", "no_show"] as const;

export default async function AttendancePage({ params, searchParams }: PageProps<"/[locale]/g/[gym]/attendance">) {
  const { gym: slug } = await params;
  const { db, userId } = await requireSession(`/g/${slug}/attendance`);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (!mine || mine.role === "member") notFound();
  const timeZone = mine.gym.time_zone;
  const week = startOfWeek(parseDay((await searchParams).week) ?? localDay(new Date(), timeZone));
  const sessions = await listAttendance(db, mine.gym.id, week, addDays(week, 6));
  const t = await getTranslations("Attendance");

  const person = ({ bookingId, name, attendance }: Attendee, editable: boolean) => (
    <li key={bookingId} aria-label={name}>
      {name}
      {!editable && attendance && <span>{t(attendance)}</span>}
      {editable && (
        <div>
          {marks.map((mark) => (
            <ActionForm
              key={mark}
              action={setAttendanceAction}
              submitLabel={t(mark)}
              pressed={attendance === mark}
              quiet
            >
              <input type="hidden" name="bookingId" value={bookingId} />
              {/* Pressing the chosen one again clears it. */}
              <input type="hidden" name="attendance" value={attendance === mark ? "" : mark} />
            </ActionForm>
          ))}
        </div>
      )}
    </li>
  );

  return (
    <Page signedIn>
      <Link href={`/g/${slug}`}>{mine.gym.name}</Link>
      <h1>{t("title")}</h1>
      <WeekTimetable
        sessions={sessions}
        timeZone={timeZone}
        week={week}
        path={`/g/${slug}/attendance`}
        heading={t(mine.role === "admin" ? "allClasses" : "myClasses")}
      >
        {(session) => (
          <div className="attendance">
            <p>{t("booked", { count: session.people.length })}</p>
            {!session.started && <small>{t("notStarted")}</small>}
            {session.started && !session.editable && <small>{t("closed")}</small>}
            <ul>{session.people.map((attendee) => person(attendee, session.editable))}</ul>
          </div>
        )}
      </WeekTimetable>
    </Page>
  );
}
