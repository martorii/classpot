import { getTranslations } from "next-intl/server";
import { Page } from "@/components/page";
import { isPlatformOwner, listMyProfiles } from "@/core/gyms";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";

export default async function MyGymsPage() {
  const { db, userId } = await requireSession("/gyms");
  const [profiles, owner] = await Promise.all([listMyProfiles(db, userId), isPlatformOwner(db, userId)]);
  const t = await getTranslations("MyGyms");
  const tRoles = await getTranslations("Roles");
  return (
    <Page signedIn>
      <h1>{t("title")}</h1>
      {profiles.length === 0 && <p>{t("empty")}</p>}
      <ul>
        {profiles.map(({ gym, role }) => (
          <li key={gym.id}>
            <Link href={`/g/${gym.slug}`}>{gym.name}</Link> <span>{tRoles(role)}</span>
          </li>
        ))}
      </ul>
      {owner && <Link href="/owner">{t("owner")}</Link>}
    </Page>
  );
}
