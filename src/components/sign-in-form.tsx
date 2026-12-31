"use client";

import { useTranslations } from "next-intl";
import { signInAction } from "@/app/[locale]/actions";
import { ActionForm } from "./action-form";

export function SignInForm({ next }: { next: string }) {
  const t = useTranslations("SignIn");
  return (
    <ActionForm action={signInAction} submitLabel={t("continue")}>
      {({ email }) => (
        <>
          <input type="hidden" name="next" value={next} />
          {email ? (
            <label key="code">
              {t("code", { email })}
              <input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
            </label>
          ) : (
            <label key="email">
              {t("email")}
              <input name="email" type="email" autoComplete="email" required maxLength={254} />
            </label>
          )}
        </>
      )}
    </ActionForm>
  );
}
