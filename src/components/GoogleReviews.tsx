"use client";

import { usePathname } from "next/navigation";
import { FAB, FAB_VARS, floatingPlaces } from "@/components/WhatsAppButton";
import { useLocale, useT } from "@/i18n/client";
import { BRAND, GOOGLE_REVIEWS } from "@/lib/config";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Our rating on Google, opening our own Google listing. Words only: Google's rules allow no stars or home-made logo
 * beside its name, and want the date with the figures (GOOGLE_REVIEWS in config.ts).
 * `floating` sits beside the floating WhatsApp button from 1280px, on the pages that have that button; narrower
 * screens have no room there, so they get it in the page: in the home page's hero and in the footer, beside WhatsApp.
 */
export function GoogleReviews({ floating = false, className }: { floating?: boolean; className?: string }) {
  const t = useT("common");
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  if (floating && floatingPlaces(pathname).whatsapp === "never") return null;
  return (
    <a
      href={BRAND.mapsUrl}
      target="_blank"
      rel="noopener noreferrer"
      data-google-reviews=""
      {...(floating ? { "data-fab": "" } : {})}
      className={cn(
        "flex-col rounded-2xl border border-border bg-card px-4 py-2 text-start leading-tight text-foreground shadow-card transition-colors hover:border-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring print:hidden",
        floating ? cn(FAB_VARS, "fixed z-40 hidden justify-center xl:inline-flex") : "inline-flex xl:hidden",
        className,
      )}
      style={
        floating
          ? { insetInlineEnd: `calc(${FAB.edge} + ${FAB.size} + 0.75rem)`, bottom: `calc(${FAB.base} + ${FAB.edge})`, height: FAB.size }
          : undefined
      }
    >
      <span className="text-sm font-semibold">{t("googleRating", { rating: GOOGLE_REVIEWS.rating, count: GOOGLE_REVIEWS.count })}</span>
      <span className="mt-0.5 text-[0.6875rem] text-muted-foreground">{t("googleAsOf", { date: formatDate(GOOGLE_REVIEWS.asOf, locale) })}</span>
      <span className="sr-only">{t("googleOpens")}</span>
    </a>
  );
}
