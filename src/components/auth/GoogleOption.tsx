import type { ReactNode } from "react";
import { headers } from "next/headers";
import { getLocale, getT } from "@/i18n/server";
import { googleOffer } from "@/lib/google";

/** Google's "G" in its own colours, which its branding rules don't let anyone change. */
function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="size-5 shrink-0" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** A line above the form about what happened at Google, or what to do next. */
export function GoogleMessage({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="mb-6 rounded-xl border bg-accent/60 p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
      {children}
    </p>
  );
}

/**
 * "Continue with Google" above the email form of the log-in and sign-up pages, with what to say after a try that didn't
 * work (`notice`, the page's ?google=). Nothing at all until both Google settings are there (src/lib/google.ts).
 */
export async function GoogleOption({
  page,
  notice,
  next,
  lead,
  intent,
}: {
  page: "login" | "signup";
  notice?: string | string[];
  next?: string;
  lead?: string;
  intent?: string;
}) {
  const offer = googleOffer((await headers()).get("user-agent"));
  if (offer === "no") return null;
  const [t, locale] = await Promise.all([getT("auth"), getLocale()]);
  const q = new URLSearchParams({ page, lang: locale });
  if (next) q.set("next", next);
  if (lead) q.set("lead", lead);
  if (intent) q.set("intent", intent);
  return (
    <>
      {(notice === "cancelled" || notice === "failed" || notice === "expired" || notice === "password") && (
        <GoogleMessage>{t(`google.${notice}`)}</GoogleMessage>
      )}
      {offer === "elsewhere" ? (
        <p className="text-center text-sm leading-relaxed text-muted-foreground">{t("google.elsewhere")}</p>
      ) : (
        // A plain link: the route answers with Google's address, and a form there would be stopped by our own security
        // header (form-action, next.config.ts). Colours and spacing are Google's for its light button.
        <a
          href={`/api/auth/google?${q}`}
          className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-lg border border-[#747775] bg-white px-3 py-2 text-base font-medium text-[#1f1f1f] shadow-sm transition hover:bg-[#f8f9fa] active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <GoogleLogo />
          {t("google.continue")}
        </a>
      )}
      <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
        <span aria-hidden className="h-px flex-1 bg-border" />
        {t("google.or")}
        <span aria-hidden className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}
