"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/[locale]/actions";

interface Props {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
  children: ReactNode | ((state: FormState) => ReactNode);
  /** Shown under the form once the action has succeeded. */
  result?: (state: FormState) => ReactNode;
}

export function ActionForm({ action, submitLabel, children, result }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});
  const t = useTranslations("Errors");
  return (
    <form
      action={dispatch}
      onSubmit={(event) => {
        // Submitting this way keeps what was typed if the action fails.
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => dispatch(form));
      }}
    >
      {typeof children === "function" ? children(state) : children}
      {state.error && <p role="alert">{t(state.error)}</p>}
      <button disabled={pending}>{submitLabel}</button>
      {result?.(state)}
    </form>
  );
}
