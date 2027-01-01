import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./phone-alerts";

/** The frame every page shares. */
export function Page({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  const t = useTranslations("Header");
  return (
    <>
      <header>
        <Link href={signedIn ? "/gyms" : "/"}>Classpot</Link>
        <LanguageSwitcher />
        {signedIn && <SignOutButton label={t("signOut")} />}
      </header>
      <main>{children}</main>
    </>
  );
}
