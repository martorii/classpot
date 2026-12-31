import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

const languageNames = { es: "Español", en: "English" };

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("Home");
  return (
    <main>
      <header>
        <strong>Classpot</strong>
        <nav aria-label={t("languages")}>
          {routing.locales.map((option) => (
            <Link
              key={option}
              href="/"
              locale={option}
              lang={option}
              aria-current={option === locale ? "page" : undefined}
            >
              {languageNames[option]}
            </Link>
          ))}
        </nav>
      </header>
      <h1>{t("title")}</h1>
      <p>{t("intro")}</p>
      <p>{t("status")}</p>
    </main>
  );
}
