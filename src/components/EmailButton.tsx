"use client";

import { useRef } from "react";
import { Mail } from "lucide-react";
import { usePathname } from "next/navigation";
import { FAB, FAB_AWAY, FAB_VARS, floatingPlaces, useClearOfPage } from "@/components/WhatsAppButton";
import { useLocale } from "@/i18n/client";
import { BRAND } from "@/lib/config";
import { cn } from "@/lib/utils";

const LABEL = { en: "Email us", ar: "راسلنا عبر البريد الإلكتروني", zh: "通过电子邮件联系我们" } as const;

/**
 * Floating email shortcut, mirroring the WhatsApp button on the opposite side:
 * WhatsApp sits in the bottom end corner, this in the bottom start corner (in Arabic they swap sides), at the same
 * size and height.
 * Same visibility rules as WhatsApp (hidden in admin, desktop-only where WhatsApp is,
 * and on phones it fades out rather than covering page controls).
 */
export function EmailButton() {
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const ref = useRef<HTMLAnchorElement>(null);
  const place = floatingPlaces(pathname).whatsapp;
  const shown = Boolean(BRAND.email) && place !== "never";
  const clear = useClearOfPage(ref, pathname, shown && place === "always");
  if (!shown) return null;
  const label = LABEL[locale] ?? LABEL.en;
  return (
    <a
      ref={ref}
      href={`mailto:${BRAND.email}?subject=${encodeURIComponent("OffplanDistress enquiry")}`}
      aria-label={label}
      title={label}
      data-email="floating"
      data-fab=""
      className={cn(
        FAB_VARS,
        "fixed z-40 grid place-items-center rounded-full bg-ink text-gold shadow-lift ring-4 ring-background/70 transition-[bottom,opacity,translate,scale,visibility] duration-200 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-ring motion-reduce:transition-none print:hidden",
        place === "desktop" ? "max-lg:hidden" : !clear && FAB_AWAY,
      )}
      style={{ insetInlineStart: FAB.edge, bottom: `calc(${FAB.base} + ${FAB.edge})`, width: FAB.size, height: FAB.size }}
    >
      <Mail className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden="true" />
    </a>
  );
}
