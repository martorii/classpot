"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { createSessionAction } from "@/app/[locale]/actions";
import { Link, usePathname } from "@/i18n/navigation";
import { ActionForm } from "./action-form";

export function OneOffClassForm({ children }: { children: ReactNode }) {
  const t = useTranslations("AdminClasses");
  const pathname = usePathname();
  return (
    <ActionForm
      action={createSessionAction}
      submitLabel={t("create")}
      result={({ addedOn }) =>
        addedOn && <Link href={{ pathname, query: { week: addedOn } }}>{t("added")}</Link>
      }
    >
      {children}
    </ActionForm>
  );
}
