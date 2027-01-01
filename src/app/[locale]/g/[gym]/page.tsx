import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { ClassList } from "@/components/class-list";
import { Page } from "@/components/page";
import { getGymName, listMyProfiles } from "@/core/gyms";
import { listSessions } from "@/core/sessions";
import { Link } from "@/i18n/navigation";
import { getSession } from "@/lib/session";
import { joinGymAction } from "../../actions";

export default async function GymPage({ params }: PageProps<"/[locale]/g/[gym]">) {
  const { gym: slug } = await params;
  const { db, userId } = await getSession();
  const [gymName, profiles] = await Promise.all([getGymName(db, slug), userId ? listMyProfiles(db, userId) : []]);
  if (!gymName) notFound();
  const mine = profiles.find(({ gym }) => gym.slug === slug);
  const others = profiles.filter(({ gym }) => gym.slug !== slug);
  const sessions = mine ? await listSessions(db, mine.gym.id) : [];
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
      {mine?.role === "admin" && <Link href={`/g/${slug}/admin`}>{t("manage")}</Link>}
      {mine && <ClassList sessions={sessions} timeZone={mine.gym.time_zone} />}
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
