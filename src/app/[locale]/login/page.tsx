import { getLocale, getTranslations } from "next-intl/server";
import { Page } from "@/components/page";
import { SignInForm } from "@/components/sign-in-form";
import { safeNextPath } from "@/core/auth";
import { redirect } from "@/i18n/navigation";
import { getSession } from "@/lib/session";

export default async function LoginPage({ searchParams }: PageProps<"/[locale]/login">) {
  const next = safeNextPath((await searchParams).next);
  const { userId } = await getSession();
  if (userId) redirect({ href: next, locale: await getLocale() });
  const t = await getTranslations("SignIn");
  return (
    <Page>
      <h1>{t("title")}</h1>
      <p>{t("intro")}</p>
      <SignInForm next={next} />
    </Page>
  );
}
