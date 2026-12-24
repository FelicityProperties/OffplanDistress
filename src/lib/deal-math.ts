import type { PlanInstalment } from "@/db/schema";
import { BUYER_PAYS_FEE, FEES, SELLER_PAYS_FEE } from "./config";

export type DealNumbers = {
  originalPrice: number;
  amountPaid: number;
  askingPrice: number;
  launchPrice: number | null;
  /**
   * Instalments past their due date and still unpaid on the developer's statement of account. They are part of the
   * remaining balance (original price − amount paid), but the developer wants them cleared before it issues the NOC,
   * so they are paid on transfer day instead of later. Null = not known.
   */
  overdueAmount?: number | null;
  /** Late-payment fees the developer has charged on those instalments: an extra cost, outside the sale value. */
  overduePenalty?: number | null;
  /**
   * The developer's NOC fee as invoiced, once our team has recorded it in the deal file; null/absent = not known, and
   * the FEES.nocEstimate is used.
   */
  nocFee?: number | null;
  /**
   * A bulk deal's number of units (src/db/schema.ts lotUnits); null for a single unit. Each unit is its own DLD transfer
   * and NOC, so the fixed fees count once per unit.
   */
  lotUnits: number | null;
};

/** How many transfers a listing is: a bulk deal's units, else one. */
export const transfersOf = (d: Pick<DealNumbers, "lotUnits">) => (d.lotUnits != null && d.lotUnits > 1 ? Math.floor(d.lotUnits) : 1);

/** A rate as whole basis points (0.02 → 200), so every fee below is integer arithmetic, in JS and in SQL alike. */
const bp = (rate: number) => Math.round(rate * 10_000);
export const FEE_BP = { commission: bp(FEES.commissionRate), vat: bp(FEES.vatRate), dld: bp(FEES.dldRate) } as const;

/**
 * `amount` × `rateBp` ÷ 10 000, rounded half up. The quotient of two integers is exact at .5, so this is the same as
 * round(numeric) in Postgres for amounts ≥ 0 (cashToCloseSql in src/lib/listings.ts builds on it).
 */
export function applyBp(amount: number, rateBp: number) {
  return Math.round((amount * rateBp) / 10_000);
}

/**
 * Fees fixed per transfer whatever the price: DLD registration + trustee office, and the developer's NOC (estimates). A
 * bulk deal pays them once per unit (transfersOf).
 */
export const FIXED_FEES_ESTIMATE = FEES.dldAdminEstimate + FEES.nocEstimate;

/**
 * In an off-plan assignment the buyer pays the seller for the equity already paid in (the asking price) and takes over
 * the remaining developer instalments. The sale value registered with DLD is the sum of the two.
 *
 * CASH AT TRANSFER (cashToClose) — one definition, mirrored in SQL by cashToCloseSql in src/lib/listings.ts, which the
 * /deals minTransfer/maxTransfer filters and the "cash" sort use; change both together:
 *   asking price (equity to the seller)
 *   + buyer fees: our commission + VAT on it (when the buyer pays our fee), the DLD transfer fee (FEES.dldRate of the
 *     sale value), DLD registration/trustee and developer NOC fees (FIXED_FEES_ESTIMATE per unit: a bulk deal's units
 *     are a transfer each; in a deal file, the NOC fee invoiced once recorded). Everything but our fee is an estimate,
 *     so the figure is always shown as "≈".
 *   + arrears: overdue instalments + late fees (null counts as 0), which the developer wants cleared before the NOC.
 * The overdue instalments are already inside the remaining balance, so the all-in total (totalCost) adds only the
 * late fees; they move from the plan to transfer day, and the plan still to pay after transfer is remaining − overdue.
 */
