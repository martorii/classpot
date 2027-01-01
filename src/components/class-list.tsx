import { useFormatter, useTranslations } from "next-intl";
import { bookAction, cancelBookingAction } from "@/app/[locale]/actions";
import type { ClassSession } from "@/core/sessions";
import { ActionForm } from "./action-form";

/** When a class starts, on the gym's own clock. */
export function ClassTime({ session, timeZone }: { session: ClassSession; timeZone: string }) {
  const format = useFormatter();
  const t = useTranslations("Classes");
  const startsAt = format.dateTime(new Date(session.startsAt), {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  });
  return (
    <small>
      <time dateTime={session.startsAt}>{startsAt}</time> · {t("minutes", { count: session.durationMinutes })}
    </small>
  );
}

export function ClassList({ sessions, timeZone }: { sessions: ClassSession[]; timeZone: string }) {
  const t = useTranslations("Classes");
  return (
    <section>
      <h2>{t("title")}</h2>
      {sessions.length === 0 && <p>{t("empty")}</p>}
      {sessions.map((session) => {
        const spotsLeft = session.capacity - session.booked;
        return (
          <article key={session.id} aria-label={session.title}>
            <div>
              <h3>{session.title}</h3>
              <ClassTime session={session} timeZone={timeZone} />
              <p>
                {session.myBookingId ? t("booked") : spotsLeft > 0 ? t("spots", { count: spotsLeft }) : t("full")}
              </p>
            </div>
            {session.myBookingId ? (
              <ActionForm key="cancel" action={cancelBookingAction} submitLabel={t("cancel")} quiet>
                <input type="hidden" name="bookingId" value={session.myBookingId} />
              </ActionForm>
            ) : (
              spotsLeft > 0 && (
                <ActionForm key="book" action={bookAction} submitLabel={t("book")}>
                  <input type="hidden" name="sessionId" value={session.id} />
                </ActionForm>
              )
            )}
          </article>
        );
      })}
    </section>
  );
}
