import { createTranslator, hasLocale } from "next-intl";
import type { AlertMessage, DueAlert } from "@/core/alerts";
import { routing } from "@/i18n/routing";
import en from "@/messages/en.json";
import es from "@/messages/es.json";

const messages = { es, en };
/** Phones cut off long alerts, so the rest are only counted. */
const listed = 8;

/** The words of an alert, in the person's language and on the gym's clock. */
export function writeAlert(alert: DueAlert, appUrl: string): AlertMessage {
  const locale = hasLocale(routing.locales, alert.locale) ? alert.locale : routing.defaultLocale;
  const t = createTranslator({ locale, messages: messages[locale], namespace: "Alerts" });
  const time = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: alert.timeZone,
  });
  const lines = alert.classes.slice(0, listed).map(({ name, startsAt, instructor }) => {
    const values = { name, time: time.format(new Date(startsAt)) };
    return instructor ? t("classWith", { ...values, instructor }) : t("class", values);
  });
  if (alert.classes.length > listed) lines.push(t("more", { count: alert.classes.length - listed }));
  if (alert.kind === "spot") lines.push(t("firstToBook"));
  const count = alert.classes.length;
  const title = count === 1 ? t(`${alert.kind}.one`) : t(`${alert.kind}.many`, { count });
  const url = `${appUrl}/${locale}/g/${alert.gymSlug}`;
  return {
    title: t("subject", { gym: alert.gymName, title: title }),
    body: lines.join("\n"),
    url,
  };
}
