"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { googleAccounts, users } from "@/db/schema";
import { LOCALE_COOKIE, type Locale } from "@/i18n/config";
import { localePath } from "@/i18n/paths";
import { getLocale, getT } from "@/i18n/server";
import type { TFn } from "@/i18n/translator";
import { LEGAL_UPDATED } from "@/content/legal/brand";
import { sourceFromForm } from "@/lib/attribution";
import { isPlaceholderEmail } from "@/lib/claim";
import { formText } from "@/lib/clean-text";
import { forgetGoogle, googlePage, googleUser, linkGoogle, passwordOnly, pendingGoogle } from "@/lib/google";
import { claimLead } from "@/lib/leads";
import { attempts, clear, clientIp, hit, MINUTE, record } from "@/lib/throttle";
import {
  createSession,
  destroySession,
  findUserByEmail,
  hashPassword,
  isOwnerEmail,
  safeNext,
  verifyPassword,
} from "@/lib/auth";

export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  ok?: boolean;
  /** Saved, but the change sends the listing back to our team for review. */
  review?: boolean;
};

type T = TFn<"errors">;

/** Messages for checks that don't carry their own, in the request's language. */
function fallbackErrors(t: T): z.core.$ZodErrorMap {
  return (iss) => {
    if (iss.code === "too_big" && iss.origin === "string") return t("field.tooLong", { max: Number(iss.maximum) });
    return t("field.invalid");
  };
}

/**
 * Logging in or signing up on a page in one language chooses it (od_locale, as src/i18n/actions.ts setLocale): the
 * dashboard, which has one address, then opens in the language the account's emails go out in, not the browser's.
 * Described in the Cookie Policy (src/content/legal/cookies.ts).
 */
