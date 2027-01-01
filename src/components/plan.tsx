import { useFormatter, useTranslations } from "next-intl";
import { dayToDate } from "@/core/dates";
import type { Entitlement, PlanRules } from "@/core/plans";

/** What a plan or pack allows, such as "8 classes per month · Only Yoga". */
export function PlanRulesText({ plan, validDays }: { plan: PlanRules; validDays?: number | null }) {
  const t = useTranslations("Plans");
  const format = useFormatter();
  const parts = [
    plan.kind === "unlimited" && t("unlimited"),
    plan.kind === "limited" && t(plan.period === "week" ? "perWeek" : "perMonth", { count: plan.classes ?? 0 }),
    plan.kind === "pack" && t("credits", { count: plan.classes ?? 0 }),
    validDays && t("validDays", { count: validDays }),
    plan.classTypes.length > 0 && t("only", { types: format.list(plan.classTypes) }),
  ];
  return <small>{parts.filter(Boolean).join(" · ")}</small>;
}

/** A plan or pack that someone has: what it allows, what is left, and until when. */
export function HeldPlan({ held, today }: { held: Entitlement; today: string }) {
  const t = useTranslations("Plans");
  const format = useFormatter();
  const day = (value: string) =>
    format.dateTime(dayToDate(value), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <div>
      <h3>{held.name}</h3>
      <PlanRulesText plan={held} />
      {held.remaining !== null && (
        <p>
          {held.periodEndsOn
            ? t("leftUntil", { count: held.remaining, day: day(held.periodEndsOn) })
            : t("left", { count: held.remaining })}
        </p>
      )}
      {held.startsOn > today && <p>{t("startsOn", { day: day(held.startsOn) })}</p>}
      {held.endsOn && <p>{t("endsOn", { day: day(held.endsOn) })}</p>}
    </div>
  );
}
