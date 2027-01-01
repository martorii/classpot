import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { InviteForm } from "@/components/invite-form";
import { Page } from "@/components/page";
import { isPlatformOwner, listAllGyms, timeZones } from "@/core/gyms";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import { createGymAction } from "../actions";

export default async function OwnerPage() {
  const { db, userId } = await requireSession("/owner");
  if (!(await isPlatformOwner(db, userId))) notFound();
  const gyms = await listAllGyms(db);
  const t = await getTranslations("Owner");
  return (
    <Page signedIn>
      <h1>{t("title")}</h1>
      <section>
        <h2>{t("newGym")}</h2>
        <ActionForm action={createGymAction} submitLabel={t("create")}>
          <label>
            {t("name")}
            <input name="name" required maxLength={80} />
          </label>
          <label>
            {t("slug")}
            <input name="slug" required minLength={3} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" />
            <small>{t("slugHelp")}</small>
          </label>
          <label>
            {t("timeZone")}
            <select name="timeZone">
              {timeZones.map((zone) => (
                <option key={zone} value={zone}>
                  {t(`timeZones.${zone}`)}
                </option>
              ))}
            </select>
          </label>
        </ActionForm>
      </section>
      <section>
        <h2>{t("gyms")}</h2>
        {gyms.length === 0 && <p>{t("empty")}</p>}
        {gyms.map((gym) => (
          <article key={gym.id} aria-label={gym.name}>
            <h3>
              <Link href={`/g/${gym.slug}`}>{gym.name}</Link>
            </h3>
            <details>
              <summary>{t("inviteAdmin")}</summary>
              <InviteForm gymId={gym.id} roles={["admin"]} />
            </details>
          </article>
        ))}
      </section>
    </Page>
  );
}
