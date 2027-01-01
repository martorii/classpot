import { useFormatter, useTranslations } from "next-intl";
import { useId } from "react";
import { dayToDate } from "@/core/dates";
import type { ClassDetails } from "@/core/sessions";

export interface ClassChoices {
  classTypes: { id: string; name: string }[];
  instructors: { id: string; name: string }[];
}

/** The form fields that weekly and one-off classes share. */
export function ClassFields({ choices, current }: { choices: ClassChoices; current?: ClassDetails }) {
  const t = useTranslations("AdminClasses");
  const listId = useId();
  return (
    <>
      <label>
        {t("type")}
        <input name="classType" list={listId} required maxLength={80} defaultValue={current?.classType} />
        <small>{t("typeHelp")}</small>
      </label>
      <datalist id={listId}>
        {choices.classTypes.map(({ id, name }) => (
          <option key={id} value={name} />
        ))}
      </datalist>
      <label>
        {t("instructor")}
        <select name="instructorId" defaultValue={current?.instructorId ?? ""}>
          <option value="">{t("noInstructor")}</option>
          {choices.instructors.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("duration")}
        <input name="duration" type="number" required min={5} max={600} defaultValue={current?.durationMinutes ?? 60} />
      </label>
      <label>
        {t("capacity")}
        <input name="capacity" type="number" required min={1} max={500} defaultValue={current?.capacity} />
      </label>
    </>
  );
}

/** Days and time of a weekly class. */
export function WeeklyFields({ current }: { current?: { weekdays: number[]; startTime: string } }) {
  const t = useTranslations("AdminClasses");
  const weekdayName = useWeekdayName();
  return (
    <>
      <fieldset>
        <legend>{t("weekdays")}</legend>
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => (
          <label key={weekday}>
            <input
              type="checkbox"
              name="weekdays"
              value={weekday}
              defaultChecked={current?.weekdays.includes(weekday)}
            />
            {weekdayName(weekday)}
          </label>
        ))}
      </fieldset>
      <label>
        {t("time")}
        <input name="startTime" type="time" required defaultValue={current?.startTime} />
        <small>{t("startsAtHelp")}</small>
      </label>
    </>
  );
}

/** "18:00 on Mondays and Wednesdays", in the person's language. */
export function WeeklySummary({ weekly }: { weekly: { weekdays: number[]; startTime: string } }) {
  const t = useTranslations("AdminClasses");
  const format = useFormatter();
  const weekdayName = useWeekdayName();
  return <small>{t("weeklySummary", { days: format.list(weekly.weekdays.map(weekdayName)), time: weekly.startTime })}</small>;
}

/** Names a weekday from 1, Monday, to 7, Sunday. */
function useWeekdayName() {
  const format = useFormatter();
  // 1 January 2024 was a Monday.
  return (weekday: number) => format.dateTime(dayToDate(`2024-01-0${weekday}`), { weekday: "long", timeZone: "UTC" });
}
