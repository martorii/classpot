import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { bookAction, cancelBookingAction, joinWaitlistAction, leaveWaitlistAction } from "@/app/[locale]/actions";
import { addDays, dayToDate, localDay } from "@/core/dates";
import type { ClassSession } from "@/core/sessions";
import { Link } from "@/i18n/navigation";
import { ActionForm } from "./action-form";

/** What the week needs to know about each class. */
type TimetableClass = Pick<
  ClassSession,
  "id" | "classType" | "instructor" | "startsAt" | "durationMinutes" | "cancelled"
>;

interface Props<T extends TimetableClass> {
  sessions: T[];
  timeZone: string;
  /** The Monday of the week shown. */
  week: string;
  /** The page's address, for moving between weeks. */
  path: string;
  /** What goes under each class's name and time. */
  children: (session: T) => ReactNode;
  /** Instead of "Timetable". */
  heading?: string;
}

/** One week of classes, day by day, on the gym's own clock. */
export function WeekTimetable<T extends TimetableClass>({ sessions, timeZone, week, path, heading, children }: Props<T>) {
  const t = useTranslations("Classes");
  const format = useFormatter();
  const days = Map.groupBy(sessions, (session) => localDay(new Date(session.startsAt), timeZone));
  const dayName = (day: string, options: { weekday?: "long"; day: "numeric"; month: "long" }) =>
    format.dateTime(dayToDate(day), { ...options, timeZone: "UTC" });
  return (
    <section>
      <h2>{heading ?? t("title")}</h2>
      <nav className="week" aria-label={heading ?? t("title")}>
        <Link href={{ pathname: path, query: { week: addDays(week, -7) } }}>{t("previous")}</Link>
        <span>{t("weekOf", { day: dayName(week, { day: "numeric", month: "long" }) })}</span>
        <Link href={{ pathname: path, query: { week: addDays(week, 7) } }}>{t("next")}</Link>
      </nav>
      {sessions.length === 0 && <p>{t("empty")}</p>}
      {[...days].map(([day, classes]) => (
        <section key={day}>
          <h3>{dayName(day, { weekday: "long", day: "numeric", month: "long" })}</h3>
          {classes.map((session) => (
            <article
              key={session.id}
              aria-label={session.classType}
              className={session.cancelled ? "cancelled" : undefined}
            >
              <div>
                <h4>{session.classType}</h4>
                <small>
                  <time dateTime={session.startsAt}>
                    {format.dateTime(new Date(session.startsAt), {
                      hour: "2-digit",
                      minute: "2-digit",
                      hourCycle: "h23",
                      timeZone,
                    })}
                  </time>
                  {" · "}
                  {t("minutes", { count: session.durationMinutes })}
                  {session.instructor && ` · ${t("with", { name: session.instructor })}`}
                </small>
                {session.cancelled && <p>{t("cancelled")}</p>}
              </div>
              {!session.cancelled && children(session)}
            </article>
          ))}
        </section>
      ))}
    </section>
  );
}

interface BookingProps {
  session: ClassSession;
  timeZone: string;
  now: Date;
  /** Whether booking would use up a credit. */
  usesCredits: boolean;
}

/** Lets a member book the class, or cancel their booking, and says if cancelling loses the credit. */
export function BookingControls({ session, timeZone, now, usesCredits }: BookingProps) {
  const t = useTranslations("Classes");
  const format = useFormatter();
  const cancelBy = new Date(session.cancelBy);
  const isLate = now > cancelBy;
  const spotsLeft = session.capacity - session.booked;
  if (session.myBookingId) {
    return (
      <>
        <p>{t("booked")}</p>
        {session.myBookingUsedCredit && (
          <small>
            {isLate
              ? t("lateToCancel")
              : t("cancelBy", {
                  time: format.dateTime(cancelBy, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                    hour: "2-digit",
                    minute: "2-digit",
                    hourCycle: "h23",
                    timeZone,
                  }),
                })}
          </small>
        )}
        <ActionForm key="cancel" action={cancelBookingAction} submitLabel={t("cancel")} quiet>
          <input type="hidden" name="bookingId" value={session.myBookingId} />
        </ActionForm>
      </>
    );
  }
  const leave = session.onWaitlist && (
    <ActionForm key="leave" action={leaveWaitlistAction} submitLabel={t("leaveWaitlist")} quiet>
      <input type="hidden" name="sessionId" value={session.id} />
    </ActionForm>
  );
  if (spotsLeft <= 0) {
    return (
      <>
        <p>{t("full")}</p>
        {session.onWaitlist && <p>{t("waiting")}</p>}
        {leave || (
          <ActionForm key="join" action={joinWaitlistAction} submitLabel={t("joinWaitlist")} quiet>
            <input type="hidden" name="sessionId" value={session.id} />
          </ActionForm>
        )}
      </>
    );
  }
  return (
    <>
      <p>{t("spots", { count: spotsLeft })}</p>
      {isLate && usesCredits && <small>{t("lateToBook")}</small>}
      <ActionForm key="book" action={bookAction} submitLabel={t("book")}>
        <input type="hidden" name="sessionId" value={session.id} />
      </ActionForm>
      {leave}
    </>
  );
}