async function rememberLocale(locale: Locale) {
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

const signupSchema = (t: T, ta: TFn<"auth">) =>
  z.object({
    // At most 120 characters, as the profile form allows (the name goes into admin notices, emails and exports). Its own
    // message: the schema's ("Please enter your full name") would otherwise answer this check too.
    fullName: z
      .string(t("field.fullName"))
      .trim()
      .min(2, t("field.fullName"))
      .max(120, t("field.tooLong", { max: 120 })),
    email: z.string(t("field.email")).trim().pipe(z.email(t("field.email"))),
    phone: z.string().trim().max(30).optional(),
    password: z.string(t("field.passwordMin")).min(8, t("field.passwordMin")),
    intent: z.enum(["buy", "sell", "both"]),
    // The "I agree to the Terms of Use and Privacy Policy" checkbox; unticked boxes aren't submitted at all.
    acceptTerms: z.literal("on", ta("signup.acceptTerms.error")),
  });

export async function signup(_prev: FormState, formData: FormData): Promise<FormState> {
  const [t, ta] = await Promise.all([getT("errors"), getT("auth")]);
  // The last step after "Continue with Google": the address is the one Google confirmed, whatever the form says. The form
  // only says which one it showed: when that one is no longer waiting (too late, or another Google account was chosen
  // since, in another tab), the page comes back as it is now.
  const shown = formData.get("google");
  const google = shown ? await pendingGoogle() : null;
  if (shown && shown !== google?.email) {
    const keep = (name: string) => {
      const value = formData.get(name);
      return typeof value === "string" ? value : undefined;
    };
    redirect(googlePage("signup", "finish", { next: keep("next"), lead: keep("lead"), intent: keep("intent") }, await getLocale()));
  }
  const parsed = signupSchema(t, ta).safeParse(
    {
      // Without the control characters Postgres can't store (a NUL byte in a name would be a server error).
      fullName: formText(formData.get("fullName")),
      email: google ? google.email : formData.get("email"),
      phone: formText(formData.get("phone")) || undefined,
      // With Google, a password nobody knows: the account counts as one that can log in, and "Forgot password?" works.
      password: google ? randomBytes(32).toString("base64url") : formData.get("password"),
      intent: formData.get("intent") || "both",
      acceptTerms: formData.get("acceptTerms"),
    },
    { error: fallbackErrors(t) },
  );
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { fullName, email, phone, password, intent } = parsed.data;
  if (!(await hit(`signup-ip:${await clientIp()}`, 10, 60 * MINUTE))) return { error: t("tooMany") };

  if (isOwnerEmail(email)) {
    return { fieldErrors: { email: [t("signup.reserved")] } };
  }
  // .invalid addresses are our own placeholders (src/lib/claim.ts, src/lib/import.ts) and never receive email: taken
  // first by a sign-up, an import's placeholder owner address would stop that source's import.
  if (isPlaceholderEmail(email)) return { fieldErrors: { email: [t("field.email")] } };
  // Sent again because the first answer got lost on the way (a weak signal): this Google account already opens the account
  // it made. Found by Google's id, never by the address.
  const made = google && (await googleUser(google.sub));
  if (made ? passwordOnly(made) : await findUserByEmail(email)) {
    return { fieldErrors: { email: [t("signup.exists")] } };
  }

  const insert = db
    .insert(users)
    .values({
      fullName,
      email: email.toLowerCase(),
      phone: phone || null,
      passwordHash: await hashPassword(password),
      intent,
      // Notifications and emails go out in the language the account was created in.
      locale: await getLocale(),
      termsAcceptedAt: new Date(),
      // Which Terms of Use they agreed to (the date the legal pages were last updated).
      termsVersion: LEGAL_UPDATED,
      source: sourceFromForm(formData),
    })
    .returning({ id: users.id });
  // The account and its Google log-in in one statement: both or neither (neon-http has no transactions).
  const [user] = made
    ? [made]
    : google
      ? (
          await db.execute<{ id: string }>(sql`
            with created as ${insert}
            insert into ${googleAccounts} (sub, user_id) select ${google.sub}::text, id from created returning user_id as id`)
        ).rows
      : await insert;
  await forgetGoogle();

  // Signed up from the free estimate's thank-you link: that lead is now this account's (if nobody claimed it yet),
  // and the sell form starts from its numbers.
  const lead = await claimLead(formData.get("lead"), user.id, email);

  await createSession(user.id);
  await rememberLocale(await getLocale());
  const fallback = lead ? `/sell?lead=${lead}` : intent === "sell" ? "/sell" : "/dashboard";
  // A public page in the language of the page they signed up on (/ar/… from /ar/signup).
  redirect(localePath(safeNext(formData.get("next"), fallback), await getLocale()));
}

const loginSchema = (t: T) =>
  z.object({
    email: z.string(t("field.email")).trim().pipe(z.email(t("field.email"))),
    password: z.string(t("field.password")).min(1, t("field.password")),
  });

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const t = await getT("errors");
  const parsed = loginSchema(t).safeParse(
    { email: formData.get("email"), password: formData.get("password") },
    { error: fallbackErrors(t) },
  );
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  // Throttle before bcrypt, every 15 minutes. From one address: 10 tries per account (each try counts, so a burst
  // can't slip past) and 50 in all. Across all addresses: 100 wrong passwords per account. Only wrong passwords count
  // there, so refused tries don't extend it, and no one address can lock someone else out of their account (the
  // owner's login email is public).
  const email = parsed.data.email.toLowerCase();
  const ip = await clientIp();
  const fromHere = `login:${email}:${ip}`;
  const wrong = `login-fail:${email}`;
  const [okHere, okIp, wrongTries] = await Promise.all([
    hit(fromHere, 10, 15 * MINUTE),
    hit(`login-ip:${ip}`, 50, 15 * MINUTE),
    attempts(wrong, 15 * MINUTE),
  ]);
  if (!okHere || !okIp || wrongTries >= 100) return { error: t("tooMany") };

  const user = await findUserByEmail(parsed.data.email);
  if (!user?.passwordHash || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    await record(wrong);
    return { error: t("login.invalid") };
  }
  await clear(fromHere);
  // They came from "Continue with Google", which found this account by its address: Google opens it from now on. Only when
  // the page said so (its hidden field), never for a Google account someone else left waiting at this computer.
  await linkGoogle(user.id, formData.get("google"));
  // Emails follow the language the user last used on the site.
  const locale = await getLocale();
  if (user.locale !== locale) await db.update(users).set({ locale }).where(eq(users.id, user.id));

  // Logged in from the free estimate's thank-you link (its sign-up page links here): same as signing up, the lead
  // becomes this account's if nobody has claimed it yet.
  const lead = await claimLead(formData.get("lead"), user.id, user.email);

  // Admin rights come from the database only — owners get theirs from scripts/migrate.mjs.
  await createSession(user.id);
  await rememberLocale(locale);
  redirect(localePath(safeNext(formData.get("next"), lead ? `/sell?lead=${lead}` : user.role === "admin" ? "/admin" : "/dashboard"), locale));
}

export async function logout() {
  await destroySession();
  await forgetGoogle();
  redirect(localePath("/", await getLocale()));
}
