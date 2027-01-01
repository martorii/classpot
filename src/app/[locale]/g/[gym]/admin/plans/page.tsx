import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { PlanRulesText } from "@/components/plan";
import { listMyProfiles } from "@/core/gyms";
import { listProducts } from "@/core/plans";
import { listClassTypes } from "@/core/templates";
import { Link } from "@/i18n/navigation";
import { requireSession } from "@/lib/session";
import { archiveProductAction, createProductAction } from "../../../../actions";

export default async function AdminPlansPage({ params }: PageProps<"/[locale]/g/[gym]/admin/plans">) {
  const { gym: slug } = await params;
  const { db, userId } = await requireSession(`/g/${slug}/admin/plans`);
  const mine = (await listMyProfiles(db, userId)).find(({ gym }) => gym.slug === slug);
  if (mine?.role !== "admin") notFound();
  const [products, classTypes] = await Promise.all([
    listProducts(db, mine.gym.id),
    listClassTypes(db, mine.gym.id),
  ]);
  const t = await getTranslations("AdminPlans");

  const productForm = (kind: string, title: string, fields?: ReactNode) => (
    <details>
      <summary>{title}</summary>
      <ActionForm action={createProductAction} submitLabel={t("create")}>
        <input type="hidden" name="gymId" value={mine.gym.id} />
        <input type="hidden" name="kind" value={kind} />
        <label>
          {t("name")}
          <input name="name" required maxLength={80} />
        </label>
        {fields}
        {classTypes.length > 0 && (
          <fieldset>
            <legend>{t("classTypes")}</legend>
            {classTypes.map(({ id, name }) => (
              <label key={id}>
                <input type="checkbox" name="classTypeIds" value={id} />
                {name}
              </label>
            ))}
            <small>{t("classTypesHelp")}</small>
          </fieldset>
        )}
      </ActionForm>
    </details>
  );

  return (
    <Page signedIn>
      <Link href={`/g/${slug}/admin`}>{mine.gym.name}</Link>
      <h1>{t("title")}</h1>
      {productForm("unlimited", t("addUnlimited"))}
      {productForm(
        "limited",
        t("addLimited"),
        <>
          <label>
            {t("classes")}
            <input name="classes" type="number" required min={1} max={1000} />
          </label>
          <label>
            {t("period")}
            <select name="period" defaultValue="month">
              <option value="week">{t("week")}</option>
              <option value="month">{t("month")}</option>
            </select>
            <small>{t("periodHelp")}</small>
          </label>
        </>,
      )}
      {productForm(
        "pack",
        t("addPack"),
        <>
          <label>
            {t("classes")}
            <input name="classes" type="number" required min={1} max={1000} />
          </label>
          <label>
            {t("validDays")}
            <input name="validDays" type="number" required min={1} max={3650} />
          </label>
        </>,
      )}
      <section>
        {products.length === 0 && <p>{t("empty")}</p>}
        {products.map((product) => (
          <article key={product.id} aria-label={product.name}>
            <div>
              <h3>{product.name}</h3>
              <PlanRulesText plan={product} validDays={product.validDays} />
            </div>
            <ActionForm action={archiveProductAction} submitLabel={t("archive")} quiet>
              <input type="hidden" name="productId" value={product.id} />
            </ActionForm>
          </article>
        ))}
        <p>
          <small>{t("archiveHelp")}</small>
        </p>
      </section>
    </Page>
  );
}
