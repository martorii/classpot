import { useTranslations } from "next-intl";
import { Page } from "@/components/page";

export default function NotFound() {
  const t = useTranslations("NotFound");
  return (
    <Page>
      <h1>{t("title")}</h1>
      <p>{t("text")}</p>
    </Page>
  );
}
