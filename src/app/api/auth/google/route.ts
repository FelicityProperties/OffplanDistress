import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { localePath } from "@/i18n/paths";
import { getLocale } from "@/i18n/server";
import { safeNext } from "@/lib/auth";
import { startGoogle } from "@/lib/google";

/** "Continue with Google" on the log-in and sign-up pages: on to Google (src/lib/google.ts). */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const page = q.get("page") === "signup" ? "signup" : "login";
  const lang = q.get("lang");
  const locale = isLocale(lang) ? lang : await getLocale();
  const next = safeNext(q.get("next"), "");
  const url = await startGoogle({
    page,
    locale,
    // It travels in a cookie, which holds 4 KB: a longer address (a /deals search never is) is let go.
    next: Buffer.byteLength(next) <= 1000 ? next : "",
    lead: q.get("lead")?.slice(0, 36),
    intent: q.get("intent")?.slice(0, 10),
  });
  redirect(url ?? localePath(`/${page}`, locale));
}
