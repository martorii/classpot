import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { HeldPlan } from "@/components/plan";
import { localDay } from "@/core/dates";
import { listMyProfiles, listPeople } from "@/core/gyms";
import { listCreditHistory, listEntitlements, listProducts } from "@/core/plans";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import { adjustCreditsAction, assignProductAction, endEntitlementAction } from "../../../../../actions";

export default async function AdminPersonPage({ params }: PageProps<"/[locale]/g/[gym]/admin/people/[person]">) {
  const { gym: slug, person: personId } = await params;
  const { db, userId } = await requireSession(`/g/${slug}/admin/people/${personId}`);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (mine?.role !== "admin") notFound();
  const person = (await listPeople(db, mine.gym.id)).find(({ id }) => id === personId);
  if (!person) notFound();
  const [held, products, history] = await Promise.all([
    listEntitlements(db, person.id),
    listProducts(db, mine.gym.id),
    listCreditHistory(db, person.id),
  ]);
  const timeZone = mine.gym.time_zone;
  const today = localDay(new Date(), timeZone);
  const t = await getTranslations("AdminPerson");
  const tRoles = await getTranslations("Roles");
  const format = await getFormatter();
  const moment = (value: string) =>
    format.dateTime(new Date(value), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    });
  return (
    <Page signedIn>
      <Link href={`/g/${slug}/admin`}>{mine.gym.name}</Link>
      <h1>{person.name}</h1>
      <p>{tRoles(person.role)}</p>
      {person.role !== "member" && <p>{t("staff")}</p>}
      <section>
        <h2>{t("plans")}</h2>
        {held.length === 0 && <p>{t("noPlans")}</p>}
        {held.map((plan) => (
          <article key={plan.id} aria-label={plan.name}>
            <HeldPlan held={plan} today={today} />
            <details>
              <summary>{t("change")}</summary>
              {plan.kind === "pack" && (
                <ActionForm action={adjustCreditsAction} submitLabel={t("adjust")}>
                  <input type="hidden" name="entitlementId" value={plan.id} />
                  <label>
                    {t("amount")}
                    <input name="amount" type="number" required min={-1000} max={1000} />
                    <small>{t("amountHelp")}</small>
                  </label>
                </ActionForm>
              )}
              <p>{t("endHelp")}</p>
              <ActionForm action={endEntitlementAction} submitLabel={t("end")} quiet>
                <input type="hidden" name="entitlementId" value={plan.id} />
              </ActionForm>
            </details>
          </article>
        ))}
      </section>
      {person.role === "member" && (
        <section>
          <h2>{t("give")}</h2>
          {products.length === 0 ? (
            <Link href={`/g/${slug}/admin/plans`}>{t("createFirst")}</Link>
          ) : (
            <ActionForm action={assignProductAction} submitLabel={t("give")}>
              <input type="hidden" name="profileId" value={person.id} />
              <label>
                {t("plan")}
                <select name="productId">
                  {products.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("startsOn")}
                <input name="startsOn" type="date" required defaultValue={today} />
              </label>
              <label>
                {t("endsOn")}
                <input name="endsOn" type="date" />
                <small>{t("endsOnHelp")}</small>
              </label>
            </ActionForm>
          )}
        </section>
      )}
      {history.length > 0 && (
        <section>
          <h2>{t("history")}</h2>
          <ul>
            {history.map((entry) => (
              <li key={entry.id}>
                <div>
                  {t(entry.lost ? "lost" : entry.reason)}
                  {entry.session && `: ${entry.session.classType}, ${moment(entry.session.startsAt)}`}
                  <br />
                  <small>
                    {entry.product} · {moment(entry.createdAt)}
                  </small>
                </div>
                <span>{format.number(entry.amount, { signDisplay: "always" })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
