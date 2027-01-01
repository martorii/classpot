"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FormState } from "@/app/[locale]/actions";

interface Props {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
  /** For secondary actions. */
  quiet?: boolean;
  children: ReactNode | ((state: FormState) => ReactNode);
  /** Shown under the form once the action has succeeded. */
  result?: (state: FormState) => ReactNode;
}

export function ActionForm({ action, submitLabel, quiet, children, result }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});
  const t = useTranslations("Errors");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Keep what was typed if the action failed, and start afresh if it worked.
    if (!state.error) form.current?.reset();
  }, [state]);
  return (
    <form
      ref={form}
      action={dispatch}
      onSubmit={(event) => {
        // React would otherwise clear the form even if the action fails.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      {typeof children === "function" ? children(state) : children}
      {state.error && <p role="alert">{t(state.error)}</p>}
      <button disabled={pending} className={quiet ? "quiet" : undefined}>{submitLabel}</button>
      {result?.(state)}
    </form>
  );
}
