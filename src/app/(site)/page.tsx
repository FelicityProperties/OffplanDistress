import { InvestorReports } from "@/components/BuyerOptions";
import { GoogleReviews } from "@/components/GoogleReviews";
import Link from "@/components/LocaleLink";
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  Calculator,
  ChartNoAxesColumn,
  CheckCircle2,
  FileSignature,
  Info,
  Landmark,
  MessageCircle,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import { CtaBand } from "@/components/CtaBand";
import { communityName, DealCard } from "@/components/DealCard";
import { DealImage } from "@/components/DealImage";
import { DiscountBadges } from "@/components/DiscountBadges";
import { FeeCalculator } from "@/components/FeeCalculator";
import { ScrollFilm, type FilmScene } from "@/components/motion/ScrollFilm";
import { NewsletterBand } from "@/components/NewsletterBand";
import { SellerEstimateSection } from "@/components/sell/SellerEstimateSection";
import { StepsFlow } from "@/components/Steps";
import { WhatsAppCommunity } from "@/components/WhatsAppCommunity";
import { SampleBadge, SectionHeading } from "@/components/badges";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { getLocale, getT } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { BRAND, brandName, brokerName, FEES } from "@/lib/config";
import { BUYER_STEPS, FAQS, SELLER_STEPS } from "@/lib/content";
import { analyzeDeal, isReady } from "@/lib/deal-math";
import { formatAEDCompact, formatQuarter, refCode } from "@/lib/format";
import { featuredDeals, marketStats, watchedIds, type ListingCard } from "@/lib/listings";
import { MIN_LIVE, MIN_SAMPLE } from "@/lib/market";
import { prefillEmail } from "@/lib/newsletter";
import { dubaiToday } from "@/lib/permits";
import type { Locale } from "@/i18n/config";

const TRUST = [
  [Landmark, "rera"],
  [BadgeCheck, "spa"],
  [ShieldCheck, "settlement"],
  [FileSignature, "noc"],
] as const;

const HERO_POINTS = ["rera", "spa", "dld"] as const;

/** The floating "live deal" card in the hero: the first featured opportunity. */
async function HeroDeal({ deal, locale }: { deal: ListingCard; locale: Locale }) {
  const [t, tc] = await Promise.all([getT("home"), getT("common")]);
  const a = analyzeDeal(deal);
  return (
    <Link
      href={`/deals/${refCode(deal.refNo)}`}
      className="group relative block w-full max-w-sm rounded-3xl bg-card p-3 shadow-lift ring-1 ring-primary-foreground/25 transition-transform duration-300 hover:-translate-y-1 animate-float"
    >
      <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-muted">
        <DealImage src={deal.images[0]} alt={deal.projectName} priority className="transition-transform duration-700 group-hover:scale-105" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
        <div className="absolute start-3 top-3 flex gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/70 px-2.5 py-1 text-[11px] font-semibold text-primary-foreground backdrop-blur">
            <span className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-success" aria-hidden />
            {t("preview.eyebrow")}
          </span>
          {/* The original-price chip only: one line at this width. */}
          <DiscountBadges a={a} tc={tc} size="xs" primaryOnly />
        </div>
        <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2 text-primary-foreground">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{deal.projectName}</p>
            <p className="truncate text-xs text-primary-foreground/75">
              {communityName(tc, deal.community, deal.communityOther)} · {tc(`unit.${deal.unitType}`)}
            </p>
          </div>
          {deal.isSample && <SampleBadge />}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 px-2 pb-1 pt-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("preview.payNow")}</p>
          <p className="mt-0.5 text-2xl font-semibold leading-none text-foreground tabular">{formatAEDCompact(deal.askingPrice, locale)}</p>
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("preview.remaining")}</p>
          {/* As on the unit's card: overdue instalments are paid on transfer day, so they leave the plan. */}
          <p className="mt-0.5 text-2xl font-semibold leading-none text-foreground/75 tabular">
            {formatAEDCompact(a.remainingAfterTransfer, locale)}
          </p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 px-2 pb-1 pt-3 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <CalendarClock className="h-3.5 w-3.5" />
          {isReady(deal, dubaiToday()) ? tc("handoverReady") : t("preview.handover", { q: formatQuarter(deal.handoverDate, locale) })}
        </span>
        {a.savingVsLaunch != null && a.savingVsLaunch > 0 ? (
          <span className="inline-flex items-center gap-1 font-semibold text-success tabular">
            <TrendingDown className="h-3.5 w-3.5" aria-hidden />
            {tc("saveVsNew", { amount: formatAEDCompact(a.savingVsLaunch, locale) })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            {t("preview.cta")} <ArrowRight className="h-3.5 w-3.5 rtl:-scale-x-100" />
          </span>
        )}
      </div>
    </Link>
  );
}