export function analyzeDeal(d: DealNumbers) {
  const remaining = Math.max(d.originalPrice - d.amountPaid, 0);
  const paidPct = d.originalPrice > 0 ? d.amountPaid / d.originalPrice : 0;
  const saleValue = d.askingPrice + remaining;
  const commission = applyBp(saleValue, FEE_BP.commission);
  const vat = applyBp(commission, FEE_BP.vat);
  const dld = applyBp(saleValue, FEE_BP.dld);
  const transfers = transfersOf(d);
  const dldAdmin = FEES.dldAdminEstimate * transfers;
  const noc = d.nocFee != null ? Math.max(d.nocFee, 0) : FEES.nocEstimate * transfers;
  const buyerFees = (BUYER_PAYS_FEE ? commission + vat : 0) + dld + dldAdmin + noc;
  const overdue = Math.max(d.overdueAmount ?? 0, 0);
  const penalty = Math.max(d.overduePenalty ?? 0, 0);
  const arrears = overdue + penalty;
  const totalCost = saleValue + buyerFees + penalty;
  const cashToClose = d.askingPrice + buyerFees + arrears;
  // What is still paid to the developer after transfer, by the plan (the overdue part was cleared on transfer day).
  const remainingAfterTransfer = Math.max(remaining - overdue, 0);
  const sellerDiscount = d.amountPaid - d.askingPrice; // positive: seller takes a loss to exit
  const discountVsLaunch = d.launchPrice && d.launchPrice > 0 ? 1 - saleValue / d.launchPrice : null;
  // The same against the original (SPA) price the seller signed: known for every listing, unlike today's launch
  // price, so it is the discount the chips lead with (mirrored in SQL by belowOriginal in src/lib/listings.ts).
  const discountVsOriginal = d.originalPrice > 0 ? 1 - saleValue / d.originalPrice : null;
  const savingVsOriginal = d.originalPrice - saleValue;
  // Buying new from the developer you'd also pay the 4% DLD fee on the launch price.
  const launchAllIn = d.launchPrice ? Math.round(d.launchPrice * (1 + FEES.dldRate)) : null;
  const savingVsLaunch = launchAllIn != null ? launchAllIn - totalCost : null;
  const sellerNet = d.askingPrice - (SELLER_PAYS_FEE ? commission + vat : 0);

  return {
    remaining,
    paidPct,
    saleValue,
    commission,
    vat,
    dld,
    dldAdmin,
    noc,
    transfers,
    buyerFees,
    overdue,
    penalty,
    arrears,
    totalCost,
    cashToClose,
    remainingAfterTransfer,
    sellerDiscount,
    discountVsLaunch,
    discountVsOriginal,
    savingVsOriginal,
    launchAllIn,
    savingVsLaunch,
    sellerNet,
  };
}

export type DealAnalysis = ReturnType<typeof analyzeDeal>;

export function platformFee(saleValue: number) {
  const commission = applyBp(saleValue, FEE_BP.commission);
  const vat = applyBp(commission, FEE_BP.vat);
  return { commission, vat, total: commission + vat };
}

// ——— Cash timeline ———————————————————————————————————————————————————————————————————————————————————————————

/** From an agreed offer (MOU / Form F) to the DLD transfer usually takes two to five weeks. */
export const TRANSFER_WINDOW_DAYS = { from: 14, to: 35 } as const;
/** An instalment due within this many days of today may fall before the transfer completes: who pays it is agreed. */
export const DUE_SOON_DAYS = 45;

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-10-26" + 14 → "2026-11-09" (calendar dates, no time zone involved). */
function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** First day of the calendar quarter holding `day`: "2027-06-30" → "2027-04-01". */
function quarterStart(day: string) {
  const [y, m] = day.split("-").map(Number);
  return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
}

