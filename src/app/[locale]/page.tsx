import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Page } from "@/components/page";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("Home");
  return (
    <Page>
      <h1>{t("title")}</h1>
      <p>{t("intro")}</p>
      <Link href="/gyms" prefetch={false} className="button">
        {t("signIn")}
      </Link>
    </Page>
  );
}
