import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { googleAccounts, users } from "@/db/schema";
import type { Locale } from "@/i18n/config";
import { localePath } from "@/i18n/paths";
import { isOwnerEmail } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";
import { MINUTE } from "@/lib/throttle";

// "Continue with Google" on the log-in and sign-up pages, next to email and password (README, "Log in with Google"):
// OpenID Connect's code flow from our server, no Google script on our pages. /api/auth/google sends the visitor to
// Google, /api/auth/google/callback takes the answer.
//
// - A Google account opens one of ours only through its google_accounts row. That row is written when someone signs up
//   with Google, or once an existing account is proven theirs: its password entered on the page that asks for it, or a new
//   one chosen from the reset email. Google confirming the same email address is not enough: our sign-up never checks
//   that an address belongs to whoever typed it, so a stranger may have made that account first and would still hold its
//   password. The same goes for an account our team made for a seller, whose address may have a typo (issueReset in
//   src/app/actions/password.ts). A new password from that email, or from our team, ends the link again: it shuts out
//   whoever got in before.
// - Someone new gets the sign-up page's last step: their name, what they want to do and the same terms box.
// - The owner's and other admin accounts log in with their password only.

const COOKIE = "od_google";
/** For Google (someone may make a Google account there), then as long again to finish signing up or enter a password. */
const KEEP_MINUTES = 30;

/** Apps that open links in a built-in browser of their own, where Google refuses to log anyone in (Barcelona is Threads). */
const IN_APP_BROWSER = /; wv\)|\bFB(?:AN|AV|_IAB)\b|Instagram|Barcelona|Twitter for iP|Snapchat|musical_ly|BytedanceWebview|MicroMessenger|\bLine\/|LinkedInApp|Pinterest/i;

/** Who Google says the visitor is; the address is lower case and confirmed by Google. */
export type GoogleIdentity = { sub: string; email: string; name: string };

/** A visit to Google: what it starts from and comes back to. */
export type Visit = {
  page: "login" | "signup";
  locale: Locale;
  next?: string;
  lead?: string;
  intent?: string;
  /** Tie Google's answer to this browser and this visit. */
  state: string;
  nonce: string;
  verifier: string;
  /** Google's answer, waiting for the sign-up's last step or the password of the account that exists. */
  google?: GoogleIdentity;
};

/** What the page says when Google brings someone back without logging them in; "finish" is the sign-up's last step. */
export type GoogleNotice = "cancelled" | "failed" | "password" | "link" | "finish";

function client() {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  // Google returns only to an address registered with it; a preview has a new address every time.
  if (!id || !secret || process.env.VERCEL_ENV === "preview") return null;
  return { id, secret };
}

/** Whether to offer Google: "no" without both settings, "elsewhere" inside an app's own browser. */
export function googleOffer(userAgent: string | null): "yes" | "elsewhere" | "no" {
  if (!client()) return "no";
  return IN_APP_BROWSER.test(userAgent ?? "") ? "elsewhere" : "yes";
}

/** The address registered with Google. Never from the request's host, which the visitor's side can choose. */
const redirectUri = () => `${siteUrl()}/api/auth/google/callback`;

/** The log-in or sign-up page with what it was opened with, and what to say or show there. */
export function googlePage(page: "login" | "signup", notice: GoogleNotice, keep: { next?: string; lead?: string; intent?: string }, locale: Locale) {
  const q = new URLSearchParams();
  for (const key of ["next", "lead", "intent"] as const) if (keep[key]) q.set(key, keep[key]);
  q.set("google", notice);
  return localePath(`/${page}?${q}`, locale);
}

// The cookie holds the visit, encrypted, so its contents are neither readable nor changeable, with its own expiry inside.
// The key comes from the client secret (one setting less).
const cookieKey = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "od_google cookie", 32));

async function remember(visit: Visit) {
  const c = client();
  if (!c) return;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cookieKey(c.secret), iv, { authTagLength: 16 });
  const text = JSON.stringify({ visit, exp: Date.now() + KEEP_MINUTES * MINUTE });
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  (await cookies()).set(COOKIE, Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url"), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: KEEP_MINUTES * 60,
  });
}

async function recall(): Promise<Visit | null> {
  const c = client();
  const value = (await cookies()).get(COOKIE)?.value;
  if (!c || !value) return null;
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", cookieKey(c.secret), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    const { visit, exp } = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
    return exp > Date.now() ? visit : null;
  } catch {
    return null; // changed, cut short, or from before the secret was changed
  }
}

/** The visit Google's answer belongs to, or null when it isn't one this browser started. */
export async function visitOf(state: string | null) {
  const visit = await recall();
  return visit && visit.state === state ? visit : null;
}

/** The Google account waiting to finish signing up or to be linked, if any. */
export const pendingGoogle = async () => (await recall())?.google ?? null;

