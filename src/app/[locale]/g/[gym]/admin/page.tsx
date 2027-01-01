import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InviteForm } from "@/components/invite-form";
import { Page } from "@/components/page";
import { listMyProfiles, listOpenInvites, listPeople } from "@/core/gyms";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";

export default async function GymAdminPage({ params }: PageProps<"/[locale]/g/[gym]/admin">) {
  const { gym: slug } = await params;
  const { db, userId } = await requireSession(`/g/${slug}/admin`);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (mine?.role !== "admin") notFound();
  const [people, invites] = await Promise.all([listPeople(db, mine.gym.id), listOpenInvites(db, mine.gym.id)]);
  const t = await getTranslations("Admin");
  const tRoles = await getTranslations("Roles");
  return (
    <Page signedIn>
      <Link href={`/g/${slug}`}>{mine.gym.name}</Link>
      <h1>{t("title")}</h1>
      <p>
        <Link href={`/g/${slug}/admin/classes`}>{t("classes")}</Link>
      </p>
      <p>
        <Link href={`/g/${slug}/admin/plans`}>{t("plans")}</Link>
      </p>
      <section>
        <h2>{t("people")}</h2>
        <ul>
          {people.map((person) => (
            <li key={person.id}>
              <Link href={`/g/${slug}/admin/people/${person.id}`}>{person.name}</Link> <span>{tRoles(person.role)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>{t("invite")}</h2>
        <InviteForm gymId={mine.gym.id} roles={["instructor", "admin"]} />
        {invites.length > 0 && (
          <>
            <h3>{t("openInvites")}</h3>
            <ul>
              {invites.map((invite) => (
                <li key={invite.id}>
                  {invite.email} <span>{tRoles(invite.role)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </Page>
  );
}
