"use client";

import { useLocale, useTranslations } from "next-intl";
import { rememberLanguageAction } from "@/app/[locale]/actions";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

const languageNames = { es: "Español", en: "English" };

export function LanguageSwitcher() {
  const t = useTranslations("Header");
  const current = useLocale();
  const pathname = usePathname();
  return (
    <nav aria-label={t("languages")}>
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          lang={locale}
          aria-current={locale === current ? "page" : undefined}
          onClick={() => void rememberLanguageAction(locale)}
        >
          {languageNames[locale]}
        </Link>
      ))}
    </nav>
  );
}