/** The visit stays with its answer: going Back to Google and choosing another account works (its codes work once). */
export const rememberGoogle = (visit: Visit, google: GoogleIdentity) => remember({ ...visit, google });

export async function forgetGoogle() {
  (await cookies()).delete(COOKIE);
}

/** Remembers the visit and returns Google's address for it; null when Google isn't set up. */
export async function startGoogle(from: Pick<Visit, "page" | "locale" | "next" | "lead" | "intent">): Promise<string | null> {
  const c = client();
  if (!c) return null;
  const [state, nonce, verifier] = [0, 1, 2].map(() => randomBytes(32).toString("base64url"));
  await remember({ ...from, state, nonce, verifier });
  const q = new URLSearchParams({
    client_id: c.id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    // Someone with several Google accounts chooses which one, every time.
    prompt: "select_account",
    hl: from.locale === "zh" ? "zh-CN" : from.locale,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Trades Google's one-time code for who the visitor is; null (and a log line) when anything is off. */
export async function googleIdentity(code: string | null, visit: Visit): Promise<GoogleIdentity | null> {
  const c = client();
  if (!c || !code) return null;
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: c.id,
        client_secret: c.secret,
        redirect_uri: redirectUri(),
        code_verifier: visit.verifier,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const answer = await res.json();
    if (!res.ok || typeof answer.id_token !== "string") {
      // Google's short reason: "invalid_client" is a wrong secret, "redirect_uri_mismatch" an address not registered.
      console.error("[google] log-in refused:", res.status, String(answer.error).slice(0, 60));
      return null;
    }
    // Straight from Google over HTTPS, in answer to our secret, so the token's signature needs no check of its own
    // (developers.google.com/identity/openid-connect/openid-connect, "Obtain user information from the ID token").
    const id = JSON.parse(Buffer.from(answer.id_token.split(".")[1], "base64url").toString("utf8"));
    const ok =
      (id.iss === "https://accounts.google.com" || id.iss === "accounts.google.com") &&
      id.aud === c.id &&
      id.exp * 1000 > Date.now() &&
      id.nonce === visit.nonce &&
      typeof id.sub === "string" &&
      id.sub !== "" &&
      typeof id.email === "string" &&
      // Google's own examples write it both ways.
      (id.email_verified === true || id.email_verified === "true");
    if (!ok) {
      console.error("[google] log-in refused: the answer didn't pass our checks");
      return null;
    }
    return { sub: id.sub, email: id.email.trim().toLowerCase(), name: typeof id.name === "string" ? id.name.trim().slice(0, 120) : "" };
  } catch (err) {
    console.error("[google] no usable answer:", err instanceof Error ? err.name : "unknown");
    return null;
  }
}

/** Accounts Google never opens: the owner's (its log-in is ADMIN_PASSWORD, src/lib/auth.ts) and any other admin's. */
export function passwordOnly(user: { email: string; role: string }) {
  return user.role !== "user" || isOwnerEmail(user.email);
}

/** The account a Google account opens, or null. */
export async function googleUser(sub: string) {
  const [row] = await db
    .select({ id: users.id, email: users.email, role: users.role, locale: users.locale })
    .from(googleAccounts)
    .innerJoin(users, eq(users.id, googleAccounts.userId))
    .where(eq(googleAccounts.sub, sub))
    .limit(1);
  return row ?? null;
}

/**
 * For an account just proven to be the visitor's (its password, or the reset email): the Google account that is waiting
 * for it, with the same address, opens it from now on. `shown` is the address they were told about, or the one the reset
 * email went to. Never gets in the way of the log-in itself.
 */
export async function linkGoogle(userId: string, shown: unknown) {
  const google = await pendingGoogle();
  await forgetGoogle();
  if (!google || google.email !== shown) return;
  try {
    const [user] = await db.select({ email: users.email, role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user || user.email.toLowerCase() !== google.email || passwordOnly(user)) return;
    await db
      .insert(googleAccounts)
      .values({ sub: google.sub, userId })
      // One Google account each: an address that passed to another person comes with another Google account.
      .onConflictDoUpdate({ target: googleAccounts.userId, set: { sub: google.sub, createdAt: new Date() } });
  } catch (err) {
    console.error("[google] linking failed:", reason(err));
  }
}

/** For the log: the database's own message only. The whole error holds the query's values, so Google's id or the address. */
export function reason(err: unknown) {
  if (!(err instanceof Error)) return "unknown";
  return err.cause instanceof Error ? err.cause.message : err.name;
}

/**
 * Google no longer opens the account: with a new password from the reset email or from our team, which shuts everyone else
 * out (the address, and a Google account made with it, may have been someone else's). Before the sessions go, so that
 * nobody logs in between the two. Becoming an admin ends the link too (setUserRole in src/app/actions/admin.ts).
 */
export async function unlinkGoogle(userId: string) {
  await db.delete(googleAccounts).where(eq(googleAccounts.userId, userId));
}
