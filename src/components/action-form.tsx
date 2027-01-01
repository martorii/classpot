"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/app/[locale]/actions";

/** Failures that only warn. Sending the form again confirms it. */
const warnings: (string | undefined)[] = ["has_bookings", "late_cancellation"];

interface Props {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
  /** For secondary actions. */
  quiet?: boolean;
  /** For buttons that stay on once chosen. */
  pressed?: boolean;
  children: ReactNode | ((state: FormState) => ReactNode);
  /** Shown under the form once the action has succeeded. */
  result?: (state: FormState) => ReactNode;
}

export function ActionForm({ action, submitLabel, quiet, pressed, children, result }: Props) {
  const [state, dispatch, pending] = useActionState(action, {});
  const t = useTranslations("Errors");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Keep what was typed if the action failed, and start afresh if it worked.
    if (!state.error) form.current?.reset();
  }, [state]);
  // A warning only covers what was sent, so changing the form takes it back.
  const [changedAfter, setChangedAfter] = useState<FormState>();
  const warned = warnings.includes(state.error);
  const confirming = warned && changedAfter !== state;
  return (
    <form
      ref={form}
      action={dispatch}
      onChange={() => setChangedAfter(state)}
      onSubmit={(event) => {
        // React would otherwise clear the form even if the action fails.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      {typeof children === "function" ? children(state) : children}
      {state.error && (!warned || confirming) && <p role="alert">{t(state.error, { count: state.count ?? 0 })}</p>}
      {confirming && <input type="hidden" name="confirmed" value="yes" />}
      <button disabled={pending} className={quiet ? "quiet" : undefined} aria-pressed={pressed}>
        {confirming ? t("confirm") : submitLabel}
      </button>
      {result?.(state)}
    </form>
  );
}
