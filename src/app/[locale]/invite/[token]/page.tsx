import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { getInvite } from "@/core/gyms";
import { Link } from "@/i18n/navigation";
import { getSession } from "@/lib/session";
import { acceptInviteAction } from "../../actions";

// The address contains a secret, so keep it out of search engines and other sites' logs.
export const metadata: Metadata = { robots: { index: false }, referrer: "no-referrer" };

export default async function InvitePage({ params }: PageProps<"/[locale]/invite/[token]">) {
  const { token } = await params;
  const { db, userId } = await getSession();
  const invite = await getInvite(db, token);
  const t = await getTranslations("Invite");
  const tRoles = await getTranslations("Roles");
  if (!invite) {
    return (
      <Page signedIn={!!userId}>
        <h1>{t("invalidTitle")}</h1>
        <p>{t("invalidText")}</p>
      </Page>
    );
  }
  return (
    <Page signedIn={!!userId}>
      <h1>{invite.gym_name}</h1>
      <p>{t("invited", { role: tRoles(invite.role) })}</p>
      {userId ? (
        <ActionForm action={acceptInviteAction} submitLabel={t("accept")}>
          <input type="hidden" name="token" value={token} />
          <label>
            {t("yourName")}
            <input name="name" autoComplete="name" required maxLength={80} />
          </label>
        </ActionForm>
      ) : (
        <>
          <p>{t("signInFirst")}</p>
          <Link href={{ pathname: "/login", query: { next: `/invite/${token}` } }} className="button">
            {t("signIn")}
          </Link>
        </>
      )}
    </Page>
  );
}
