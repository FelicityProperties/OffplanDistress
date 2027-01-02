import type { Metadata } from "next";
import { LegalDocument } from "@/components/LegalDocument";
import { copyrightPage } from "@/content/legal/copyright";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("legal");
  return { title: t("meta.copyright.title"), description: t("meta.copyright.description") };
}

export default function CopyrightRoute() {
  return <LegalDocument doc={copyrightPage} current="copyright" />;
}
