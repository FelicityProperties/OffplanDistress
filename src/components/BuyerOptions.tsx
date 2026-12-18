import { ArrowUpRight, MessageCircle } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { translator } from "@/i18n/translator";
import { BRAND } from "@/lib/config";

/** Only fixed campaign labels go to Cockpit. Keep the search and listing out of the link. */
export function InvestorReports({ locale, placement }: { locale: Locale; placement: "home" | "market" | "deal" }) {
  const t = translator("buyers", locale);
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold text-foreground">{t("reports")}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t("pitch")}</p>
      </div>
      <a
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-foreground underline decoration-gold decoration-2 underline-offset-4"
        href={`https://felicitycockpit.com/pricing?utm_source=offplandistress&utm_medium=referral&utm_campaign=reports_${placement}`}
        target="_blank" rel="noopener noreferrer"
      >
        {t("pricing")} <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden />
      </a>
    </div>
  );
}

/** Use the same visible, validated filters as the chips. Never forward tracking tags or free-form URL text. */
export function ShortlistLink({ locale, labels }: { locale: Locale; labels: string[] }) {
  if (!BRAND.whatsapp || !labels.length) return null;
  const t = translator("buyers", locale);
  const message = [t("request"), ...new Set(labels)].join("\n");
  // Do not silently drop a buyer's criteria if a very long set of filters exceeds a mobile deep link.
  const href = `https://wa.me/${BRAND.whatsapp}?text=${encodeURIComponent(message)}`;
  if (href.length > 2000) return null;
  return (
    <a href={href} data-wa="shortlist" target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-center text-sm font-semibold text-foreground hover:bg-secondary">
      <MessageCircle className="size-4 shrink-0 text-success" aria-hidden /> {t("shortlist")}
    </a>
  );
}
