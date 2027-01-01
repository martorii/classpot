import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { ClassTime } from "@/components/class-list";
import { Page } from "@/components/page";
import { listMyProfiles } from "@/core/gyms";
import { listBookedPeople, listSessions } from "@/core/sessions";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import { createSessionAction, setCapacityAction } from "../../../../actions";

export default async function AdminClassesPage({ params }: PageProps<"/[locale]/g/[gym]/admin/classes">) {
  const { gym: slug } = await params;
  const { db, userId } = await requireSession(`/g/${slug}/admin/classes`);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (mine?.role !== "admin") notFound();
  const [sessions, people] = await Promise.all([listSessions(db, mine.gym.id), listBookedPeople(db, mine.gym.id)]);
  const t = await getTranslations("AdminClasses");
  const tClasses = await getTranslations("Classes");
  return (
    <Page signedIn>
      <Link href={`/g/${slug}`}>{mine.gym.name}</Link>
      <h1>{t("title")}</h1>
      <section>
        <h2>{t("add")}</h2>
        <ActionForm action={createSessionAction} submitLabel={t("create")}>
          <input type="hidden" name="gymId" value={mine.gym.id} />
          <label>
            {t("name")}
            <input name="title" required maxLength={80} />
          </label>
          <label>
            {t("startsAt")}
            <input name="startsAt" type="datetime-local" required />
            <small>{t("startsAtHelp")}</small>
          </label>
          <label>
            {t("duration")}
            <input name="duration" type="number" required min={5} max={600} defaultValue={60} />
          </label>
          <label>
            {t("capacity")}
            <input name="capacity" type="number" required min={1} max={500} />
          </label>
        </ActionForm>
      </section>
      <section>
        <h2>{tClasses("title")}</h2>
        {sessions.length === 0 && <p>{tClasses("empty")}</p>}
        {sessions.map((session) => (
          <article key={session.id} aria-label={session.title}>
            <div>
              <h3>{session.title}</h3>
              <ClassTime session={session} timeZone={mine.gym.time_zone} />
              <p>{t("taken", { booked: session.booked, capacity: session.capacity })}</p>
              <ul>
                {(people.get(session.id) ?? []).map((name, index) => (
                  <li key={index}>{name}</li>
                ))}
              </ul>
            </div>
            <ActionForm action={setCapacityAction} submitLabel={t("save")} quiet>
              <input type="hidden" name="sessionId" value={session.id} />
              <label>
                {t("capacity")}
                <input name="capacity" type="number" required min={1} max={500} defaultValue={session.capacity} />
              </label>
            </ActionForm>
          </article>
        ))}
      </section>
    </Page>
  );
}
