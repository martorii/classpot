import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/[locale]/actions";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

/** The frame every page shares. */
export function Page({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  const t = useTranslations("Header");
  return (
    <>
      <header>
        <Link href={signedIn ? "/gyms" : "/"}>Classpot</Link>
        <LanguageSwitcher />
        {signedIn && (
          <form action={signOutAction}>
            <button>{t("signOut")}</button>
          </form>
        )}
      </header>
      <main>{children}</main>
    </>
  );
}
