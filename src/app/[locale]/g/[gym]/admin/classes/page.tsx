import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { ClassFields, WeeklyFields, WeeklySummary } from "@/components/class-fields";
import { WeekTimetable } from "@/components/class-list";
import { OneOffClassForm } from "@/components/one-off-class-form";
import { Page } from "@/components/page";
import { addDays, localDateTime, localDay, parseDay, startOfWeek } from "@/core/dates";
import { listInstructors, listMyProfiles } from "@/core/gyms";
import { listBookedPeople, listSessions } from "@/core/sessions";
import { listClassTypes, listTemplates } from "@/core/templates";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import {
  cancelSessionAction,
  createTemplateAction,
  stopTemplateAction,
  updateSessionAction,
  updateTemplateAction,
} from "../../../../actions";

export default async function AdminClassesPage({
  params,
  searchParams,
}: PageProps<"/[locale]/g/[gym]/admin/classes">) {
  const { gym: slug } = await params;
  const path = `/g/${slug}/admin/classes`;
  const { db, userId } = await requireSession(path);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (mine?.role !== "admin") notFound();
  const { id: gymId, time_zone: timeZone } = mine.gym;
  const today = localDay(new Date(), timeZone);
  const week = startOfWeek(parseDay((await searchParams).week) ?? today);
  const [sessions, templates, classTypes, instructors] = await Promise.all([
    listSessions(db, gymId, week, addDays(week, 6)),
    listTemplates(db, gymId),
    listClassTypes(db, gymId),
    listInstructors(db, gymId),
  ]);
  const people = await listBookedPeople(
    db,
    sessions.map(({ id }) => id),
  );
  // The edit forms have keys made of their values, so that a saved change gives a fresh form.
  const choices = { classTypes, instructors };
  const t = await getTranslations("AdminClasses");
  return (
    <Page signedIn>
      <Link href={`/g/${slug}`}>{mine.gym.name}</Link>
      <h1>{t("title")}</h1>
      <details>
        <summary>{t("addWeekly")}</summary>
        <ActionForm action={createTemplateAction} submitLabel={t("create")}>
          <input type="hidden" name="gymId" value={gymId} />
          <ClassFields choices={choices} />
          <WeeklyFields />
          <label>
            {t("startsOn")}
            <input name="startsOn" type="date" required defaultValue={today} />
          </label>
        </ActionForm>
      </details>
      <details>
        <summary>{t("addOneOff")}</summary>
        <OneOffClassForm>
          <input type="hidden" name="gymId" value={gymId} />
          <ClassFields choices={choices} />
          <label>
            {t("startsAt")}
            <input name="startsAt" type="datetime-local" required />
            <small>{t("startsAtHelp")}</small>
          </label>
        </OneOffClassForm>
      </details>
      <section>
        <h2>{t("weekly")}</h2>
        {templates.length === 0 && <p>{t("noWeekly")}</p>}
        {templates.map((template) => (
          <article key={template.id} aria-label={template.classType}>
            <div>
              <h3>{template.classType}</h3>
              <WeeklySummary weekly={template} />
            </div>
            <details>
              <summary>{t("change")}</summary>
              <p>{t("changeWeeklyHelp")}</p>
              <ActionForm key={JSON.stringify(template)} action={updateTemplateAction} submitLabel={t("save")}>
                <input type="hidden" name="templateId" value={template.id} />
                <ClassFields choices={choices} current={template} />
                <WeeklyFields current={template} />
              </ActionForm>
              <ActionForm action={stopTemplateAction} submitLabel={t("stop")} quiet>
                <input type="hidden" name="templateId" value={template.id} />
              </ActionForm>
            </details>
          </article>
        ))}
      </section>
      <WeekTimetable sessions={sessions} timeZone={timeZone} week={week} path={path}>
        {(session) => (
          <>
            <div>
              <p>{t("taken", { booked: session.booked, capacity: session.capacity })}</p>
              <ul>
                {(people.get(session.id) ?? []).map((name, index) => (
                  <li key={index}>{name}</li>
                ))}
              </ul>
            </div>
            <details>
              <summary>{t("changeDate")}</summary>
              <ActionForm
                key={JSON.stringify([session.classType, session.instructorId, session.startsAt, session.durationMinutes])}
                action={updateSessionAction}
                submitLabel={t("save")}
              >
                <input type="hidden" name="sessionId" value={session.id} />
                <ClassFields choices={choices} current={session} />
                <label>
                  {t("startsAt")}
                  <input
                    name="startsAt"
                    type="datetime-local"
                    required
                    defaultValue={localDateTime(new Date(session.startsAt), timeZone)}
                  />
                  <small>{t("startsAtHelp")}</small>
                </label>
              </ActionForm>
              <ActionForm action={cancelSessionAction} submitLabel={t("cancelDate")} quiet>
                <input type="hidden" name="sessionId" value={session.id} />
              </ActionForm>
            </details>
          </>
        )}
      </WeekTimetable>
    </Page>
  );
}
