import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { createCalendarTokenAction } from "@/app/[locale]/actions";
import { calendarPath } from "@/core/calendar";
import { appUrl } from "@/lib/app-url";
import { ActionForm } from "./action-form";

/** The person's private calendar link, and the buttons that add it to their calendar. */
export async function CalendarLink({ token }: { token: string | null }) {
  const t = await getTranslations("Calendar");
  const request = await headers();
  const host = request.get("host");
  const protocol = request.get("x-forwarded-proto") ?? "http";
  const url = token && appUrl(`${protocol}://${host}`) + calendarPath(token);
  // Opens the computer's or phone's calendar app, which keeps following the link.
  const webcal = url?.replace(/^https?:/, "webcal:");
  return (
    <section aria-label={t("title")}>
      <h2>{t("title")}</h2>
      <p>{t("intro")}</p>
      {url && webcal && (
        <>
          <p>
            <a href={webcal}>{t("apple")}</a>
            {" · "}
            <a href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">
              {t("google")}
            </a>
          </p>
          <label>
            {t("link")}
            <input readOnly value={url} />
          </label>
          <p>
            <small>{t("private")}</small>
          </p>
        </>
      )}
      <ActionForm action={createCalendarTokenAction} submitLabel={token ? t("reset") : t("create")} quiet={!!token}>
        {token && <input type="hidden" name="replace" value="yes" />}
      </ActionForm>
    </section>
  );
}