export default async function Home() {
  const user = await getCurrentUser();
  const [featured, stats, watched, t, tc, locale] = await Promise.all([
    featuredDeals(6),
    marketStats(),
    watchedIds(user?.id),
    getT("home"),
    getT("common"),
    getLocale(),
  ]);

  // Live figures on the same terms as the Distress Index (enough real listings, averages from at least MIN_SAMPLE
  // units); until then the strip shows facts about the service instead of numbers from a handful of units.
  const liveData = stats.live >= MIN_LIVE;
  // The saving: against what the sellers paid the developer (known for every listing), or, when enough units carry
  // today's launch price, against that; with neither, the cell is left out rather than shown empty.
  const saving: [string, string] | null =
    stats.belowOriginal != null && stats.withOriginal >= MIN_SAMPLE
      ? [t("stats.belowOriginal"), `${(stats.belowOriginal * 100).toFixed(1)}%`]
      : stats.avgDiscount != null && stats.withLaunch >= MIN_SAMPLE
        ? [t("stats.discount"), `${(stats.avgDiscount * 100).toFixed(1)}%`]
        : null;
  const strip: [string, string][] = liveData
    ? [
        [t("stats.live"), stats.live.toLocaleString("en-AE")],
        [t("stats.value"), stats.value ? formatAEDCompact(stats.value, locale) : "—"],
        ...(saving ? [saving] : []),
        [t("stats.fee"), t("stats.feeValue")],
      ]
    : [
        [t("stats.fee"), t("stats.feeValue")],
        ...(FEES.payer === "buyer" ? [[t("stats.sellerFee"), t("stats.sellerFeeValue")] as [string, string]] : []),
        [t("stats.verification"), t("stats.verificationValue")],
        ...(BRAND.orn ? [[t("stats.orn"), BRAND.orn] as [string, string]] : []),
      ];

  const browse = (
    <Button asChild size="lg" variant="gold">
      <Link href="/deals">
        {tc("browseDeals")} <ArrowRight className="rtl:-scale-x-100" />
      </Link>
    </Button>
  );
  // No backdrop blur over the moving film (it would be redrawn on every frame of the clip): a navy fill instead, which
  // keeps its white label readable over the film's brightest frames. Hovered, the fill deepens and the outline brightens
  // (the variant's white hover fill would pale the label's ground).
  const sell = (
    <Button
      asChild
      size="lg"
      variant="heroOutline"
      className="bg-[oklch(0.16_0.05_262/0.42)] backdrop-blur-none hover:border-primary-foreground/55 hover:bg-[oklch(0.16_0.05_262/0.62)]"
    >
      <Link href="/sell">{tc("sellMyUnit")}</Link>
    </Button>
  );
  const caption = t("film.caption");
  // The film (src/components/motion/ScrollFilm.tsx, clips in public/film/): down to a tower, into a home, across it to
  // the keys, back out to the city at dusk. Its first scene is the hero, with the page's only h1 and the live deal card;
  // the others tell the same promises the page makes below, in the page's own words.
  const scenes: FilmScene[] = [
    {
      id: "arrive",
      clip: "scene-1",
      eyebrow: (
        <p className="inline-flex items-center gap-2 rounded-full border border-primary-foreground/15 bg-primary-foreground/10 px-3 py-1.5 text-xs font-medium text-primary-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-gold" /> {t("hero.badge")}
        </p>
      ),
      title: [
        { text: t("hero.titleStart") },
        // Chinese: the gold phrase (低于开盘价) stays on one line on phones; English and Arabic need to wrap it.
        { text: t("hero.titleHighlight"), className: "text-gradient-gold", wrapClassName: "max-lg:[&:lang(zh)]:whitespace-nowrap" },
        { text: t("hero.titleEnd") },
      ],
      titleId: "home-title",
      // Balanced lines on phones (no orphaned last word), sized to fit a short phone screen with the copy under it.
      titleClassName: "max-w-3xl text-[clamp(2rem,5.6vh,2.6rem)] leading-[1.04] max-lg:text-balance sm:text-6xl lg:text-7xl",
      lead: t("hero.sub"),
      cta: (
        <>
          {browse}
          {sell}
        </>
      ),
      extra: (
        <>
          <ul className="flex flex-col gap-2.5 text-sm text-primary-foreground/80 sm:flex-row sm:flex-wrap sm:gap-x-6">
            {HERO_POINTS.map((id) => (
              <li key={id} className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-gold" />
                {t(`hero.point.${id}`)}
              </li>
            ))}
          </ul>
          <GoogleReviews className="mt-4" />
        </>
      ),
      aside: featured[0] ? <HeroDeal deal={featured[0]} locale={locale} /> : undefined,
      caption,
    },
    {
      id: "verified",
      clip: "scene-2",
      place: "bottom",
      eyebrow: t("trust.eyebrow"),
      title: t("trust.spa.title"),
      titleId: "film-verified",
      lead: t("trust.spa.desc"),
      caption,
    },
    {
      id: "settled",
      clip: "scene-3",
      // At the top: the scene ends on the keys, low in the frame.
      place: "top",
      align: "end",
      title: t("trust.settlement.title"),
      titleId: "film-settled",
      lead: t("trust.settlement.desc"),
      caption,
    },
    {
      id: "transfer",
      clip: "scene-4",
      // At the bottom: the film ends on the finished tower, its lit crown at the top of the frame.
      place: "bottom",
      align: "center",
      still: "last",
      eyebrow: tc("howItWorks"),
      title: t("how.title"),
      titleId: "film-transfer",
      // A sequence: on phones its lines break only between steps (see SectionHeading).
      titleClassName: "text-3xl leading-[1.08] max-lg:break-keep sm:text-5xl",
      lead: t("how.sub"),
      cta: (
        <>
          {browse}
          {sell}
        </>
      ),
      caption,
    },
  ];

  return (
    <>
      {/* The film: the hero, then three scenes scrubbed by the scroll (still frames without motion). */}
      <ScrollFilm underHeader scenes={scenes} />

      {/* Market stats, overlapping the hero */}
      <div className="container-page relative z-10 -mt-14">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/70 shadow-lift md:grid-cols-4">
          {strip.map(([label, value]) => (
            <div key={label} className="bg-card px-3.5 py-4 sm:px-6 sm:py-5">
              {/* Phones: sized to the half-width cell, so every value is one line from 390px ("AED 659.76M" no longer
                  breaks after "AED"); on smaller phones only the longest wrap, at their space ("2% / commission"). */}
              <p className="text-[length:clamp(1rem,4.6vw,1.25rem)]/7 font-semibold tabular sm:text-3xl">{value}</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                {liveData && <span className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-success" aria-hidden />}
                {label}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Featured deals (sections: 56px apart on phones, 96px from sm as before) */}
      <section className="container-page py-14 sm:py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionHeading eyebrow={t("featured.eyebrow")} title={t("featured.title")} sub={t("featured.sub")} />
          <Button asChild variant="outline" className="rounded-full" data-reveal="fade" data-reveal-delay="300">
            <Link href="/deals">
              {t("featured.viewAll")} <ArrowRight className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        {featured.length ? (
          <>
            <div data-reveal="stagger" data-reveal-fx="card" className="mt-8 grid gap-6 sm:mt-12 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((d) => (
                <DealCard key={d.id} deal={d} watching={watched.has(d.id)} />
              ))}
            </div>
            {featured.some((d) => d.isSample) && (
              <p className="mt-6 flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
                {tc("sampleLegend")}
              </p>
            )}
          </>
        ) : (
          <div data-reveal="card" className="mt-8 rounded-3xl border border-dashed bg-card p-8 text-center sm:mt-12 sm:p-12">
            <p className="font-display text-xl font-semibold">{t("featured.emptyTitle")}</p>
            <p className="mt-2 text-sm text-muted-foreground">{t("featured.emptyBody")}</p>
            <Button asChild className="mt-6">
              <Link href="/signup">{t("featured.emptyCta")}</Link>
            </Button>
          </div>
        )}
        <InvestorReports locale={locale} placement="home" />
      </section>

      {/* The WhatsApp deals community, then the daily newsletter: two ways to get the deals above first */}
      <WhatsAppCommunity locale={locale} className="container-page pb-8 sm:pb-12" />
      <NewsletterBand defaultEmail={prefillEmail(user)} />

      {/* How it works */}
      <section className="relative isolate overflow-hidden bg-secondary py-14 sm:py-24">
        <div aria-hidden className="absolute inset-0 -z-10 bg-grid-light mask-fade-b" />
        <div className="container-page">
          <SectionHeading center eyebrow={tc("howItWorks")} title={t("how.title")} sub={t("how.sub")} />
          <div data-reveal="stagger" data-reveal-fx="card" data-reveal-step="140" className="mt-8 grid gap-6 sm:mt-14">
            <StepsFlow title={t("how.sellers")} steps={SELLER_STEPS} tone="ink" />
            <StepsFlow title={t("how.buyers")} steps={BUYER_STEPS} tone="gold" />
          </div>
          {/* Phones: full-width buttons whose label may wrap ("Behind on payments? Compare your options" is wider
              than a 320px screen and was cut off on both sides). */}
          <div data-reveal="rise" className="mt-8 flex flex-col items-center justify-center gap-3 sm:mt-10 sm:flex-row sm:gap-4">
            <Button
              asChild
              variant="outline"
              className="rounded-full bg-card max-sm:h-auto max-sm:min-h-11 max-sm:w-full max-sm:whitespace-normal max-sm:py-2.5 max-sm:text-center max-sm:leading-snug"
            >
              <Link href="/exit-calculator">
                <Calculator aria-hidden /> {t("how.exitLink")}
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              className="rounded-full max-sm:h-auto max-sm:min-h-11 max-sm:w-full max-sm:whitespace-normal max-sm:py-2.5 max-sm:text-center max-sm:leading-snug"
            >
              <Link href="/market">
                <ChartNoAxesColumn aria-hidden /> {t("how.indexLink")} <ArrowRight className="rtl:-scale-x-100" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Sellers: a free estimate, no account needed */}
      <SellerEstimateSection signedIn={!!user} />

      {/* Pricing */}
      <section className="container-page grid items-center gap-10 overflow-x-clip py-14 sm:gap-12 sm:py-24 lg:grid-cols-2">
        <div>
          <SectionHeading eyebrow={t("pricing.eyebrow")} title={t("pricing.title")} sub={t("pricing.sub")} />
          <Button asChild variant="link" className="mt-6 px-0" data-reveal="fade" data-reveal-delay="300">
            <Link href="/fees">
              {t("pricing.link")} <ArrowRight className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        <div data-reveal="card" className="relative">
          <div aria-hidden className="absolute -inset-6 -z-10 rounded-[2rem] bg-glow-gold opacity-40" />
          <FeeCalculator />
        </div>
      </section>

      {/* Trust */}
      <section className="relative isolate overflow-hidden bg-ink-gradient py-14 text-primary-foreground sm:py-24">
        <div aria-hidden className="absolute inset-0 -z-10 bg-dots-dark opacity-50 mask-fade-b" />
        <div aria-hidden className="absolute -end-40 -top-20 -z-10 h-96 w-96 bg-glow-gold opacity-30" />
        <div className="container-page">
          <SectionHeading tone="dark" eyebrow={t("trust.eyebrow")} title={t("trust.title")} />
          <div className="mt-8 grid gap-4 sm:mt-12 md:grid-cols-2 lg:grid-cols-3">
            <div data-spotlight="" className="flex flex-col justify-between rounded-3xl p-7 glass-dark md:row-span-2">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gold text-gold-foreground shadow-gold">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div className="mt-10">
                <p className="text-5xl font-semibold text-gradient-gold tabular">{t("trust.stat.value")}</p>
                <p className="mt-3 text-lg font-semibold">{t("trust.stat.label")}</p>
                <p className="mt-2 text-sm leading-relaxed text-primary-foreground/70">{t("trust.stat.body")}</p>
              </div>
            </div>
            {TRUST.map(([Icon, id]) => (
              <div key={id} data-spotlight="" className="rounded-3xl p-6 glass-dark transition-colors hover:bg-primary-foreground/[0.07]">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary-foreground/10 text-gold">
                  <Icon className="h-5 w-5" />
                </span>
                <p className="mt-5 font-semibold">{t(`trust.${id}.title`)}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-primary-foreground/70">{t(`trust.${id}.desc`)}</p>
              </div>
            ))}
          </div>
          {/* The licence details behind "RERA-licensed", spelled out */}
          <dl data-reveal="rise" className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-primary-foreground/10 bg-primary-foreground/10 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                [t("licence.company"), brandName(locale)],
                [t("licence.orn"), BRAND.orn],
                [t("licence.tradeLicence"), BRAND.licence],
                [t("licence.broker"), `${brokerName(locale)} · ${BRAND.broker.brn}`],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="bg-ink/80 px-5 py-4">
                <dt className="text-xs uppercase tracking-wider text-primary-foreground/55">{k}</dt>
                <dd className="mt-1 font-semibold text-primary-foreground tabular">
                  <bdi>{v}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* FAQ */}
      <section className="container-page grid gap-8 py-14 sm:gap-12 sm:py-24 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <SectionHeading eyebrow={t("faq.eyebrow")} title={t("faq.title")} />
          <div data-reveal="card" data-reveal-delay="200" className="mt-8 rounded-2xl border bg-card p-6 shadow-card">
            <p className="font-semibold">{t("faq.more")}</p>
            <Button asChild variant="outline" className="mt-4 rounded-full">
              <Link href="/contact">
                <MessageCircle /> {t("faq.contact")}
              </Link>
            </Button>
          </div>
        </div>
        <Accordion type="single" collapsible data-reveal="card" data-reveal-delay="120" className="rounded-2xl border bg-card px-6 shadow-card">
          {FAQS.map((id) => (
            <AccordionItem key={id} value={id} className="last:border-b-0">
              <AccordionTrigger className="py-5 text-start text-base font-semibold">{t(`faq.${id}.q`)}</AccordionTrigger>
              <AccordionContent className="leading-relaxed text-muted-foreground">{t(`faq.${id}.a`)}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <CtaBand />
    </>
  );
}
