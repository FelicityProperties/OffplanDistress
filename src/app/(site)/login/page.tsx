import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthAltLink, AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/auth/AuthForms";
import { GoogleMessage, GoogleOption } from "@/components/auth/GoogleOption";
import { localePath } from "@/i18n/paths";
import { getLocale, getT } from "@/i18n/server";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { BRAND } from "@/lib/config";
import { pendingGoogle } from "@/lib/google";
import { authHref, leadFromAuthParams } from "@/lib/leads";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("auth");
  // Not a page for search results (every ?next= variant would be a copy of it); its links are still followed.
  return { title: t("meta.login.title"), description: t("meta.login.description"), robots: { index: false, follow: true } };
}

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, lead, google } = await searchParams;
  // From the free estimate's thank-you link (via its sign-up page): logging in claims that lead, as signing up does,
  // and the sell form starts from it.
  const leadId = leadFromAuthParams(lead, next);
  const target = safeNext(next, leadId ? `/sell?lead=${leadId}` : "");
  if (await getCurrentUser()) redirect(localePath(target || "/dashboard", await getLocale()));
  // Google confirmed an address that already has an account: its password links the two, once (src/lib/google.ts).
  const [t, waiting] = await Promise.all([getT("auth"), google === "link" ? pendingGoogle() : null]);

  return (
    <AuthShell title={t("login.title")} sub={t("login.sub", { brand: BRAND.name })}>
      {waiting ? (
        <GoogleMessage>{t("google.link", { email: waiting.email })}</GoogleMessage>
      ) : (
        // Someone new with a lead is selling, as in authHref below.
        <GoogleOption page="login" notice={google} next={target} lead={leadId} intent={leadId ? "sell" : undefined} />
      )}
      <LoginForm next={target || undefined} lead={leadId} email={waiting?.email} />
      <AuthAltLink lead={t("login.newHere")} href={authHref("/signup", target, leadId)}>
        {t("login.createAccount")}
      </AuthAltLink>
    </AuthShell>
  );
}