// Sellers type milestone labels in English, Arabic or Chinese (交房 / 交付 = handover, 完工 / 竣工 = completion, 施工 /
// 建设 = construction). Developers' plans call the handover "completion" too ("On completion", "180 days post
// completion"), so "post-/after …" ("6 months from handover", "Completion + 12 months", بعد التسليم, 竣工后) and "pre-/
// before/until …" (قبل الإنجاز, 完工前) are checked before the word itself, for both words. "Completion" only counts when it
// isn't a construction milestone: a percentage next to it is how far the building has got ("on 50% completion",
// "completion of 70%", "عند إنجاز ٥٠٪", "完工 50%"), while one before "on / upon completion", or right after "on / post /
// before … completion" (عند / بعد / قبل الإنجاز, with the article), is the payment's share of the price ("40% on
// completion", "On completion 40%": the handover payment; "Post completion 10%").
// An offset may sit between "after" and the word: "12 months following handover", "بعد 6 أشهر من التسليم", "交房6个月后".
const POST_HANDOVER =
  /post[\s-]*hand\s*-?\s*over|(?:after|following)\s+(the\s+)?hand\s*-?\s*over|(days?|weeks?|months?|years?)\s+from\s+(the\s+)?hand\s*-?\s*over|hand\s*-?\s*over\s*\+\s*\d|بعد\s+.{0,25}?(ال)?(تسليم|استلام)|交[房付楼].{0,8}?后/i;
const POST_COMPLETION =
  /post[\s-]*completion|(?:after|following)\s+(the\s+)?completion|(days?|weeks?|months?|years?)\s+from\s+(the\s+)?completion|completion\s*\+\s*\d|بعد\s+.{0,25}?(ال)?(إنجاز|إكمال)|(?:完工|竣工).{0,8}?后/i;
