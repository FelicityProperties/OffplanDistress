"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { useT } from "@/i18n/client";
import { BRAND } from "@/lib/config";

const choices = ["now", "month", "later"] as const;
type Timing = (typeof choices)[number];

/** A voluntary timeline goes in the visitor's editable WhatsApp draft only. */
export function TransferRequest({ project, reference, url }: { project: string; reference: string; url: string }) {
  const t = useT("buyers");
  const [timing, setTiming] = useState<Timing | null>(null);
  if (!BRAND.whatsapp) return null;
  const message = [t("breakdown", { project, ref: reference }), timing && t(timing), url].filter(Boolean).join("\n");
  return (
    <div className="mt-5 rounded-2xl border border-border bg-secondary/60 p-5">
      <p className="font-semibold text-foreground">{t("review")}</p>
      <fieldset className="mt-3 min-w-0">
        <legend className="text-sm text-muted-foreground">{t("timing")}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {choices.map((choice) => (
            <button key={choice} type="button" aria-pressed={timing === choice}
              onClick={() => setTiming(timing === choice ? null : choice)}
              className="min-h-11 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white">
              {t(choice)}
            </button>
          ))}
        </div>
      </fieldset>
      <a href={`https://wa.me/${BRAND.whatsapp}?text=${encodeURIComponent(message)}`} data-wa="transfer" target="_blank" rel="noopener noreferrer"
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-2 text-center text-sm font-semibold text-white hover:bg-ink/90 sm:w-auto">
        <MessageCircle className="size-4 shrink-0" aria-hidden /> {t("check")}
      </a>
    </div>
  );
}
