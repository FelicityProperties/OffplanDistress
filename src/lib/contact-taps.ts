import { BRAND } from "@/lib/config";

/**
 * Taps on our own phone number (tel:) and email address (mailto:) on the public site, recorded like the WhatsApp taps:
 * src/components/analytics/PageViewTracker.tsx → /api/a → contact_taps → /admin/analytics. They have a table of their
 * own, so a count of whatsapp_clicks is always WhatsApp alone. Shared by the browser and the server.
 */
export const CONTACT_KINDS = ["call", "email"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/** The Dubai day each tap started to be counted on the live site (its release), not the day of the first tap. */
export const TAPS_SINCE = { whatsapp: "2026-11-06", call: "2026-12-28", email: "2026-12-28" } as const;

const digits = (s: string) => s.replace(/\D/g, "");

/** Which of our own contact links this address is; null for any other link, a number or address that isn't ours included. */
export function contactKind(href: string): ContactKind | null {
  const m = /^(tel|mailto):([^?]*)/i.exec(href.trim());
  if (!m) return null;
  let to = m[2];
  try {
    to = decodeURIComponent(to);
  } catch {}
  if (m[1].toLowerCase() === "tel") return BRAND.phone && digits(to) === digits(BRAND.phone) ? "call" : null;
  return BRAND.email && to.trim().toLowerCase() === BRAND.email.toLowerCase() ? "email" : null;
}