// The handover payment itself, named first ("On handover (31-DEC-2028)", "Handover 40%", "عند التسليم", "交房时"): such a row
// stays the handover payment even when dated after the listing's handover date; any other handover-worded row dated
// later is after handover.
const ON_HANDOVER =
  /^\s*(?:(?:on|upon|at)\s+(?:the\s+)?)?(?:hand\s*-?\s*over|completion)\b|^\s*(?:عند\s+)?(?:ال)?(?:تسليم|استلام|إنجاز|إكمال)|^\s*(?:交[房付楼]|完工|竣工)时?(?![^（(]*后)/i;
const PRE_HANDOVER = /(?:pre|before|until|till|prior\s+to|up\s+to)[\s-]*(the\s+)?hand\s*-?\s*over|(?:قبل|حتى)\s+(ال)?(تسليم|استلام)|交[房付楼](?:之)?前/i;
const PRE_COMPLETION = /(?:pre|before|until|till|prior\s+to|up\s+to)[\s-]*(the\s+)?completion|(?:قبل|حتى)\s+(ال)?(إنجاز|إكمال)|(?:完工|竣工)(?:之)?前/i;
const HANDOVER_WORD = /hand\s*-?\s*over|تسليم|استلام|交[房付楼]/i;
const COMPLETION_WORD = /\bcompletion\b|إنجاز|إكمال|完工|竣工/i;
const PCT = String.raw`[\d٠-٩]+(?:[.,٫][\d٠-٩]+)?\s*[%％٪]`;
const COMPLETION_ANY = String.raw`completion|(?:ال)?(?:إنجاز|إكمال)|完工|竣工`;
const CONSTRUCTION_WORD = /construct|بناء|إنشاء|施工|建设|工程/i;
const STAGE = new RegExp(
  String.raw`${PCT}\s*(?:of\s+)?(?:the\s+)?(?:${COMPLETION_ANY})|(?:${COMPLETION_ANY})\s*(?:of\s+|(?:ب)?نسبة\s*)?${PCT}`,
  "i",
);
const SHARE = new RegExp(
  String.raw`(?:\b(?:on|upon|at|post|after|pre|before|until|till|prior\s+to|up\s+to)[\s-]+(?:the\s+)?completion|(?:عند|بعد|قبل|حتى)\s+ال(?:إنجاز|إكمال))\s*[:(–-]?\s*${PCT}`,
  "i",
);
const isConstruction = (label: string) => CONSTRUCTION_WORD.test(label) || (STAGE.test(label) && !SHARE.test(label));

const isPostHandover = (label: string) => POST_HANDOVER.test(label) || (POST_COMPLETION.test(label) && !isConstruction(label));
const isPreHandover = (label: string) => PRE_HANDOVER.test(label) || (PRE_COMPLETION.test(label) && !isConstruction(label));

function isHandoverLabel(label: string) {
  if (isPostHandover(label) || isPreHandover(label)) return false;
  return HANDOVER_WORD.test(label) || (COMPLETION_WORD.test(label) && !isConstruction(label));
}

type Bucket = { sum: number; count: number };
const bucket = (): Bucket => ({ sum: 0, count: 0 });
const add = (b: Bucket, amount: number) => {
  b.sum += amount;
  b.count += 1;
};

export type PlanSchedule = ReturnType<typeof planSchedule>;

/**
 * The listed payment plan laid out from a buyer's point of view, for "Your cash timeline" on the deal page.
 * `today` and every date are Dubai calendar dates ("YYYY-MM-DD"). Each instalment lands in exactly one bucket:
 *   - pastDue: its due date is before today. The plan was entered when the listing was made, so these were either
 *     paid since or are overdue; the developer's statement says which (the listing's arrears fields).
 *   - preHandover: due from today up to handover (`months`: from today to the handover date).
 *   - atHandover: the handover payment, by its label ("On handover", "عند التسليم"…), even when dated after the
 *     listing's handover date (`date`: then that later date, else the listing's), or, when no label says so, the last
 *     instalment dated in the handover quarter (up to the handover date). When the plan carries on after that row, it
 *     counts only if it is larger than the instalment after it and not one more of the same instalments as the one
 *     before it (a monthly plan running past handover has no handover payment); a row that should count anyway takes
 *     a label ("On handover"). A handover mortgage can finance it.
 *   - postHandover: labelled post-handover, or due after the handover date.
 *   - undated: no due date given.
 * transferDay is the usual window for the transfer if an offer is agreed today; dueSoon is the next instalment falling
 * due within DUE_SOON_DAYS (from the plan or from the listing's separately kept "next instalment", which sellers keep
 * up to date), so buyer and seller agree who pays it.
 */
export function planSchedule(
  paymentPlan: PlanInstalment[] | null | undefined,
  handoverDate: string | null,
  today: string,
  next?: { date: string | null; amount: number | null },
) {
  const plan = (paymentPlan ?? []).filter((p) => Number.isFinite(p.amount) && p.amount > 0);
  const handover = handoverDate && ISO_DAY.test(handoverDate) ? handoverDate : null;
  const dated = (p: PlanInstalment) => (p.dueDate && ISO_DAY.test(p.dueDate) ? p.dueDate : null);
  const labelledHandover = plan.some((p) => isHandoverLabel(p.label));
  const handoverQuarter = handover ? quarterStart(handover) : null;
  // With no label naming it, the handover payment is the last instalment dated in the handover quarter, up to the
  // handover date: only that one. Earlier ones in the quarter (a monthly plan, say) are paid before handover, and a
  // handover mortgage can't finance them.
  const lastInHandoverQuarter =
    !labelledHandover && handover && handoverQuarter
      ? plan.reduce<string | null>((last, p) => {
          const due = dated(p);
          const fits = due != null && due >= handoverQuarter && due <= handover && !isPreHandover(p.label);
          return fits && (last == null || due > last) ? due : last;
        }, null)
      : null;

  // A monthly plan that carries on after handover (1% a month, then 0.5% a month for years) has no handover payment:
  // the quarter's last row is one more instalment, not something a handover mortgage pays, and it stays with the
  // instalments before handover. So when the plan carries on after the row, it counts only if it is larger than the
  // instalment after it and not one more of the same instalments as the one before it, both allowing for rounding
  // (whole dirhams cut from 6,745.68 come out as 6,745 or 6,746, in either order). The rows of a date are counted
  // together, so their order in the plan doesn't matter. A plan that ends with the row keeps it as before.
  const handoverRow = (() => {
    if (lastInHandoverQuarter == null) return null;
    const onDate = (date: string, all: boolean) =>
      plan.reduce(
        (sum, p) => (dated(p) === date && (all || !(isPreHandover(p.label) || isPostHandover(p.label))) ? sum + p.amount : sum),
        0,
      );
    const dates = [...new Set(plan.map(dated).filter((d): d is string => d != null))].sort();
    const i = dates.indexOf(lastInHandoverQuarter);
    if (i === dates.length - 1) return lastInHandoverQuarter;
    const amount = onDate(lastInHandoverQuarter, false);
    const after = onDate(dates[i + 1], true);
    const before = i > 0 ? onDate(dates[i - 1], true) : null;
    const same = (x: number, y: number) => Math.abs(x - y) <= Math.max(1, y * 0.01);
    return amount > after && !same(amount, after) && (before == null || !same(amount, before)) ? lastInHandoverQuarter : null;
  })();

  const pastDue = bucket();
  const pre = bucket();
  const at = bucket();
  const post = bucket();
  const undated = bucket();
  // The label decides before the date: a plan's "On handover (31-DEC-2028)" row is the handover payment even when the
  // listing's own handover date is earlier, and the step is then dated by that row.
  let atDate = handover;
  for (const p of plan) {
    const due = dated(p);
    if (due && due < today) add(pastDue, p.amount);
    else if (isPostHandover(p.label)) add(post, p.amount);
    else if (isHandoverLabel(p.label) && (!(due && handover && due > handover) || ON_HANDOVER.test(p.label))) {
      add(at, p.amount);
      if (due && (atDate == null || due > atDate)) atDate = due;
    } else if (due && handover && due > handover) add(post, p.amount);
    else if (due != null && due === handoverRow && !isPreHandover(p.label)) add(at, p.amount);
    else if (due) add(pre, p.amount);
    else add(undated, p.amount);
  }
  const future = pre.sum + at.sum + post.sum + undated.sum;

  const days = handover ? Math.round((Date.parse(`${handover}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS) : null;
  const months = days == null ? null : Math.max(0, Math.round(days / 30.44));

  // The next instalment due in the next DUE_SOON_DAYS: from the plan, or the listing's own "next instalment" fields.
  const soonUntil = addDays(today, DUE_SOON_DAYS);
  const candidates: { dueDate: string; amount: number | null }[] = plan
    .filter((p) => {
      const due = dated(p);
      return due != null && due >= today && due <= soonUntil;
    })
    .map((p) => ({ dueDate: p.dueDate as string, amount: p.amount }));
  if (next?.date && ISO_DAY.test(next.date) && next.date >= today && next.date <= soonUntil) {
    const same = candidates.find((c) => c.dueDate === next.date);
    if (same) same.amount = next.amount && next.amount > 0 ? next.amount : same.amount;
    else candidates.push({ dueDate: next.date, amount: next.amount && next.amount > 0 ? next.amount : null });
  }
  candidates.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  const dueSoon = candidates[0] ?? null;

  return {
    transferDay: { from: addDays(today, TRANSFER_WINDOW_DAYS.from), to: addDays(today, TRANSFER_WINDOW_DAYS.to) },
    pastDue,
    preHandover: { ...pre, months },
    atHandover: { ...at, date: atDate },
    postHandover: post,
    undated,
    /** Sum of the instalments still ahead (every bucket but pastDue). */
    future,
    dueSoon,
  };
}

/**
 * A unit already handed over, shown as "Ready" instead of a handover quarter: its handover date is today or past (Dubai
 * dates), or it has no date but is fully paid with no plan rows, as a partner network's ready units come. The "Handover
 * by" filter and sort count those dateless ones as ready too (readyUndated in src/lib/listings.ts).
 */
export function isReady(
  l: { handoverDate: string | null; originalPrice: number; amountPaid: number; planRows: number },
  today: string,
) {
  if (l.handoverDate) return l.handoverDate <= today;
  return l.originalPrice > 0 && l.amountPaid >= l.originalPrice && l.planRows === 0;
}
