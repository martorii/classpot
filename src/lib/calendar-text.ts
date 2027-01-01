import { createTranslator, hasLocale } from "next-intl";
import type { CalendarTexts } from "@/core/calendar";
import { routing } from "@/i18n/routing";
import en from "@/messages/en.json";
import es from "@/messages/es.json";

const messages = { es, en };

export function calendarTexts(language: string): CalendarTexts {
  const locale = hasLocale(routing.locales, language) ? language : routing.defaultLocale;
  const t = createTranslator({ locale, messages: messages[locale], namespace: "CalendarFeed" });
  return {
    name: t("name"),
    cancelled: (classType) => t("cancelled", { name: classType }),
    instructor: (name) => t("instructor", { name }),
  };
}
