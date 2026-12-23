import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { LOCALE_COOKIE } from "@/i18n/config";
import { localePath } from "@/i18n/paths";
import { createSession, findUserByEmail, safeNext } from "@/lib/auth";
import {
  forgetGoogle,
  googleIdentity,
  googlePage,
  googleUser,
  passwordOnly,
  reason,
  rememberGoogle,
  visitOf,
  type Visit,
} from "@/lib/google";
import { claimLead } from "@/lib/leads";
import { clientIp, hit, MINUTE } from "@/lib/throttle";

/** Google's answer: logs in, or goes on to the page that finishes it (the rules: src/lib/google.ts). */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const visit = await visitOf(q.get("state"));
  // Not a visit this browser started, or one too old. The plain address: src/proxy.ts picks the language.
  if (!visit) redirect("/login?google=failed");
  const failed = googlePage(visit.page, "failed", visit, visit.locale);
  if (q.get("error")) redirect(q.get("error") === "access_denied" ? googlePage(visit.page, "cancelled", visit, visit.locale) : failed);
  let to = failed;
  try {
    to = (await finish(visit, q.get("code"))) ?? failed;
  } catch (err) {
    // The database didn't answer: the log-in page with a line about it, not a blank error page.
    console.error("[google] log-in failed:", reason(err));
  }
  redirect(to); // outside the try: it works by throwing
}

/** Where the visitor goes next, logged in or not; null when Google's answer is no good. */
async function finish(visit: Visit, code: string | null) {
  const { locale } = visit;
  // As generous as the log-in form's limit per address (src/app/actions/auth.ts).
  const allowed = await hit(`google-ip:${await clientIp()}`, 50, 15 * MINUTE);
  const google = allowed ? await googleIdentity(code, visit) : null;
  if (!google) return null;

  const user = await googleUser(google.sub);
  const account = user ?? (await findUserByEmail(google.email));
  if (passwordOnly(account ?? { email: google.email, role: "user" })) return googlePage("login", "password", visit, locale);
  if (!user) {
    await rememberGoogle(visit, google);
    return account ? googlePage("login", "link", visit, locale) : googlePage("signup", "finish", visit, locale);
  }

  // The same steps as a password log-in: the language for emails and the dashboard, the free estimate's lead, a session.
  if (user.locale !== locale) await db.update(users).set({ locale }).where(eq(users.id, user.id));
  const lead = await claimLead(visit.lead, user.id, user.email);
  await createSession(user.id);
  await forgetGoogle();
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return localePath(safeNext(visit.next, lead ? `/sell?lead=${lead}` : "/dashboard"), locale);
}
