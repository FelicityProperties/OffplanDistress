import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthAltLink, AuthShell } from "@/components/AuthShell";
import { SignupForm } from "@/components/auth/AuthForms";
import { GoogleOption } from "@/components/auth/GoogleOption";
import { localePath } from "@/i18n/paths";
import { getLocale, getT } from "@/i18n/server";
import { getCurrentUser, safeNext } from "@/lib/auth";
import { pendingGoogle } from "@/lib/google";
import { authHref, leadFromAuthParams } from "@/lib/leads";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT("auth");
  // Not a page for search results (every ?next= / ?lead= variant would be a copy of it); its links are still followed.
  return { title: t("meta.signup.title"), description: t("meta.signup.description"), robots: { index: false, follow: true } };
}

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const { next, intent: wants, lead, google } = await searchParams;
  // From the free estimate's thank-you link: the account takes over that lead and the sell form starts from it.
  const leadId = leadFromAuthParams(lead, next);
  const target = safeNext(next, leadId ? `/sell?lead=${leadId}` : "");
  if (await getCurrentUser()) redirect(localePath(target || "/dashboard", await getLocale()));
  const intent = typeof wants === "string" ? wants : undefined;
  // Back from Google, someone new: the last step, without an address or a password to type (src/lib/google.ts).
  const [t, tc, waiting] = await Promise.all([getT("auth"), getT("common"), google === "finish" ? pendingGoogle() : null]);

  return (
    <AuthShell title={t("signup.title")} sub={waiting ? t("google.finish") : t("signup.sub")}>
      {!waiting && (
        <GoogleOption page="signup" notice={google === "finish" ? "expired" : google} next={target} lead={leadId} intent={intent} />
      )}
      <SignupForm
        next={target || undefined}
        intent={intent}
        lead={leadId}
        google={waiting ? { email: waiting.email, name: waiting.name } : undefined}
      />
      {/* Logging in instead of signing up claims the estimate's lead just the same. */}
      <AuthAltLink lead={t("signup.haveAccount")} href={authHref("/login", target, leadId)}>
        {tc("logIn")}
      </AuthAltLink>
    </AuthShell>
  );
}
