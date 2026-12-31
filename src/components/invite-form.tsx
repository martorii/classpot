"use client";

import { useTranslations } from "next-intl";
import { createInviteAction } from "@/app/[locale]/actions";
import type { InviteRole } from "@/core/gyms";
import { ActionForm } from "./action-form";

export function InviteForm({ gymId, roles }: { gymId: string; roles: InviteRole[] }) {
  const t = useTranslations("Invite");
  const tRoles = useTranslations("Roles");
  return (
    <ActionForm
      action={createInviteAction}
      submitLabel={t("create")}
      result={({ invitePath }) =>
        invitePath && (
          <label>
            {t("link")}
            <input readOnly value={window.location.origin + invitePath} onFocus={(event) => event.target.select()} />
            <small>{t("linkHelp")}</small>
          </label>
        )
      }
    >
      <input type="hidden" name="gymId" value={gymId} />
      <label>
        {t("email")}
        <input name="email" type="email" required maxLength={254} />
      </label>
      {roles.length === 1 ? (
        <input type="hidden" name="role" value={roles[0]} />
      ) : (
        <label>
          {t("role")}
          <select name="role">
            {roles.map((role) => (
              <option key={role} value={role}>
                {tRoles(role)}
              </option>
            ))}
          </select>
        </label>
      )}
    </ActionForm>
  );
}
