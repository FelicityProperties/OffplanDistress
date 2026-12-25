#!/usr/bin/env node
// The daily DistressStock sync (runbook: .claude/skills/distressstock-sync/SKILL.md). It reads the partner site and keeps
// scripts/partner-stock/distressstock.json — the offplandistress-import/1 file the production build imports
// (scripts/import-partner-stock.mjs) — in step with it, together with the payment plans the agent transcribes into
// scripts/partner-stock/distressstock-plans.json (each plan is an image on the site, read by a person or an agent with
// vision, never by code). Nothing here touches the database.
//
//   fetch --raw <dir>      logs in with DISTRESSSTOCK_PASSWORD, saves the index and every unit page under <dir>
//                          (index.html, units/<ref>.html, cookies.txt), parses them into <dir>/units.json, saves each
//                          payment-plan image under <dir>/plans/ (plus a PNG copy for the agent's image reader) and
//                          writes <dir>/delta.json against the plans file and the manifest production imported:
//                          origin/main's, from git (readBase; without git, the manifest file as the day's first fetch
//                          found it, kept as <dir>/base.json).
//   build --raw <dir> [--today YYYY-MM-DD] [--allow-mass-removal]
//                          rewrites the manifest from <dir>/units.json + the plans file + the manifest production
//                          imported (readBase). Exit 2 when a unit still needs its plan transcribed (the file is
//                          written anyway), 3 when the run would mark too many units removed (nothing written).
//   diff --raw <dir>       prints <dir>/delta.json's summary again.
//   delta --raw <dir>      recomputes <dir>/delta.json from the saved pages (no network: after editing the plans file).
//   parse --raw <dir>      re-parses the saved pages into <dir>/units.json (no network; what the tests use).
//   sheet --raw <dir> [--ref <ref>]…
//                          contact sheets for the photo curation: for every unit in delta.json's needsPhotos (listed, no
//                          entry in the photos file) or the refs given, downloads the page's OVERVIEW images (up to 12,
//                          cached under <dir>/photos/) and writes <dir>/sheets/<ref>.png — thumbnails, each with its
//                          index, and the KEYPLAN image last as K (full size in <dir>/sheets/<ref>-keyplan.png) — and
//                          <dir>/sheets/<ref>.json, the image urls by index.
//
// scripts/partner-stock/distressstock-photos.json is the photo order the team curates, so the building leads a unit's
// gallery (the site's first image is usually a location map):
//   { "format": "offplandistress-photos/1", "source": "distressstock", "photos": { "<ref>": ["<absolute image url>", …] } }
// hero first, at most 4 urls; the keyplan is never listed (the build appends it). A listed unit with an entry gets those
// urls in that order + its keyplan last as its manifest photos — the one it was first listed with, <ref>-k0.webp: the
// page's KEYPLAN image then, or its PAYMENT PLAN image where the broker swapped the two (keyplanOf); one without keeps
// the page's first 4 OVERVIEW images + keyplan (and its previous list on rebuilds). File names stay with their image — a
// url the unit already had keeps its name, a new one is <ref>-<8 hex of sha1(url)>.webp — so the import, which keys
// photos by name, never fetches a picture twice; it then puts the listing's gallery in the manifest's order.
//
// Plain Node 22; sharp (already a dependency) is only used for the PNG copies and the contact sheets. PARTNER_STOCK_DIR
// names another folder holding the manifest, the plans file and the photos file (the tests work on copies that way).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://distressonly.deals";
const HOST = new URL(SITE).hostname;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(path.dirname(HERE));
const STOCK_DIR = process.env.PARTNER_STOCK_DIR ? path.resolve(process.env.PARTNER_STOCK_DIR) : HERE;
const MANIFEST_PATH = path.join(STOCK_DIR, "distressstock.json");
const PLANS_PATH = path.join(STOCK_DIR, "distressstock-plans.json");
const PHOTOS_PATH = path.join(STOCK_DIR, "distressstock-photos.json");
const IMPORT_FORMAT = "offplandistress-import/1";
const PLANS_FORMAT = "offplandistress-plans/1";
const PHOTOS_FORMAT = "offplandistress-photos/1";
/** Curated urls per unit (the keyplan comes on top; the import takes IMPORT_MAX_PHOTOS in all). */
const CURATED_MAX = 4;
/** The contact sheets: up to SHEET.max OVERVIEW images as SHEET.w × SHEET.h thumbnails in SHEET.cols columns. */
const SHEET = { max: 12, cols: 4, w: 240, h: 170, gap: 8, title: 30 };
const SHEET_GAP_MS = 150;
const SOURCE = { key: "distressstock", name: "DistressStock", url: SITE };
const USER_AGENT = "Mozilla/5.0 (compatible; OffplanDistress-sync/1.0)";
const REQUEST_GAP_MS = 200;
const FETCH_TIMEOUT_MS = 30_000;
/** A unit gone from the site stays in the manifest, marked removed, this long (the import withdraws it meanwhile). */
const REMOVED_KEEP_DAYS = 90;
/** The safety valve: more than this share of the listed units (and more than MASS_REMOVAL_MIN) gone at once is not believed. */
const MASS_REMOVAL_SHARE = 0.25;
const MASS_REMOVAL_MIN = 3;
/** The source spreadsheet rounds VAT per line, so its printed totals can be a dirham or two off the rows. */
const ROUNDING_AED = 2;
const INT_MAX = 2_147_483_647;
const UNIT_TYPES = ["studio", "1br", "2br", "3br", "4br", "5br", "townhouse", "villa", "penthouse", "bulk"];
/**
 * Areas outside the emirate of Dubai: never listed, no DLD permit applies there. A name counts as a whole word or phrase
 * anywhere in the posted area ("Al Marjan Island" names Marjan), not inside another word nor as a road's name ("Al Ain
 * Road" runs through Dubai: an unknown area, NON_DUBAI_RE), and never in an area we know to be in Dubai (exclusion).
 */
const NON_DUBAI = [
  "Saadiyat Island",
  "Yas Island",
  "Yas Bay",
  "Al Reem Island",
  "Al Maryah Island",
  "Hudayriyat",
  "Jubail Island",
  "Al Raha",
  "Abu Dhabi",
  "Al Ain",
  "Sharjah",
  "Aljada",
  "Ajman",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Marjan",
  "Mina Al Arab",
  "Fujairah",
];
/** Each NON_DUBAI name as a whole word or phrase, any case, unless a road's name follows it ("Al Ain Road"). */
const NON_DUBAI_RE = NON_DUBAI.map((a) => new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b(?!\\s+(?:road|rd|street|st|highway)\\b)`, "i"));
/**
 * Posted areas in Dubai that are neither on our list (src/lib/config.ts COMMUNITIES) nor in COM_MAP / COM_NAMES below,
 * lower case: listed as "Other" with the posted name. Any other area is not listed until someone checks where it is
 * (assess: skipped, and the summary says so) — a Dubai area is added here, one outside Dubai to NON_DUBAI; a unit
 * outside Dubai can't carry a Trakheesi permit, so it must never reach "Publish all N on Felicity's permits".
 */
const DUBAI_AREAS = [
  "al barsha",
  "al barsha south",
  "al habtoor city",
  "al khail heights",
  "al quoz",
  "al satwa",
  "al sufouh",
  "al warqa",
  "al wasl",
  "arabian ranches",
  "arabian ranches 2",
  "arabian ranches 3",
  "barsha heights",
  "bluewaters",
  "bluewaters island",
  "bur dubai",
  "city walk",
  "deira",
  "discovery gardens",
  "district one",
  "dubai design district",
  "dubai festival city",
  "dubai harbour",
  "dubai healthcare city",
  "dubai science park",
  "dubai silicon oasis",
  "dubai studio city",
  "emaar south",
  "emirates hills",
  "golf city",
  "international city",
  "jebel ali",
  "jumeirah",
  "jumeirah bay",
  "jumeirah beach residence",
  "jumeirah garden city",
  "jumeirah golf estates",
  "jumeirah heights",
  "jumeirah islands",
  "jumeirah park",
  "la mer",
  "mina rashid",
  "mirdif",
  "mudon",
  "nad al sheba",
  "palm jebel ali",
  "ras al khor",
  "sobha hartland 2",
  "the greens",
  "the lakes",
  "the meadows",
  "the springs",
  "the views",
  "the world islands",
  "tilal al ghaf",
  "umm suqeim",
  "wadi al safa 3",
  "wasl 1",
  "zabeel",
];

// Posted names → our lists (src/lib/config.ts); anything else becomes "Other" with the posted name (DEV_NAMES / COM_NAMES
// fix its spelling). Same tables as the first import.
const DEV_MAP = {
  damac: "DAMAC",
  "nakheel properties": "Nakheel",
  "binghatti developers": "Binghatti",
  "meydan group": "Meydan",
  "al habtoor group": "Al Habtoor",
  "marjid al futtaim": "Majid Al Futtaim",
};
const DEV_NAMES = { igo: "IGO", aqua: "Aqua Properties", ahs: "AHS", "r.evolution": "R.Evolution" };
const COM_MAP = {
  beachfront: "Emaar Beachfront",
  "maritime city": "Dubai Maritime City",
  "creek harbour": "Dubai Creek Harbour",
  "dubai hills": "Dubai Hills Estate",
  "dubai hills estates": "Dubai Hills Estate",
  "dubai land": "Dubailand",
  mbr: "Mohammed Bin Rashid City",
  "dubailand residence complex": "Dubai Land Residence Complex",
  "dubai land residences complex": "Dubai Land Residence Complex",
  jvt: "Jumeirah Village Triangle",
  // DLD: Essenlife Residence ("JVT District 3" on the site) is registered in Al Barsha South Fifth, which is JVT.
  "jvt district 3": "Jumeirah Village Triangle",
  jvc: "Jumeirah Village Circle",
  jlt: "Jumeirah Lake Towers",
  "damac hills": "DAMAC Hills",
  "damac hills ii": "DAMAC Hills 2",
  "dubai island": "Dubai Islands",
  // DLD: Damac Riverside's buildings are registered in Dubai Investment Park Second.
  "damac riverside": "Dubai Investment Park",
};
const COM_NAMES = {
  "sobha hartland ii": "Sobha Hartland II",
  difc: "DIFC",
  jbr: "JBR",
  "damac sun city": "DAMAC Sun City",
  "damac islands": "DAMAC Islands",
  // DLD: a master project of its own in Al Yelayiss 1, next to DAMAC Islands.
  "damac islands 2": "DAMAC Islands 2",
  "port de la mer": "Port de La Mer",
  "rashid yachts & marina": "Rashid Yachts & Marina",
};
/** Project names misspelt on the site (lower case) → the developer's spelling, so the units share one project page. */
const PROJECT_NAMES = {
  "canal flont residences": "Canal Front Residences",
  // Emaar South's Greenspoint, as DLD registers it (posted as "Greenpoint" on 16 Dec 2026).
  greenpoint: "Greenspoint",
};
const FEATURE_KEYS = [
  "Balcony",
  "Parking",
  "2 Parking spaces",
  "Pool",
  "Pool on the Balcony",
  "Direct access to the Pool",
  "Private garden",
  "Fully furnished",
  "Semi furnished",
  "Fully Upgraded",
  "Study, Maid and Driver's room",
];
/** Rooms the site posts with the bedrooms ("3-BR+MAID'S", "1-BR+STUDY", "2-BR+STORAGE") → their names among the features. */
const EXTRA_ROOMS = { MAID: "Maid's room", STUDY: "Study", STORAGE: "Storage room" };
const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const LISTING_KEYS = [
  "projectName",
  "developer",
  "developerOther",
  "community",
  "communityOther",
  "unitType",
  "sizeSqft",
  "lotUnits",
  "floor",
  "view",
  "originalPrice",
  "amountPaid",
  "askingPrice",
  "handoverDate",
  "nextInstalmentDate",
  "nextInstalmentAmount",
  "paymentPlan",
  "motivation",
  "description",
];
const UNIT_KEYS = ["ref", "url", "posted", "listing", "photos", "notes", "removed"];

// ---------------------------------------------------------------------------------------------------------------------
// Small helpers. The parser and the builder were first written in Python and the committed manifest came from them, so
// the text handling keeps Python's semantics where JavaScript's differ: str.strip() / \s cover the characters of
// str.isspace() (not U+FEFF or U+2060, which trim() would eat), round() is half-to-even, slices count code points.

const PY_WS = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_STRIP_RE = new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "g");
const pyStrip = (s) => String(s ?? "").replace(PY_STRIP_RE, "");
const FIELD_RE = new RegExp(`^([^–:]{2,60}?)[${PY_WS}]*[–:][${PY_WS}]*([^\\n]+)$`);
const MONEY_RE = new RegExp(`AED[${PY_WS}]*([\\d,${PY_WS}.]+)`);
const QUARTER_RE = new RegExp(`^Q([1-4])[${PY_WS}]*(\\d{4})`);
const cut = (s, n) => [...String(s ?? "")].slice(0, n).join("");
const pyRound = (x) => {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
};
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const byRef = (a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0);
const rel = (p) => (p.startsWith(`${ROOT}${path.sep}`) ? path.relative(ROOT, p) : p);
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const dubaiToday = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400e3);

export function isCalendarDay(v) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function die(message, code = 1) {
  console.error(`sync-distressstock: ${message}`);
  process.exit(code);
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function writeJson(file, data) {
  await writeFile(file, `${JSON.stringify(data, null, 1)}\n`);
}

const absoluteUrl = (src) => (/^https?:\/\//.test(src) ? src : SITE + (src.startsWith("/") ? "" : "/") + src);

// ---------------------------------------------------------------------------------------------------------------------
// The unit page parser.

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\xa0",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bull: "•",
  middot: "·",
  deg: "°",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  minus: "−",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  sup2: "²",
  sup3: "³",
};

export function unescapeHtml(s) {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const stripTags = (s) => s.replace(/<[^>]*>/g, "");
const text = (s) => pyStrip(unescapeHtml(stripTags(s)));

/** The refs the catalogue lists (href="/u/<ref>"), in page order, each once. */
export function indexRefs(html) {
  return [...new Set([...html.matchAll(/href="\/u\/([A-Za-z0-9_-]+)"/g)].map((m) => m[1]))];
}

/**
 * One unit page → {ref, url, title, posted, fields, extras, notes, sections}: the <li> lines as "Label – value" /
 * "Label: value" fields (the rest as extras), the <h3> headings with the images under each, the <p> paragraphs.
 */
export function parseUnitPage(html, ref) {
  const title = /<h1 class="v2-unit-title">([\s\S]*?)<\/h1>/.exec(html);
  const date = /<p class="v2-unit-date">([\s\S]*?)<\/p>/.exec(html);
  const start = html.indexOf('<div class="v2-unit-body">');
  const end = html.indexOf("</article>");
  if (!title || !date || start < 0 || end < start) throw new Error(`${ref}: not a unit page`);
  const body = html.slice(start, end);
  const fields = {};
  const extras = [];
  for (const m of body.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const line = text(m[1]);
    if (!line) continue;
    const f = FIELD_RE.exec(line);
    if (f) fields[f[1]] = f[2];
    else extras.push(line);
  }
  const sections = [];
  let current = null;
  for (const m of body.matchAll(/<h3>([\s\S]*?)<\/h3>|<img[^>]*src="([^"]+)"/g)) {
    if (m[1] !== undefined) {
      current = { heading: text(m[1]), images: [] };
      sections.push(current);
    } else if (current) current.images.push(m[2]);
  }
  const notes = [...body.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => text(m[1])).filter(Boolean);
  return { ref, url: `${SITE}/u/${ref}`, title: text(title[1]), posted: pyStrip(date[1]), fields, extras, notes, sections };
}

/** The payment plan's images (the section headed "PAYMENT PLAN"), as absolute URLs. */
const planImages = (u) =>
  u.sections.filter((s) => s.heading.toUpperCase().includes("PAYMENT PLAN")).flatMap((s) => s.images).map(absoluteUrl);

// ---------------------------------------------------------------------------------------------------------------------
// Our rules: the lists and limits the production import enforces, read from the TypeScript they live in so they can't
// drift (src/lib/config.ts, src/lib/import-format.ts; the field limits below mirror src/lib/listing-schema.ts and
// scripts/import-partner-stock.mjs checkListing, the stricter of the two where they differ).

async function repoRules() {
  const config = await readFile(path.join(ROOT, "src/lib/config.ts"), "utf8");
  const format = await readFile(path.join(ROOT, "src/lib/import-format.ts"), "utf8");
  const find = (source, file, pattern, name) => {
    const m = new RegExp(pattern).exec(source);
    if (!m) throw new Error(`${file}: ${name} not found — the sync script needs updating`);
    return m[1];
  };
  const list = (name) => {
    const body = find(config, "src/lib/config.ts", `export const ${name} = \\[([\\s\\S]*?)\\];`, name).replace(/\/\/.*$/gm, "");
    return [...new Set([...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]))];
  };
  const num = (name) => Number(find(format, "src/lib/import-format.ts", `export const ${name} = ([\\d_]+);`, name).replace(/_/g, ""));
  const re = (name) => new RegExp(find(format, "src/lib/import-format.ts", `export const ${name} = /(.*)/;`, name));
  return { DEV: list("DEVELOPERS"), COM: list("COMMUNITIES"), maxPhotos: num("IMPORT_MAX_PHOTOS"), maxNotes: num("IMPORT_MAX_NOTES"), refRe: re("IMPORT_REF_RE") };
}

/** Why the production import would refuse the entry, or nothing. */
export function validateEntry(e, rules) {
  const p = [];
  const l = isObject(e.listing) ? e.listing : {};
  const str = (v, max, label, min = 0) => {
    if (v == null) {
      if (min) p.push(`${label} missing`);
      return;
    }
    if (typeof v !== "string") return void p.push(`${label} not text`);
    const t = v.trim();
    if (t.length < min) p.push(`${label} shorter than ${min} characters`);
    if (t.length > max) p.push(`${label} longer than ${max} characters`);
  };
  const int = (v, label, { min = 0, max = INT_MAX, optional = false } = {}) => {
    if (v == null) return void (optional || p.push(`${label} missing`));
    if (!Number.isInteger(v) || v < min || v > max) p.push(`${label} not a whole number between ${min} and ${max}`);
  };
  const day = (v, label) => void (v == null || isCalendarDay(v) || p.push(`${label} not a calendar day`));
  const url = (v, label) => void (v == null || (typeof v === "string" && v.length <= 500 && /^https?:\/\/\S+$/.test(v)) || p.push(`${label} not a web address`));
  if (typeof e.ref !== "string" || !rules.refRe.test(e.ref)) p.push("ref");
  url(e.url, "url");
  day(e.posted, "posted");
  day(e.removed, "removed");
  str(e.notes, rules.maxNotes, "notes");
  if (!Array.isArray(e.photos) || e.photos.length > rules.maxPhotos) p.push(`photos: at most ${rules.maxPhotos}`);
  else {
    const stems = new Set();
    e.photos.forEach((ph, i) => {
      if (!isObject(ph) || typeof ph.filename !== "string" || !ph.filename.trim()) return void p.push(`photo ${i + 1} without a filename`);
      url(ph.url, `photo ${i + 1} url`);
      const stem = (ph.filename.trim().replace(/\.[^.]+$/, "") || "photo").toLowerCase();
      if (stems.has(stem)) p.push(`photo name ${stem} used twice`);
      stems.add(stem);
    });
  }
  str(l.projectName, 120, "projectName", 2);
  for (const [k, list] of [
    ["developer", rules.DEV],
    ["community", rules.COM],
  ]) {
    if (!list.includes(l[k])) p.push(`${k} "${l[k]}" not on our list`);
    else if (l[k] === "Other") str(l[`${k}Other`], 80, `${k}Other`, 2);
    else str(l[`${k}Other`], 80, `${k}Other`);
  }
  if (!UNIT_TYPES.includes(l.unitType)) p.push(`unitType "${l.unitType}"`);
  int(l.sizeSqft, "sizeSqft", { min: 1 });
  // A bulk deal's number of units (src/db/schema.ts lotUnits); no other unit type has one.
  int(l.lotUnits, "lotUnits", { min: 2, max: 10_000, optional: true });
  if (l.lotUnits != null && l.unitType !== "bulk") p.push("lotUnits on a unit that is not a bulk deal");
  str(l.floor, 40, "floor");
  str(l.view, 80, "view");
  int(l.originalPrice, "originalPrice", { min: 1 });
  int(l.amountPaid, "amountPaid");
  int(l.askingPrice, "askingPrice");
  if (Number.isInteger(l.amountPaid) && Number.isInteger(l.originalPrice) && l.amountPaid > l.originalPrice) p.push("amountPaid above originalPrice");
  day(l.handoverDate, "handoverDate");
  day(l.nextInstalmentDate, "nextInstalmentDate");
  int(l.nextInstalmentAmount, "nextInstalmentAmount", { optional: true });
  if (!["urgent", "motivated", "flexible"].includes(l.motivation)) p.push("motivation");
  str(l.description, 3000, "description");
  // PLAN_MAX_ROWS in src/lib/listing-schema.ts.
  if (!Array.isArray(l.paymentPlan) || l.paymentPlan.length > 120) p.push("paymentPlan: at most 120 rows");
  else {
    l.paymentPlan.forEach((r, i) => {
      str(r?.label, 60, `paymentPlan row ${i + 1} label`, 2);
      day(r?.dueDate, `paymentPlan row ${i + 1} dueDate`);
      int(r?.amount, `paymentPlan row ${i + 1} amount`);
    });
  }
  return p;
}

// ---------------------------------------------------------------------------------------------------------------------
// From a parsed page + its transcribed plan to a manifest entry.

/**
 * Why the unit never goes in the manifest: a shop, or not a Dubai (DLD / Trakheesi) unit — a NON_DUBAI name in its
 * area, unless the area is one we know to be in Dubai (with the repo's `rules`, knownDubaiArea). A bulk deal is listed:
 * one listing for the lot, unit type "bulk" (isBulk).
 */
export function exclusion(u, rules) {
  const type = pyStrip(u.fields.Type);
  const area = pyStrip(u.fields.Area);
  if (/retail/i.test(type)) return "retail unit (the marketplace lists homes only)";
  const outside = NON_DUBAI_RE.some((re) => re.test(area)) && !(rules && knownDubaiArea(area, rules));
  if (outside) return `outside Dubai (${area}; not a DLD / Trakheesi unit)`;
  return null;
}

/** Whether a posted area is one we know to be in Dubai: on our list, mapped onto it (COM_MAP, COM_NAMES), or in DUBAI_AREAS. */
export function knownDubaiArea(area, rules) {
  const low = pyStrip(area).toLowerCase();
  return rules.COM.some((c) => c !== "Other" && c.toLowerCase() === low) || Object.hasOwn(COM_MAP, low) || Object.hasOwn(COM_NAMES, low) || DUBAI_AREAS.includes(low);
}

/** A ready / fully paid plan has no remaining section: the whole price goes to the seller on transfer. */
const remainingOf = (p) => (p.totalRemaining == null && p.paymentToSeller === p.unitPrice ? 0 : p.totalRemaining);

/** The arithmetic every transcribed plan must satisfy (and the page's selling price it must match), as reasons. */
export function planProblems(p, unit = null) {
  const probs = [];
  const int = (v) => Number.isInteger(v);
  if (!int(p.unitPrice) || p.unitPrice <= 0) probs.push("unitPrice missing");
  if (!int(p.paymentToSeller) || p.paymentToSeller < 0) probs.push("paymentToSeller missing");
  const remaining = remainingOf(p);
  if (!int(remaining) || remaining < 0) probs.push("totalRemaining missing");
  if (probs.length) return probs;
  if (p.paymentToSeller + remaining !== p.unitPrice) probs.push(`seller ${p.paymentToSeller} + remaining ${remaining} ≠ unit price ${p.unitPrice}`);
  const rows = Array.isArray(p.instalments) ? p.instalments : [];
  rows.forEach((r, i) => {
    if (!isObject(r) || typeof r.label !== "string" || !pyStrip(r.label) || !int(r.amount) || r.amount < 0 || (r.dueDate != null && !isCalendarDay(r.dueDate))) {
      probs.push(`instalment ${i + 1} malformed (label, dueDate YYYY-MM-DD or null, whole amount)`);
    }
  });
  const sum = rows.reduce((a, r) => a + (int(r?.amount) ? r.amount : 0), 0);
  if (sum !== remaining) probs.push(`instalments sum ${sum} ≠ remaining ${remaining}`);
  for (const k of ["dldFee", "trusteeFee", "commission", "totalOnTransfer", "totalCosts"]) if (p[k] != null && !int(p[k])) probs.push(`${k} not a whole number`);
  const others = Array.isArray(p.otherOnTransfer) ? p.otherOnTransfer : [];
  if (p.totalOnTransfer != null && int(p.totalOnTransfer)) {
    const transfer = p.paymentToSeller + (p.dldFee ?? 0) + (p.trusteeFee ?? 0) + (p.commission ?? 0) + others.reduce((a, o) => a + (int(o?.amount) ? o.amount : 0), 0);
    if (Math.abs(transfer - p.totalOnTransfer) > ROUNDING_AED) probs.push(`transfer rows sum ${transfer} ≠ total on transfer ${p.totalOnTransfer}`);
    if (p.totalCosts != null && Math.abs(p.totalOnTransfer + remaining - p.totalCosts) > ROUNDING_AED) {
      probs.push(`total on transfer ${p.totalOnTransfer} + remaining ${remaining} ≠ total costs ${p.totalCosts}`);
    }
  }
  const selling = unit ? money(unit.fields["Selling price"]) : null;
  if (selling && selling !== p.unitPrice) probs.push(`the page's selling price ${selling} ≠ the plan's unit price ${p.unitPrice} (price changed?)`);
  // A handover our team set from DLD's register in place of the posted one, with the reason.
  if (p.handoverDate != null && !isCalendarDay(p.handoverDate)) probs.push("handoverDate not a calendar day (YYYY-MM-DD)");
  if (p.handoverDate != null && (typeof p.handoverNote !== "string" || !pyStrip(p.handoverNote))) probs.push("handoverDate without a handoverNote saying why");
  probs.push(...keyplanProblems(p));
  return probs;
}

/** What a plan says about the unit's keyplan (tableImage, keyplan: see keyplanOf), as reasons. */
function keyplanProblems(p) {
  const probs = [];
  if (p.tableImage != null && !isImageUrl(p.tableImage)) probs.push("tableImage must be the absolute url of the table the figures were read from, posted under KEYPLAN or after the unit's plan under PAYMENT PLAN");
  if (Object.hasOwn(p, "keyplan") && p.keyplan !== null) probs.push("keyplan, when given, must be null (no keyplan in the gallery)");
  return probs;
}

/** "AED 2,980,000" → 2980000; anything else (another currency, "AED 3.6M", a figure under five digits) is unreadable. */
function money(s) {
  const m = MONEY_RE.exec(s ?? "");
  if (!m) return null;
  const n = Number(m[1].replace(/[^\d]/g, ""));
  return n >= 10_000 ? n : null;
}

/**
 * The prices a posted "Original Price + DLD 4%" can stand for. The site writes it two ways: OP × 1.04 rounded to the
 * dirham, or that + AED 40 (DLD's admin fee). Each reading, where one exists, is the only whole price that gives the line
 * (1.04 × an integer is never a half), so there are at most two.
 */
export function postedPrices(line) {
  const out = [];
  if (!line) return out;
  for (const add of [0, 40]) {
    const c = Math.round((line - add) / 1.04);
    for (const x of [c - 1, c, c + 1]) if (Math.round(x * 1.04) + add === line && !out.includes(x)) out.push(x);
  }
  return out;
}

/** How many plan rows are a whole half-percent of `price` to the dirham (1%, 10%, 12.5%…): how developers bill instalments. */
export function planShares(price, rows) {
  return (rows ?? []).filter((r) => {
    if (!(r?.amount > 0) || !(price > 0)) return false;
    const k = Math.round((r.amount * 200) / price);
    return k >= 1 && k <= 200 && Math.abs((price * k) / 200 - r.amount) < 1;
  }).length;
}

/**
 * How many plan rows are a whole half-percent of `price` exactly, nothing rounded off: 360,923 is 10% of 3,609,230, but
 * of 3,609,225 only rounded (360,922.5). Prices a few dirhams apart can share the same rows (planShares), but a row is an
 * exact share of at most one of them.
 */
export function planExact(price, rows) {
  return (rows ?? []).filter((r) => {
    if (!(r?.amount > 0) || !Number.isInteger(price) || price <= 0) return false;
    const k = Math.round((r.amount * 200) / price);
    return k >= 1 && k <= 200 && price * k === r.amount * 200;
  }).length;
}

function canon(value, list, mapping, names) {
  const v = pyStrip(value);
  if (!v) return [null, null];
  const low = v.toLowerCase();
  for (const x of list) if (x.toLowerCase() === low) return [x, null];
  if (mapping[low]) return [mapping[low], null];
  return ["Other", names[low] ?? v];
}

/** Several units sold together: "24 Apartments" as the type, or "BULK DEAL" in the title. */
export const isBulk = (u) => /^\d+\s+apartments?$/i.test(pyStrip(u.fields.Type)) || /BULK DEAL/i.test(u.title);

/** How many units a bulk deal holds, from its title, project or type ("BULK DEAL - 9 APARTMENTS IN …"), else null. */
function bulkCount(u) {
  for (const s of [u.title, u.fields.Project, u.fields.Type]) {
    const m = /(\d+)\s+(?:apartments?|units?|villas?|townhouses?)\b/i.exec(s ?? "");
    if (m) return Number(m[1]);
  }
  return null;
}

/**
 * Cyrillic letters that look like Latin ones, as a broker typing on a Russian keyboard layout posts them ("Damac Bay -
 * Tower C" posted with a Cyrillic Es, U+0421, as its C on 10 Dec 2026; "Partial Canal" and "Pool, City" as views). In a
 * text that also has Latin letters, a word made only of Latin letters and these look-alikes becomes all Latin, so the
 * project keeps one spelling and one page (projectSlug drops non-Latin letters: that "Tower C" would make
 * "damac-bay-tower") and a search for "canal" finds the view; a real Cyrillic word keeps its letters. The letters of
 * src/lib/spam.ts LOOKALIKES, case kept, written as escapes: the twins look the same in an editor.
 */
const LATIN_TWINS = {
  "\u0405": "S", "\u0406": "I", "\u0408": "J", "\u0410": "A", "\u0412": "B", "\u0415": "E", "\u041a": "K", "\u041c": "M",
  "\u041d": "H", "\u041e": "O", "\u0420": "P", "\u0421": "C", "\u0422": "T", "\u0423": "Y", "\u0425": "X", "\u0430": "a",
  "\u0435": "e", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x", "\u0455": "s", "\u0456": "i",
  "\u0458": "j", "\u04bb": "h",
};
const lookAlike = (w) => [...w].every((c) => /[A-Za-z]/.test(c) || Object.hasOwn(LATIN_TWINS, c));
const latinTwins = (s) =>
  /[A-Za-z]/.test(s) ? s.replace(/[A-Za-z\u0400-\u04ff]+/g, (w) => (lookAlike(w) ? w.replace(/[\u0400-\u04ff]/g, (c) => LATIN_TWINS[c]) : w)) : s;

/**
 * The project's name: Cyrillic look-alikes made Latin; a bulk deal's "Bulk Deal - 24 Apartments In <project>" loses its
 * prefix; known misspellings fixed.
 */
function projectNameOf(u) {
  let name = latinTwins(pyStrip(u.fields.Project ?? ""));
  if (isBulk(u)) name = name.replace(/^bulk deal\s*[-–:]?\s*\d+\s+(?:apartments?|units?|villas?|townhouses?)\s+in\s+/i, "");
  return PROJECT_NAMES[name.toLowerCase()] ?? name;
}

function unitType(fields) {
  const t = (fields.Type ?? "").toLowerCase();
  const beds = (fields.Bedrooms ?? "").toUpperCase();
  if (t.includes("penthouse")) return "penthouse";
  if (t.includes("townhouse")) return "townhouse";
  if (t.includes("villa") || t.includes("mansion")) return "villa";
  if (beds.includes("STUDIO")) return "studio";
  const m = /^(\d+)/.exec(beds);
  if (m) return Number(m[1]) >= 5 ? "5br" : `${Number(m[1])}br`;
  return null;
}

/** "Q2 2028" → the quarter's last day, "2028" → Dec 31, "NOV 2027" / "JUNE 2028" → the month's last day, else null (ready / unknown). */
export function handover(s) {
  const v = pyStrip(s).toUpperCase();
  let m = QUARTER_RE.exec(v);
  if (m) return `${m[2]}-${["03-31", "06-30", "09-30", "12-31"][Number(m[1]) - 1]}`;
  m = /^(\d{4})$/.exec(v);
  if (m) return `${m[1]}-12-31`;
  m = /^([A-Z]{3,9})\s+(\d{4})$/.exec(v);
  const month = m ? MONTHS.findIndex((name) => name.startsWith(m[1])) : -1;
  if (month < 0) return null;
  const last = new Date(Date.UTC(Number(m[2]), month + 1, 0)).getUTCDate();
  return `${m[2]}-${String(month + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

function size(fields) {
  for (const k of ["Size", "BUA"]) {
    const m = /([\d,]+)/.exec(fields[k] ?? "");
    if (m) return Number(m[1].replace(/,/g, "")) || null;
  }
  return null;
}

/**
 * A bulk deal of houses posted with one house's figures ("Plot" and "BUA", no "Size", and a "Bedrooms" for each, as
 * "Bulk Deal - 6 Townhouses" is): its built-up area is each unit's, so the lot's is that times the count. An apartment
 * lot's "Size" is the lot's total already (24 apartments, 29,371 sq ft).
 */
function sizeIsEach(u) {
  const f = u.fields;
  return isBulk(u) && !pyStrip(f.Size) && !!pyStrip(f.BUA) && bulkCount(u) >= 2;
}

function description(u) {
  const f = u.fields;
  const feats = FEATURE_KEYS.filter((k) => ["✔", "✓"].includes(pyStrip(f[k])));
  // A room posted with the bedrooms comes first, unless a feature names it already. A bulk deal's are in its first sentence.
  const posted = isBulk(u) ? "" : latinTwins(f.Bedrooms ?? "").toUpperCase();
  const rooms = Object.keys(EXTRA_ROOMS).filter((w) => posted.includes(w) && !feats.some((x) => x.toUpperCase().includes(w)));
  feats.unshift(...rooms.map((w) => EXTRA_ROOMS[w]));
  const parts = [];
  const each = sizeIsEach(u);
  if (isBulk(u)) {
    // The lot as a whole: how many units, the mix as posted ("1-BR (4), 2-BR (4), 3-BR (1)"), the total size.
    const n = bulkCount(u);
    if (each) {
      // One house's figures, posted for each of them: the kind, each one's area and plot, and the lot's total.
      const type = pyStrip(f.Type);
      const kind = /villa/i.test(type) ? "villas" : /townhouse/i.test(type) ? "townhouses" : "units";
      const beds = pyStrip(f.Bedrooms);
      const plot = pyStrip(f.Plot);
      parts.push(
        `Bulk deal: ${n} ${beds ? `${beds} ` : ""}${kind} sold together, each ${pyStrip(f.BUA)} built-up${plot ? ` on a ${plot} plot` : ""}, ${(size(f) * n).toLocaleString("en-US")} sq.ft in total. The price, size and payment plan are for the whole lot.`,
      );
    } else {
      const mix = (u.extras ?? []).map(pyStrip).find((x) => /\(\d+\)/.test(x));
      const total = pyStrip(f.Size ?? f.BUA);
      parts.push(
        `Bulk deal: ${n ? `${n} units` : "several units"} sold together${mix ? ` (${mix})` : ""}${total ? `, ${total} in total` : ""}. The price, size and payment plan are for the whole lot.`,
      );
    }
  }
  if (feats.length) parts.push(`Features: ${feats.join(", ")}.`);
  // A lot's plot and area are in its first sentence, for each house.
  if (f.Plot && !each) parts.push(`Plot: ${f.Plot}.${f.BUA ? ` Built-up area: ${f.BUA}.` : ""}`);
  if (f["Rented for"]) parts.push(`Currently rented for ${f["Rented for"]} a year.`);
  return cut(parts.join(" "), 3000);
}

/** "April 18, 2026" → "2026-04-18", else null. */
function postedDay(s) {
  const m = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(pyStrip(s));
  const month = m ? MONTHS.indexOf(m[1].toUpperCase()) : -1;
  if (month < 0) return null;
  const day = `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return isCalendarDay(day) ? day : null;
}

/**
 * The manifest entry for a unit whose plan passed planProblems, or {skip} with the reason it can't be listed. Figures:
 * the original (SPA) price from the plan's DLD line (4% of OP + 40) or the posted "Original Price + DLD 4%" ÷ 1.04,
 * paid = original − remaining plan, asking = what the seller gets, next instalment = the first dated one from today.
 */
export function buildEntry(u, plan, today, rules) {
  const f = u.fields;
  const ref = u.ref;
  const p = { ...plan, totalRemaining: remainingOf(plan) };
  const ut = isBulk(u) ? "bulk" : unitType(f);
  if (!ut) return { skip: `unit type not recognised (${f.Type ?? "—"}, ${f.Bedrooms ?? "—"})` };
  // A lot of houses posted with one house's area: the lot's size is that times the count (sizeIsEach).
  const sz = sizeIsEach(u) ? size(f) * bulkCount(u) : size(f);
  if (!sz) return { skip: "no size" };
  // The page's wording drifting (a changed label, "AED 3.6M", square metres, "Q2-2028") must not change a listed unit's
  // figures: a line that is there but can't be read as it was yesterday keeps the previous entry, or leaves a new unit out.
  const sizeText = pyStrip(f.Size ?? f.BUA);
  if (/sq\.?\s*m\b|m²|sqm/i.test(sizeText)) return { skip: `size not in sq ft (${sizeText})` };
  const origLine = pyStrip(f["Original Price + DLD 4%"]);
  const origDld = money(origLine);
  if (origLine && !origDld) return { skip: `the posted original price can't be read (${origLine})` };
  const sellingLine = pyStrip(f["Selling price"]);
  if (sellingLine && !money(sellingLine)) return { skip: `the posted selling price can't be read (${sellingLine})` };
  const handoverText = pyStrip(f.Handover);
  const handedOver = /^READY/i.test(handoverText);
  // A ready unit ("READY", "READY AND VACANT", "READY, RENTED (…)") was handed over before it was posted: its handover
  // date is the day it was posted — in the past, and the same from one day to the next — so the site shows it as ready
  // (not "Handover TBC") and the "Handover by" filter finds it.
  const postedHandover = handover(handoverText) ?? (handedOver ? postedDay(u.posted) : null);
  if (!postedHandover && /\d{4}/.test(handoverText) && !handedOver) return { skip: `the posted handover can't be read (${handoverText})` };
  // The plan file's handoverDate replaces a posted handover that DLD's register shows to be too early (the project's
  // registered completion date is later); its handoverNote says why, for the admin notes. It only ever moves the date
  // later: once the page posts a later one (or a ready unit's), the page's stands.
  const handoverDate = p.handoverDate && postedHandover && !handedOver && p.handoverDate > postedHandover ? p.handoverDate : postedHandover;
  const ready = p.totalRemaining === 0;
  let op = null;
  if (ready) {
    // Fully paid: the DLD line is 4% of the sale price, so the original price comes only from the posted
    // "Original Price + DLD 4%" (else it's taken as the selling price).
    op = origDld ? pyRound(origDld / 1.04) : p.unitPrice;
  } else if (p.dldFee) op = pyRound((p.dldFee - 40) / 0.04);
  // Some plans charge the DLD line on the selling price ("4% + 40 AED"): it then gives the unit price back, not the
  // original one. Where the page posts an "Original Price + DLD 4%" that disagrees with it, that is the original price.
  const posted = origDld ? pyRound(origDld / 1.04) : null;
  if (!ready && posted != null && (op == null || (op === p.unitPrice && Math.abs(op * 1.04 - origDld) > 0.01 * origDld))) op = posted;
  // Both lines are rounded to the dirham, and ÷ 0.04 makes the DLD line's rounding up to AED 50 on the price: between its
  // price and the posted line's readings within that (postedPrices), the instalments decide, as developers bill them in
  // whole half-percents of the SPA price (3,508,888: 10% = 350,889; 4,552,000: 5% = 227,600). The price most rows are a
  // share of wins. On a tie, a reading of the posted line wins when the DLD line gives it too (4% of it + 40, to the
  // dirham), it is more than a dirham from the DLD line's price, and more rows are exact shares of it (planExact).
  // Greenway, 18 Dec 2026: posted 3,753,599 (3,609,230), DLD line 144,409 (3,609,225), two rows of 360,923, exactly 10% of
  // 3,609,230. Otherwise the DLD line's price stands, even a few dirhams from the posted line's: that line can be off
  // (Binghatti Skyblade's 4,980,000 is posted as 5,179,199, a dirham short), and a row billed to the dirham can be an exact
  // share of a price a dirham away (25% of 4,108,025, 1,027,006.25, billed as 1,027,006, is exactly 25% of 4,108,024),
  // so a reading a dirham from the DLD line's price never wins a tie.
  if (!ready && op != null) {
    const near = [op, ...postedPrices(origDld).filter((c) => Math.abs(c - op) <= 25 * ROUNDING_AED)];
    const tieReading = (c) => Math.abs(c - near[0]) > 1 && p.dldFee != null && Math.abs(c * 0.04 + 40 - p.dldFee) <= 0.5;
    let best = planShares(op, p.instalments);
    let exact = planExact(op, p.instalments);
    for (const c of near.slice(1)) {
      const n = planShares(c, p.instalments);
      const e = planExact(c, p.instalments);
      if (n > best || (n === best && e > exact && tieReading(c))) [op, best, exact] = [c, n, e];
    }
    // Some sheets work from an "original price" with the purchase's DLD 4% already in it (SPA × 1.04: Volta's 3,466,325
    // for an SPA price of 3,333,000), and the page's "Original Price + DLD 4%" adds the 4% again. The instalments, whole
    // half-percents of the real SPA price, show it: a reading ÷ 1.04 that two rows or more are shares of, more than of
    // any price above, is the SPA price.
    for (const c of near.map((x) => Math.round(x / 1.04))) {
      const n = planShares(c, p.instalments);
      if (n >= 2 && n > best) [op, best] = [c, n];
    }
  }
  if (!op) return { skip: "original price unknown" };
  if (op < p.totalRemaining) return { skip: `original price ${op} below the remaining plan ${p.totalRemaining}` };
  const paid = op - p.totalRemaining;
  const paymentPlan = (p.instalments ?? []).filter((i) => i.amount).map((i) => ({ label: cut(i.label, 60), dueDate: i.dueDate ?? null, amount: Math.trunc(i.amount) }));
  const dated = paymentPlan.filter((i) => i.dueDate);
  // The next instalment is the earliest one not yet due, whatever order the sheet prints its rows in (Damac Bay Tower C,
  // 10 Dec 2026, lists 15-MAY-2027 above 14-FEB-2027); with every date past, the latest. Ties keep the printed order.
  const byDate = [...dated].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = byDate.find((i) => i.dueDate >= today) ?? byDate[byDate.length - 1] ?? null;
  let [dev, devOther] = canon(f.Developer, rules.DEV, DEV_MAP, DEV_NAMES);
  // The ready villas name no developer: our team fills it in before approval; until then the site shows "Developer not
  // stated" in the visitor's language (src/lib/place-names.ts developerNotStated knows this placeholder).
  if (dev == null) [dev, devOther] = ["Other", "Not stated"];
  const [com, comOther] = canon(f.Area, rules.COM, COM_MAP, COM_NAMES);
  if (com == null) return { skip: "no area" };
  // "NONE" (a townhouse, or a floor not given) means no floor, like the view's "None": the deal page would print "Floor NONE".
  let floorText = pyStrip(f.Floor).replace(/^[() ]+|[() ]+$/g, "");
  // "(2-6)" loses its brackets, but "FULL FLOOR (30-40)" keeps its closing one.
  if ((floorText.match(/\(/g) ?? []).length > (floorText.match(/\)/g) ?? []).length) floorText += ")";
  const floor = /^(none|n\/?a|-+|—)$/i.test(floorText) ? null : cut(floorText, 40) || null;
  const viewText = latinTwins(pyStrip(f.View));
  const view = ["", "none", "-"].includes(viewText.toLowerCase()) ? null : cut(viewText, 80);
  const listing = {
    projectName: cut(projectNameOf(u), 120),
    developer: dev,
    developerOther: devOther,
    community: com,
    communityOther: comOther,
    unitType: ut,
    sizeSqft: sz,
    // A bulk deal's number of units, when its title or type gives it: the cost estimates count a transfer per unit.
    ...(ut === "bulk" && bulkCount(u) >= 2 ? { lotUnits: bulkCount(u) } : {}),
    floor,
    view,
    originalPrice: op,
    amountPaid: paid,
    askingPrice: p.paymentToSeller,
    handoverDate,
    nextInstalmentDate: next ? next.dueDate : null,
    nextInstalmentAmount: next ? next.amount : null,
    paymentPlan,
    motivation: "motivated",
    description: description(u),
  };
  const notes = [`Posted on DistressStock ${u.posted}: ${u.title}. Figures are as posted — check the current statement of account with the listing broker before approval.`];
  if (p.notes && !/^(All checks pass|The image adds up|Ready unit|Ready\/full-payment)/.test(p.notes)) notes.push(`Payment plan reading: ${p.notes}`);
  if (origDld) notes.push(`Source: original price + DLD 4% = AED ${thousands(origDld)}; selling price AED ${thousands(p.unitPrice)}.`);
  const past = dated.filter((i) => i.dueDate < today);
  if (past.length) notes.push(`${past.length} instalment(s) in the posted plan fall before today (${past.map((i) => i.label).join(", ")}): confirm whether they were paid.`);
  if ((f.Handover ?? "").toUpperCase().startsWith("READY")) notes.push("Ready property (handover done).");
  if (handoverDate !== postedHandover) {
    notes.push(`Handover: the page says ${handoverText || "nothing"}; the listing shows ${p.handoverDate}${p.handoverNote ? ` (${p.handoverNote})` : ""}.`);
  }
  if (ut === "bulk" && !listing.lotUnits) notes.push("Bulk deal: the number of units can't be read from the page; the cost estimates count one transfer until it is known.");
  const keyplan = keyplanOf(u, plan);
  // The gallery's first images, but for a payment table a broker posted there too (the page's PAYMENT PLAN images, its
  // KEYPLAN images — the keyplan or a table, never a photo —, the table the plan was read from) and the keyplan, which
  // comes last.
  const notPhotos = new Set([...planImages(u), ...sectionImages(u, "KEYPLAN"), plan.tableImage, keyplan].filter((url) => url != null));
  const over = sectionImages(u, "OVERVIE").filter((url) => !notPhotos.has(url));
  const photos = [
    ...over.slice(0, 4).map((url, i) => ({ filename: `${ref}-o${i}.webp`, url })),
    ...(keyplan ? [{ filename: `${ref}-k0.webp`, url: keyplan }] : []),
  ];
  return { entry: { ref, url: u.url, posted: postedDay(u.posted), listing, photos, notes: cut(notes.join(" "), 2000) } };
}

/** The images under the headings containing `word` ("OVERVIE", "KEYPLAN"), as absolute urls, in page order. */
const sectionImages = (u, word) => u.sections.filter((s) => s.heading.toUpperCase().includes(word)).flatMap((s) => s.images).map(absoluteUrl);
const hash8 = (s) => createHash("sha1").update(s).digest("hex").slice(0, 8);

/** A listed unit's keyplan photo: the one named <ref>-k0.webp in its photo list (null without one). */
export const keyplanPhoto = (ref, photos) => (Array.isArray(photos) && photos.find((p) => p?.filename === `${ref}-k0.webp`)) || null;

/**
 * The keyplan a unit's gallery ends with. A listed unit (one with a previous photo list) keeps the one it was first listed
 * with, <ref>-k0.webp in that list — none if it has none — whatever the page posts under KEYPLAN since: the production
 * import keys photos by name and never deletes one, so that name keeps its picture, and a payment table a broker posts
 * there later never becomes a photo (Sobha Seahaven Tower A had its table and its plan swapped, 12 Dec 2026). A unit
 * listed for the first time gets the page's KEYPLAN image, or the plan's own image when the plan was read from a table
 * posted in its place under KEYPLAN (tableImage): the unit's plan, posted under PAYMENT PLAN. Never the image the
 * plan's figures were read from (a table posted under both headings); none where the plan says "keyplan": null (a table
 * under each heading), nor for a bulk deal (its keyplan would be the plan of one of its units: another size, other
 * floors), nor where the table was posted after the plan under PAYMENT PLAN: nothing tells that plan from the first page
 * of a table split over two images, its second page named as tableImage by mistake.
 */
export function keyplanOf(u, plan, previous = null) {
  if (previous != null) return keyplanPhoto(u.ref, previous)?.url ?? null;
  if (isBulk(u) || plan?.keyplan === null) return null;
  if (plan?.tableImage != null && planImages(u).indexOf(plan.tableImage) > 0) return null;
  const keyplan = plan?.tableImage != null ? plan.image : (sectionImages(u, "KEYPLAN")[0] ?? null);
  return keyplan != null && keyplan === (plan?.tableImage ?? plan?.image) ? null : keyplan;
}

/**
 * The photos of a unit the team curated: the urls in their order (hero first), then its keyplan (keyplanOf), at most
 * maxPhotos in all. A file name stays with its image, so the production import (which keys photos by name) never
 * fetches a picture twice: a url the previous entry had keeps its name, whatever it was; a url new to the unit is
 * <ref>-<8 hex of sha1(url)>.webp; the keyplan is <ref>-k0.webp. A curated url the unit's gallery had that is not on
 * today's page is still used (the site reshuffles galleries) and returned in notOnPage, for the summary. Left out and
 * returned in refused, with the reason, for the build to stop on (the import would keep it for good): the table the plan
 * was read from (its tableImage, else its image), whatever its name; and, while new to the gallery (production has it
 * otherwise: refusing it would only move it down the gallery), a url that may be a table as far as the page and the plan
 * tell — any PAYMENT PLAN image of the page, the image and tableImage of a plan that read nothing there, the page's
 * KEYPLAN images but the unit's keyplan (the sheet's K is the first) — or that today's page doesn't show (picked from
 * another day's sheet: a K tile then, maybe).
 */
export function curatedPhotos(u, urls, previous, maxPhotos, plan = null) {
  const ref = u.ref;
  const named = new Map((Array.isArray(previous) ? previous : []).map((p) => [p.url, p.filename]));
  const keyplan = keyplanOf(u, plan, previous);
  const tables = new Map(); // refused whatever their name
  const maybe = new Map(); // refused while new to the gallery
  const mark = (m, url, why) => void (url != null && url !== keyplan && !tables.has(url) && !m.has(url) && m.set(url, why));
  const read = plan != null && plan.legible !== false; // the figures were read from its tableImage, else its image
  mark(read ? tables : maybe, plan?.tableImage, "the table the plan names (its tableImage)");
  mark(read && plan.tableImage == null ? tables : maybe, plan?.image, "the PAYMENT PLAN image the plan names (its image)");
  for (const url of planImages(u)) mark(maybe, url, "a PAYMENT PLAN image of the page");
  sectionImages(u, "KEYPLAN").forEach((url, i) =>
    mark(maybe, url, i === 0 ? "the page's KEYPLAN image, which isn't the unit's keyplan (K on the sheet)" : "a later KEYPLAN image of the page (maybe a table)"),
  );
  const onPage = new Set(u.sections.flatMap((s) => s.images).map(absoluteUrl));
  const photos = [];
  const notOnPage = [];
  const refused = [];
  for (const url of urls) {
    if (url === keyplan) continue; // goes last, wherever the list put it
    const name = named.get(url);
    const why = tables.get(url) ?? (name == null ? maybe.get(url) : undefined);
    if (why) refused.push({ url, why });
    else if (!onPage.has(url) && name == null) refused.push({ url, why: "not on today's page, and never in the unit's gallery" });
    else {
      photos.push({ filename: name ?? `${ref}-${hash8(url)}.webp`, url });
      if (!onPage.has(url)) notOnPage.push(url);
    }
  }
  if (keyplan) photos.push({ filename: named.get(keyplan) ?? `${ref}-k0.webp`, url: keyplan });
  return { photos: photos.slice(0, maxPhotos), notOnPage, refused };
}

/** The entry with its keys in the manifest's order (unknown ones last), `removed` only when set. */
function normalizeEntry(e) {
  const pick = (obj, keys) => {
    const out = {};
    for (const k of keys) if (k in obj) out[k] = obj[k];
    for (const k of Object.keys(obj).sort()) if (!keys.includes(k)) out[k] = obj[k];
    return out;
  };
  const out = pick(e, UNIT_KEYS);
  if (isObject(out.listing)) out.listing = pick(out.listing, LISTING_KEYS);
  if (out.removed == null) delete out.removed;
  return out;
}

/** The fields that differ between two entries of the same unit (photos aside: the previous list is kept on purpose). */
function entryChanges(before, after) {
  const changes = {};
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const k of ["posted", "notes"]) if (!same(before[k], after[k])) changes[k] = [before[k] ?? null, after[k] ?? null];
  for (const k of LISTING_KEYS) if (!same(before.listing?.[k], after.listing?.[k])) changes[k] = [before.listing?.[k] ?? null, after.listing?.[k] ?? null];
  return changes;
}

/**
 * What today's page means for the manifest, given the plan transcribed for it and the previous entry:
 *   excluded — never listed (retail, outside Dubai);
 *   flag     — the agent has to (re)read the plan image: none transcribed yet (new / not transcribed), the image on
 *              the page is another one (image changed), or the figures don't add up or what the plan says about the
 *              KEYPLAN image can't be right (inconsistent);
 *   skip     — can't be listed as posted (no plan image, plan marked illegible, no size, …);
 *   ok       — a fresh entry.
 */
export function assess(u, was, plans, rules, today) {
  const excluded = exclusion(u, rules);
  if (excluded) return { kind: "excluded", reason: excluded };
  // Any other area must be one we know to be in Dubai; an unknown one waits (no plan to read yet) until someone checks.
  const area = pyStrip(u.fields.Area);
  if (area && !knownDubaiArea(area, rules)) {
    return { kind: "skip", reason: `area not known to be in Dubai (${area}): add it to DUBAI_AREAS in the sync script if it is in Dubai, to NON_DUBAI if not` };
  }
  const images = planImages(u);
  const image = images[0] ?? null;
  if (!image) return { kind: "skip", reason: "no payment-plan image on the page", image };
  const plan = plans[u.ref];
  if (!plan) return { kind: "flag", reason: was ? "not transcribed" : "new", image, images };
  const look = `K on \`sheet --raw $RAW --ref ${u.ref}\`, the PAYMENT PLAN images in $RAW/plans/${u.ref}*.png`;
  if (plan.image !== image) {
    // A plan read from a table posted in place of the unit's plan (tableImage): where is the table now?
    const k = plan.tableImage != null ? ` (the unit's plan; the figures were read from ${plan.tableImage}, its tableImage: look at ${look})` : "";
    return { kind: "flag", reason: "image changed", image, images, detail: `the plans file was read from ${plan.image}${k}` };
  }
  // What the plan says about the page's KEYPLAN image decides a new unit's last photo (keyplanOf), so it is checked
  // first, legible or not.
  const keyplanProbs = keyplanProblems(plan);
  if (keyplanProbs.length) return { kind: "flag", reason: "inconsistent", image, images, detail: keyplanProbs.join("; ") };
  const keyplan = sectionImages(u, "KEYPLAN")[0] ?? null;
  // tableImage names the table the figures were read from where the page posted it in place of the unit's plan: under
  // KEYPLAN, or after the unit's plan under PAYMENT PLAN. Never the PAYMENT PLAN image itself, but for one url posted
  // under both headings.
  if (plan.tableImage != null && plan.tableImage === image && keyplan !== image) {
    const detail = `"tableImage" is the PAYMENT PLAN image itself (${image}): it names a table posted in place of the unit's plan, under KEYPLAN or after it under PAYMENT PLAN (${look}); a table here → drop "tableImage"`;
    return { kind: "flag", reason: "inconsistent", image, images, detail };
  }
  // A plan with tableImage stands while the page still shows that image where a table can be. Another image there is
  // read afresh; none at all leaves nothing to read, so the unit is skipped — its previous entry kept, like a page
  // without a payment-plan image — until the broker posts a table again.
  const elsewhere = [keyplan, ...images.slice(1)].filter((url) => url != null);
  if (plan.tableImage != null && !elsewhere.includes(plan.tableImage)) {
    if (!elsewhere.length) return { kind: "skip", reason: `the table the plans file names (its tableImage, ${plan.tableImage}) is gone from the page`, image };
    const now = [...(keyplan != null ? [`${keyplan} under KEYPLAN`] : []), ...images.slice(1).map((url) => `${url} after the plan under PAYMENT PLAN`)];
    const detail =
      `the plans file was read from ${plan.tableImage} (its tableImage), which the page shows no more: it shows ${now.join(", ")} (${look}); ` +
      'the table under KEYPLAN, or after the unit\'s plan under PAYMENT PLAN → read it and set "tableImage" to its url; the table first under PAYMENT PLAN → read it there and drop "tableImage"';
    return { kind: "flag", reason: "image changed", image, images, detail };
  }
  // A listed unit's PAYMENT PLAN image that is its keyplan (<ref>-k0.webp) is the unit's plan, not a table: the plan has
  // to name the table posted in its place (tableImage), or the build can't see the page change it.
  const listedKeyplan = keyplanPhoto(u.ref, was?.photos)?.url ?? null;
  if (plan.tableImage == null && image === listedKeyplan && keyplan != null && keyplan !== image) {
    const detail =
      `the PAYMENT PLAN image ${image} is the unit's plan (its keyplan, ${u.ref}-k0.webp), so the table is posted elsewhere (${look}): ` +
      `read it and add "tableImage" with its url — the KEYPLAN image's, ${keyplan}, or a later PAYMENT PLAN image's (no table anywhere: the KEYPLAN image's, with "legible": false)`;
    return { kind: "flag", reason: "inconsistent", image, images, detail };
  }
  if (plan.legible === false) return { kind: "skip", reason: `plan not legible${plan.notes ? ` — ${plan.notes}` : ""}`, image };
  const problems = planProblems(plan, u);
  if (problems.length) return { kind: "flag", reason: "inconsistent", image, images, detail: problems.join("; ") };
  const built = buildEntry(u, plan, today, rules);
  if (built.skip) return { kind: "skip", reason: built.skip, image };
  const refused = validateEntry(built.entry, rules);
  if (refused.length) return { kind: "skip", reason: `the import would refuse it: ${refused.join("; ")}`, image };
  return { kind: "ok", entry: built.entry, image };
}

// ---------------------------------------------------------------------------------------------------------------------
// The files.

async function readManifest() {
  let text;
  try {
    text = await readFile(MANIFEST_PATH, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return { format: IMPORT_FORMAT, source: SOURCE, generatedAt: null, units: [] };
    throw new Error(`${rel(MANIFEST_PATH)}: ${err.message}`);
  }
  return parseManifest(text, rel(MANIFEST_PATH));
}

function parseManifest(text, label) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new Error(`${label}: ${err.message}`);
  }
  if (doc?.format !== IMPORT_FORMAT || doc.source?.key !== SOURCE.key || !Array.isArray(doc.units)) {
    throw new Error(`${label}: not an ${IMPORT_FORMAT} file for ${SOURCE.key}`);
  }
  for (const e of doc.units) if (!isObject(e) || typeof e.ref !== "string") throw new Error(`${label}: a unit without a ref`);
  return doc;
}

const BASE_FILE = "base.json";
/** The branch production deploys: its manifest is the one the import has seen (runbook step 1 fetches it). */
const SHIPPED_REF = "origin/main";

/** The manifest at SHIPPED_REF, from git; null when that can't be read (copies, no git, no such ref or file). */
function shippedManifest() {
  if (STOCK_DIR !== HERE) return null; // copies (PARTNER_STOCK_DIR): git knows nothing of them
  const spec = `${SHIPPED_REF}:${path.relative(ROOT, MANIFEST_PATH).split(path.sep).join("/")}`;
  try {
    return execFileSync("git", ["-C", ROOT, "show", spec], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 });
  } catch {
    return null;
  }
}

let warnedNoGit = false;
const warnNoGit = (instead) => {
  if (warnedNoGit) return;
  warnedNoGit = true;
  console.warn(`sync-distressstock: can't read ${SHIPPED_REF}'s ${rel(MANIFEST_PATH)} from git (no git, no origin, or not fetched: \`git fetch origin\`) — ${instead}`);
};

/**
 * The manifest a build (and fetch's delta) starts from: the one production imported, origin/main's, read from git each
 * time. Neither an earlier build's output in the working copy nor a sync commit that hasn't shipped counts, so a build
 * run again after the plans or the photos were edited starts from the same place (a new unit's keyplan above all:
 * keyplanOf keeps a listed unit's), and one after a merge, once `git fetch origin` has brought it, starts from what was
 * merged. Without it (PARTNER_STOCK_DIR, no git): <raw>/base.json, the manifest file as the day's first fetch found it
 * (snapshotBase), else the manifest file itself.
 */
export async function readBase(dir) {
  const shipped = shippedManifest();
  if (shipped != null) return parseManifest(shipped, `${SHIPPED_REF}'s ${rel(MANIFEST_PATH)}`);
  const file = path.join(dir, BASE_FILE);
  let text = null;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") throw new Error(`${file}: ${err.message}`);
  }
  if (STOCK_DIR === HERE) warnNoGit(`starting from ${text != null ? file : `${rel(MANIFEST_PATH)} as it is, which may hold an earlier build's output`}`);
  return text != null ? parseManifest(text, file) : readManifest();
}

/**
 * Run by fetch. With git there is nothing to keep (readBase reads origin/main's manifest itself), but a working copy that
 * differs from it — an earlier run's output, a sync commit not merged yet — is worth a word: the builds ignore it.
 * Without git: writes <raw>/base.json from the manifest file at the day's first fetch, and again when the one there
 * doesn't parse; a later fetch may find an earlier build's output in the file, so a second sync that day needs a new <raw>.
 */
export async function snapshotBase(dir) {
  let working = null;
  try {
    working = await readFile(MANIFEST_PATH, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  const shipped = shippedManifest();
  if (shipped != null) {
    parseManifest(shipped, `${SHIPPED_REF}'s ${rel(MANIFEST_PATH)}`);
    if (working != null && working !== shipped) console.warn(`sync-distressstock: ${rel(MANIFEST_PATH)} differs from ${SHIPPED_REF}'s — the builds start from ${SHIPPED_REF}'s, what production imported`);
    return;
  }
  const file = path.join(dir, BASE_FILE);
  try {
    parseManifest(await readFile(file, "utf8"), file);
    if (STOCK_DIR === HERE) warnNoGit(`keeping ${file}, taken at an earlier fetch (a second sync that day needs a new --raw)`);
    return;
  } catch (err) {
    if (err.code !== "ENOENT") console.warn(`sync-distressstock: ${err.message} — keeping ${rel(MANIFEST_PATH)} there again`);
  }
  if (working == null) return; // no manifest at all yet: every unit is new
  parseManifest(working, rel(MANIFEST_PATH));
  if (STOCK_DIR === HERE) warnNoGit(`keeping ${rel(MANIFEST_PATH)} as it is now in ${file}`);
  await writeFile(file, working);
}

async function readPlans() {
  let doc;
  try {
    doc = await readJson(PLANS_PATH);
  } catch (err) {
    if (err.code !== "ENOENT") throw new Error(`${rel(PLANS_PATH)}: ${err.message}`);
    console.warn(`sync-distressstock: ${rel(PLANS_PATH)} is missing — every plan counts as not transcribed`);
    return {};
  }
  if (doc?.format !== PLANS_FORMAT || doc.source !== SOURCE.key || !isObject(doc.plans)) {
    throw new Error(`${rel(PLANS_PATH)}: not an ${PLANS_FORMAT} file for ${SOURCE.key}`);
  }
  for (const [ref, p] of Object.entries(doc.plans)) if (!isObject(p) || typeof p.image !== "string") throw new Error(`${rel(PLANS_PATH)}: plan ${ref} needs its image url`);
  return doc.plans;
}

const isImageUrl = (v) => typeof v === "string" && v.length <= 500 && /^https?:\/\/\S+$/.test(v);

/** The curated photo order by ref: 1–CURATED_MAX distinct absolute urls, hero first (see the header); {} when the file is missing. */
async function readPhotos() {
  let doc;
  try {
    doc = await readJson(PHOTOS_PATH);
  } catch (err) {
    if (err.code !== "ENOENT") throw new Error(`${rel(PHOTOS_PATH)}: ${err.message}`);
    console.warn(`sync-distressstock: ${rel(PHOTOS_PATH)} is missing — every unit keeps the page's photo order`);
    return {};
  }
  if (doc?.format !== PHOTOS_FORMAT || doc.source !== SOURCE.key || !isObject(doc.photos)) {
    throw new Error(`${rel(PHOTOS_PATH)}: not an ${PHOTOS_FORMAT} file for ${SOURCE.key}`);
  }
  for (const [ref, urls] of Object.entries(doc.photos)) {
    if (!Array.isArray(urls) || !urls.length || urls.length > CURATED_MAX || !urls.every(isImageUrl) || new Set(urls).size !== urls.length) {
      throw new Error(`${rel(PHOTOS_PATH)}: ${ref} needs 1–${CURATED_MAX} distinct absolute image urls, hero first (the keyplan is added by the build)`);
    }
  }
  return doc.photos;
}

async function readUnits(dir) {
  const file = path.join(dir, "units.json");
  let units;
  try {
    units = await readJson(file);
  } catch (err) {
    throw new Error(`${file}: ${err.message} (run fetch first)`);
  }
  if (!Array.isArray(units) || !units.length) throw new Error(`${file}: no units (run fetch first)`);
  for (const u of units) if (!isObject(u) || typeof u.ref !== "string" || !isObject(u.fields) || !Array.isArray(u.sections)) throw new Error(`${file}: not the parser's output`);
  return units.slice().sort(byRef);
}

/** A short name for a unit in the summaries. */
const label = (u) => (u?.title ? u.title : u?.listing ? `${u.listing.projectName} (${u.listing.unitType})` : "");

// ---------------------------------------------------------------------------------------------------------------------
// fetch

class CookieJar {
  constructor(file) {
    this.file = file;
    this.cookies = new Map();
  }

  async load() {
    let text;
    try {
      text = await readFile(this.file, "utf8");
    } catch {
      return;
    }
    for (const raw of text.split("\n")) {
      const httpOnly = raw.startsWith("#HttpOnly_");
      const line = httpOnly ? raw.slice("#HttpOnly_".length) : raw;
      if (!line.trim() || line.startsWith("#")) continue;
      const p = line.split("\t");
      if (p.length >= 7) this.cookies.set(p[5], { value: p[6], expires: Number(p[4]) || 0, httpOnly, secure: p[3] === "TRUE", path: p[2] || "/" });
    }
  }

  async save() {
    const lines = ["# Netscape HTTP Cookie File", "# The DistressStock session of scripts/partner-stock/sync-distressstock.mjs — never commit it.", ""];
    for (const [name, c] of this.cookies) lines.push(`${c.httpOnly ? "#HttpOnly_" : ""}${HOST}\tFALSE\t${c.path}\t${c.secure ? "TRUE" : "FALSE"}\t${c.expires}\t${name}\t${c.value}`);
    await writeFile(this.file, `${lines.join("\n")}\n`);
  }

  take(setCookies) {
    for (const sc of setCookies) {
      const [pair, ...attrs] = sc.split(";");
      const eq = pair.indexOf("=");
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const a = Object.fromEntries(
        attrs.map((x) => {
          const [k, ...v] = x.trim().split("=");
          return [k.toLowerCase(), v.join("=")];
        }),
      );
      let expires = 0;
      if (a["max-age"]) expires = Math.floor(Date.now() / 1000) + Number(a["max-age"]);
      else if (a.expires) expires = Math.floor(Date.parse(a.expires) / 1000) || 0;
      if (expires && expires < Date.now() / 1000) this.cookies.delete(name);
      else this.cookies.set(name, { value: pair.slice(eq + 1).trim(), expires, httpOnly: "httponly" in a, secure: "secure" in a, path: a.path || "/" });
    }
  }

  header() {
    const now = Date.now() / 1000;
    return [...this.cookies]
      .filter(([, c]) => !c.expires || c.expires > now)
      .map(([n, c]) => `${n}=${c.value}`)
      .join("; ");
  }
}

/** The site, politely: one request at a time, at least REQUEST_GAP_MS apart, cookies kept, one retry per page. */
class Site {
  constructor(jar, gap = REQUEST_GAP_MS) {
    this.jar = jar;
    this.gap = gap;
    this.last = 0;
    this.requests = 0;
  }

  async request(url, init = {}) {
    const wait = this.last + this.gap - Date.now();
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
    this.requests++;
    const headers = { "user-agent": USER_AGENT, ...init.headers };
    const cookie = this.jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    this.jar.take(res.headers.getSetCookie?.() ?? []);
    return res;
  }

  /** GET, following redirects on this site, with one retry on a network error or a bad status. */
  async get(pathname) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await sleep(1000);
      try {
        let url = SITE + pathname;
        for (let hops = 0; hops < 4; hops++) {
          const res = await this.request(url);
          if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get("location")) {
            await res.body?.cancel();
            const next = new URL(res.headers.get("location"), url);
            if (next.hostname !== HOST) throw new Error(`redirected off the site to ${next.hostname}`);
            url = next.href;
            continue;
          }
          if (res.status !== 200) {
            await res.body?.cancel();
            throw new Error(`HTTP ${res.status}`);
          }
          return res;
        }
        throw new Error("too many redirects");
      } catch (err) {
        lastError = err;
      }
    }
    throw new Error(`${pathname}: ${lastError?.message ?? lastError} (after one retry)`);
  }

  async text(pathname) {
    return (await this.get(pathname)).text();
  }

  async login(password) {
    const res = await this.request(`${SITE}/`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: SITE, referer: `${SITE}/` },
      body: new URLSearchParams({ next: "/", password }).toString(),
    });
    await res.body?.cancel();
    return res.status;
  }
}

async function loadSharp() {
  try {
    return (await import("sharp")).default;
  } catch {
    console.warn("sync-distressstock: sharp isn't available — the plan images are saved as served, without PNG copies.");
    return null;
  }
}

/** The pages, the images and the session cookie never go near the (public) repository. */
function assertOutsideRepo(dir) {
  if (dir === ROOT || dir.startsWith(`${ROOT}${path.sep}`)) die(`--raw ${dir} is inside the repository — use a folder outside it (the saved pages, images and cookies.txt must never be committed).`);
}

async function cmdFetch(opts) {
  const dir = path.resolve(needRaw(opts));
  assertOutsideRepo(dir);
  const password = process.env.DISTRESSSTOCK_PASSWORD;
  if (!password) die("DISTRESSSTOCK_PASSWORD is not set — the partner site's password (ask the owner; never write it into the repo).");
  await mkdir(path.join(dir, "units"), { recursive: true });
  await mkdir(path.join(dir, "plans"), { recursive: true });
  const jar = new CookieJar(path.join(dir, "cookies.txt"));
  await jar.load();
  const site = new Site(jar);

  // The gate: a saved session may still be good; otherwise log in and look again.
  let index = await site.text("/");
  if (index.includes("v2-gate")) {
    const status = await site.login(password);
    index = await site.text("/");
    if (index.includes("v2-gate")) die(`the gate stays after logging in (POST / answered ${status}) — wrong DISTRESSSTOCK_PASSWORD, or the site changed its login.`);
  }
  await jar.save();
  const refs = indexRefs(index);
  if (!refs.length) die("the index lists 0 units — the site changed its layout, or the catalogue is really empty; nothing written.");
  await writeFile(path.join(dir, "index.html"), index);
  console.log(`index: ${refs.length} units`);

  const units = [];
  for (const ref of refs) {
    const html = await site.text(`/u/${ref}`);
    if (html.includes("v2-gate")) die(`/u/${ref}: the gate came back mid-way (session lost); run fetch again.`);
    await writeFile(path.join(dir, "units", `${ref}.html`), html);
    units.push(parseUnitPage(html, ref));
  }
  units.sort(byRef);
  await writeJson(path.join(dir, "units.json"), units);
  console.log(`pages: ${units.length} saved and parsed`);

  // The payment-plan images (served without login), plus PNG copies the agent's image reader can open.
  const [sharp, rules] = await Promise.all([loadSharp(), repoRules()]);
  let images = 0;
  for (const u of units) {
    if (exclusion(u, rules)) continue;
    const plans = planImages(u);
    for (const [i, url] of plans.entries()) {
      const suffix = i ? `-${i + 1}` : "";
      const ext = path.extname(new URL(url).pathname) || ".img";
      const res = await site.get(new URL(url).pathname);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(path.join(dir, "plans", `${u.ref}${suffix}${ext}`), buf);
      images++;
      if (sharp) {
        try {
          await sharp(buf).png().toFile(path.join(dir, "plans", `${u.ref}${suffix}.png`));
        } catch (err) {
          console.warn(`sync-distressstock: ${u.ref}: PNG copy failed (${err?.message ?? err}); open the ${ext} file instead.`);
        }
      }
    }
  }
  console.log(`plans: ${images} images saved under ${path.join(dir, "plans")} (${site.requests} requests in all)`);

  await snapshotBase(dir);
  const delta = await computeDelta(units, dir, nowIso());
  await writeJson(path.join(dir, "delta.json"), delta);
  printDelta(delta);
}

const pngPath = (dir, ref, i = 0) => path.join(dir, "plans", `${ref}${i ? `-${i + 1}` : ""}.png`);

/** Today's pages against the manifest as last shipped (readBase) and the plans file. */
async function computeDelta(units, dir, fetchedAt) {
  const [rules, plans, photos, manifest] = await Promise.all([repoRules(), readPlans(), readPhotos(), readBase(dir)]);
  const today = dubaiToday();
  const prev = new Map(manifest.units.map((e) => [e.ref, e]));
  const onSite = new Set(units.map((u) => u.ref));
  const delta = { fetchedAt, unitsOnSite: units.length, new: [], removed: [], restored: [], changed: [], needsPlan: [], needsPhotos: [], excluded: [], labels: {} };
  for (const u of units) {
    const was = prev.get(u.ref);
    delta.labels[u.ref] = u.title;
    const a = assess(u, was, plans, rules, today);
    // Listed after today's build (kept, fresh, or waiting for its plan) with no curated photo order: a sheet to make.
    if ((was || a.kind === "ok" || a.kind === "flag") && !photos[u.ref]) delta.needsPhotos.push(u.ref);
    if (a.kind === "excluded" || a.kind === "skip") {
      delta.excluded.push({ ref: u.ref, reason: a.reason });
      if (a.kind === "excluded") continue;
    }
    if (!was) delta.new.push({ ref: u.ref, title: u.title, url: u.url });
    else if (was.removed) delta.restored.push(u.ref);
    if (a.kind === "flag") {
      const entry = { ref: u.ref, image: a.image, pngPath: pngPath(dir, u.ref), reason: a.reason };
      if (a.detail) entry.detail = a.detail;
      if (a.images.length > 1) entry.moreImages = a.images.slice(1).map((image, i) => ({ image, pngPath: pngPath(dir, u.ref, i + 1) }));
      delta.needsPlan.push(entry);
    }
    if (a.kind === "ok" && was) {
      const fields = entryChanges(was, a.entry);
      if (Object.keys(fields).length) delta.changed.push({ ref: u.ref, fields });
    }
  }
  for (const e of manifest.units) {
    if (onSite.has(e.ref) || e.removed) continue;
    delta.removed.push(e.ref);
    delta.labels[e.ref] = label(e);
  }
  return delta;
}

function printDelta(d) {
  const name = (ref) => (d.labels?.[ref] ? `  ${d.labels[ref]}` : "");
  const needsPhotos = d.needsPhotos ?? [];
  console.log(
    `DistressStock ${d.fetchedAt.slice(0, 10)}: ${d.unitsOnSite} units on the site — ${d.new.length} new, ${d.removed.length} removed, ` +
      `${d.restored.length} back, ${d.changed.length} changed, ${d.needsPlan.length} need a plan read, ${needsPhotos.length} need photos, ${d.excluded.length} excluded`,
  );
  for (const n of d.new) console.log(`  new        ${n.ref}  ${n.title}  ${n.url}`);
  for (const r of d.removed) console.log(`  removed    ${r}${name(r)}`);
  for (const r of d.restored) console.log(`  back       ${r}${name(r)}`);
  for (const c of d.changed) console.log(`  changed    ${c.ref}  ${Object.keys(c.fields).join(", ")}`);
  for (const p of d.needsPlan) console.log(`  plan       ${p.ref}  ${p.reason}${p.detail ? ` (${p.detail})` : ""}  → ${p.pngPath}${p.moreImages ? ` (+${p.moreImages.length} more)` : ""}`);
  for (const e of d.excluded) console.log(`  excluded   ${e.ref}  ${e.reason}`);
  if (needsPhotos.length) console.log(`  photos     ${needsPhotos.length} listed unit(s) without a curated photo order (run sheet): ${needsPhotos.join(", ")}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// build

async function cmdBuild(opts) {
  const dir = path.resolve(needRaw(opts));
  const today = opts.today ?? dubaiToday();
  if (!isCalendarDay(today)) die(`--today must be a calendar day (YYYY-MM-DD), not ${opts.today}`);
  const units = await readUnits(dir);
  const [rules, plans, photos, manifest] = await Promise.all([repoRules(), readPlans(), readPhotos(), readBase(dir)]);
  const prev = new Map(manifest.units.map((e) => [e.ref, e]));
  const onSite = new Set(units.map((u) => u.ref));
  const out = [];
  const s = { today, listed: 0, new: [], updated: [], removed: [], restored: [], dropped: [], flagged: [], skipped: [], excluded: [], photos: { curated: 0, needsPhotos: [], notOnPage: [] } };
  const badPhotos = [];
  /** A copy of the entry with the team's curated photo order, when it has one (names kept from the previous entry's list). */
  const curate = (entry, u, previous) => {
    if (!photos[u.ref]) return entry;
    const c = curatedPhotos(u, photos[u.ref], previous, rules.maxPhotos, plans[u.ref]);
    for (const url of c.notOnPage) s.photos.notOnPage.push({ ref: u.ref, url });
    for (const r of c.refused) badPhotos.push(`${u.ref}: ${r.url} — ${r.why}`);
    return { ...entry, photos: c.photos };
  };

  for (const u of units) {
    const was = prev.get(u.ref);
    const a = assess(u, was, plans, rules, today);
    if (a.kind === "excluded") {
      s.excluded.push({ ref: u.ref, title: u.title, reason: a.reason, wasListed: !!was });
      // Listed before and excluded now (re-posted as a shop, say — or the page's wording drifted): kept as it was,
      // so a rule never withdraws it and it is still marked removed the day it really leaves the site; the summary says.
      if (was) out.push(normalizeEntry(curate(was, u, was.photos)));
      continue;
    }
    if (a.kind === "flag" || a.kind === "skip") {
      const item = { ref: u.ref, title: u.title, reason: a.reason, kept: !!was };
      if (a.detail) item.detail = a.detail;
      if (a.kind === "flag") Object.assign(item, { image: a.image, pngPath: pngPath(dir, u.ref) });
      (a.kind === "flag" ? s.flagged : s.skipped).push(item);
      if (was) {
        const kept = normalizeEntry(curate(was, u, was.photos));
        if (kept.removed) {
          delete kept.removed; // it is on the site again, whatever its plan needs
          s.restored.push(u.ref);
        }
        out.push(kept);
      }
      continue;
    }
    const entry = a.entry;
    if (was) {
      if (Array.isArray(was.photos) && was.photos.length) entry.photos = was.photos; // the site reshuffles galleries; the import keys photos by name
      if (was.removed) s.restored.push(u.ref);
      const fields = Object.keys(entryChanges(was, entry));
      if (fields.length) s.updated.push({ ref: u.ref, title: u.title, fields });
    } else s.new.push({ ref: u.ref, title: u.title });
    out.push(normalizeEntry(curate(entry, u, was?.photos)));
  }

  for (const e of manifest.units) {
    if (onSite.has(e.ref)) continue;
    const kept = normalizeEntry(e);
    if (!kept.removed) {
      kept.removed = today;
      s.removed.push({ ref: e.ref, title: label(e) });
    } else if (daysBetween(kept.removed, today) > REMOVED_KEEP_DAYS) {
      s.dropped.push({ ref: e.ref, title: label(e), removed: kept.removed });
      continue;
    }
    out.push(kept);
  }

  const previouslyListed = manifest.units.filter((e) => !e.removed).length;
  if (s.removed.length > MASS_REMOVAL_MIN && s.removed.length > MASS_REMOVAL_SHARE * previouslyListed && !opts.allowMassRemoval) {
    console.error(
      `sync-distressstock: ${s.removed.length} of the ${previouslyListed} listed units are not on the site today (${s.removed.map((r) => r.ref).join(", ")}). ` +
        `That is more than ${Math.round(MASS_REMOVAL_SHARE * 100)}% at once — more likely a half-fetched index, a changed site or a wrong session than ${s.removed.length} sales. ` +
        "Nothing was written. Check the site by hand; if the units really are gone, run build again with --allow-mass-removal.",
    );
    process.exit(3);
  }

  // A payment table in the curated photo order (the sheet's K, picked by mistake), or a url no sheet of the day shows,
  // would stay in the listing's gallery for good: the import never deletes a photo.
  if (badPhotos.length) {
    die(`${rel(PHOTOS_PATH)} lists photos the build won't use — nothing written. Take them out of the unit's list (pick again from today's sheet, \`sheet --raw $RAW --ref <ref>\`):\n  ${badPhotos.join("\n  ")}`);
  }
  out.sort(byRef);
  for (const e of out) {
    if (e.removed) continue;
    if (photos[e.ref]) s.photos.curated++;
    else s.photos.needsPhotos.push(e.ref);
  }
  const refused = out.flatMap((e) => validateEntry(e, rules).map((why) => `${e.ref}: ${why}`));
  if (refused.length) die(`the manifest would be refused by the import — nothing written:\n  ${refused.join("\n  ")}`);
  // The production import has the same valve; a mass removal let through here is let through there by the file itself
  // (sync.allowMassRemoval), for this build only: the next day's build, run without the switch, drops the key. Set while
  // the file marks any unit removed, not only today's: the import counts the units still listed in the database, so it can
  // trip on removals this valve passed (or on two days' arriving at once), and this rebuild is how they get through.
  const sync = opts.allowMassRemoval && out.some((e) => e.removed) ? { allowMassRemoval: true } : null;
  const unchanged = JSON.stringify(out) === JSON.stringify(manifest.units.map(normalizeEntry).sort(byRef)) && JSON.stringify(sync) === JSON.stringify(manifest.sync ?? null);
  const doc = { format: IMPORT_FORMAT, source: SOURCE, generatedAt: unchanged && manifest.generatedAt ? manifest.generatedAt : nowIso(), ...(sync ? { sync } : {}), units: out };
  await writeJson(MANIFEST_PATH, doc);
  s.listed = out.filter((e) => !e.removed).length;
  s.needsTranscription = s.flagged.length > 0;
  await writeJson(path.join(dir, "build.json"), s);
  printBuild(s, previouslyListed, unchanged);
  process.exit(s.flagged.length ? 2 : 0);
}

function printBuild(s, previouslyListed, unchanged) {
  const n = (k) => s[k].length;
  console.log(
    `${rel(MANIFEST_PATH)} ${unchanged ? "unchanged" : "written"} for ${s.today}: ${s.listed} listed (${previouslyListed} before) — ${n("new")} new, ${n("updated")} updated, ` +
      `${n("removed")} removed, ${n("restored")} back, ${n("dropped")} dropped after ${REMOVED_KEEP_DAYS} days, ${n("flagged")} flagged, ${n("skipped")} skipped, ${n("excluded")} excluded`,
  );
  for (const x of s.new) console.log(`  new        ${x.ref}  ${x.title}`);
  for (const x of s.updated) console.log(`  updated    ${x.ref}  ${x.fields.join(", ")}  (${x.title})`);
  for (const x of s.removed) console.log(`  removed    ${x.ref}  ${x.title}  → "removed": "${s.today}"`);
  for (const x of s.restored) console.log(`  back       ${x}`);
  for (const x of s.dropped) console.log(`  dropped    ${x.ref}  ${x.title}  (removed ${x.removed})`);
  for (const x of s.flagged) console.log(`  flagged    ${x.ref}  ${x.reason}${x.detail ? ` (${x.detail})` : ""} — ${x.kept ? "previous entry kept" : "left out"}; read ${x.pngPath}`);
  for (const x of s.skipped) console.log(`  skipped    ${x.ref}  ${x.reason} — ${x.kept ? "previous entry kept" : "left out"}  (${x.title})`);
  for (const x of s.excluded) console.log(`  excluded   ${x.ref}  ${x.reason}${x.wasListed ? " — was in the manifest: previous entry kept, tell the user" : ""}  (${x.title})`);
  for (const x of s.photos.notOnPage) console.log(`  photo      ${x.ref}  curated url not on today's page (still used): ${x.url}`);
  console.log(`photos: ${s.photos.curated} units curated, ${s.photos.needsPhotos.length} listed without curation (new units: run \`sheet\`)`);
  if (s.flagged.length) console.log(`${s.flagged.length} unit(s) need their payment plan transcribed into ${rel(PLANS_PATH)}; then run build again (exit 2).`);
}

// ---------------------------------------------------------------------------------------------------------------------
// diff, parse

async function cmdDiff(opts) {
  const file = path.join(path.resolve(needRaw(opts)), "delta.json");
  let delta;
  try {
    delta = await readJson(file);
  } catch (err) {
    die(`${file}: ${err.message} (run fetch first)`);
  }
  printDelta(delta);
}

async function cmdDelta(opts) {
  const dir = path.resolve(needRaw(opts));
  const delta = await computeDelta(await readUnits(dir), dir, nowIso());
  await writeJson(path.join(dir, "delta.json"), delta);
  printDelta(delta);
}

async function cmdParse(opts) {
  const dir = path.resolve(needRaw(opts));
  const names = (await readdir(path.join(dir, "units"))).filter((n) => n.endsWith(".html")).sort();
  const units = [];
  for (const name of names) units.push(parseUnitPage(await readFile(path.join(dir, "units", name), "utf8"), name.slice(0, -5)));
  units.sort(byRef);
  await writeJson(path.join(dir, "units.json"), units);
  console.log(`parsed ${units.length} pages into ${path.join(dir, "units.json")}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// sheet: the contact sheets the team picks a unit's curated photo order from.

const svgText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function cmdSheet(opts) {
  const dir = path.resolve(needRaw(opts));
  assertOutsideRepo(dir);
  const units = await readUnits(dir);
  const byRef = new Map(units.map((u) => [u.ref, u]));
  let refs = opts.refs;
  if (!refs.length) {
    refs = (await computeDelta(units, dir, nowIso())).needsPhotos;
    if (!refs.length) return void console.log("every listed unit has a curated photo order — no sheets to make");
  }
  const sharp = await loadSharp();
  if (!sharp) die("the contact sheets need sharp (npm install)");
  await mkdir(path.join(dir, "photos"), { recursive: true });
  await mkdir(path.join(dir, "sheets"), { recursive: true });
  const jar = new CookieJar(path.join(dir, "cookies.txt"));
  await jar.load();
  const site = new Site(jar, SHEET_GAP_MS);
  const prev = new Map((await readBase(dir)).units.map((e) => [e.ref, e]));
  const { max, cols, w, h, gap } = SHEET;
  const width = cols * (w + gap) + gap;
  for (const ref of refs) {
    const u = byRef.get(ref);
    if (!u) {
      console.warn(`sync-distressstock: ${ref}: no saved page (not on the site today) — no sheet`);
      continue;
    }
    const images = [...new Set(sectionImages(u, "OVERVIE"))].slice(0, max);
    // The page's KEYPLAN image comes last, as K (never one to pick: the build adds the keyplan), with a full-size PNG
    // copy: a broker who swapped it with the payment plan posted the table there (see keyplanOf).
    const keyplan = sectionImages(u, "KEYPLAN")[0] ?? null;
    const tiles = [];
    let shown = 0;
    for (const [n, url] of [...images, ...(keyplan ? [keyplan] : [])].entries()) {
      const i = n < images.length ? String(n) : "K";
      // Cached by url: the site reshuffles galleries, so an index would name another picture tomorrow.
      const target = new URL(url);
      const file = path.join(dir, "photos", `${ref}-${hash8(url)}${path.extname(target.pathname) || ".img"}`);
      let buf;
      try {
        buf = await readFile(file);
      } catch {
        if (target.hostname !== HOST) {
          console.warn(`sync-distressstock: ${ref}: image ${i} is off the site (${url}) — not fetched`);
          continue;
        }
        try {
          buf = Buffer.from(await (await site.get(target.pathname + target.search)).arrayBuffer());
        } catch (err) {
          console.warn(`sync-distressstock: ${ref}: image ${i} (${url}) failed: ${err?.message ?? err}`);
          continue;
        }
        await writeFile(file, buf);
      }
      try {
        const thumb = await sharp(buf).resize({ width: w, height: h, fit: "cover" }).png().toBuffer();
        const badge = Buffer.from(
          `<svg width="${w}" height="${h}"><rect x="4" y="4" width="34" height="26" rx="6" fill="#111" opacity="0.85"/>` +
            `<text x="21" y="23" font-family="Arial" font-size="18" font-weight="bold" fill="#fff" text-anchor="middle">${i}</text></svg>`,
        );
        tiles.push(await sharp(thumb).composite([{ input: badge, top: 0, left: 0 }]).png().toBuffer());
        if (i === "K") await sharp(buf).png().toFile(path.join(dir, "sheets", `${ref}-keyplan.png`));
        else shown++;
      } catch (err) {
        console.warn(`sync-distressstock: ${ref}: image ${i} (${url}) can't be read as a picture: ${err?.message ?? err}`);
      }
    }
    const rows = Math.ceil(tiles.length / cols) || 1;
    const height = SHEET.title + rows * (h + gap) + gap;
    const title = Buffer.from(`<svg width="${width}" height="${SHEET.title}"><text x="8" y="21" font-family="Arial" font-size="16" fill="#111">${svgText(`${ref} · ${u.title}`)}</text></svg>`);
    const composite = [
      { input: title, top: 0, left: 0 },
      ...tiles.map((input, n) => ({ input, top: SHEET.title + gap + Math.floor(n / cols) * (h + gap), left: gap + (n % cols) * (w + gap) })),
    ];
    const png = path.join(dir, "sheets", `${ref}.png`);
    await sharp({ create: { width, height, channels: 3, background: "#ffffff" } }).composite(composite).png().toFile(png);
    await writeJson(path.join(dir, "sheets", `${ref}.json`), {
      ref,
      title: u.title,
      images,
      keyplan,
      current: (prev.get(ref)?.photos ?? []).map((p) => p.url),
    });
    console.log(`${png}  (${shown} of ${images.length} images${tiles.length > shown ? " + the keyplan, K" : ""}; ${u.title})`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------

function needRaw(opts) {
  if (!opts.raw) die("--raw <dir> is required");
  return opts.raw;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { raw: null, today: null, allowMassRemoval: false, refs: [] };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--raw" && rest[i + 1]) opts.raw = rest[++i];
    else if (rest[i] === "--today" && rest[i + 1]) opts.today = rest[++i];
    else if (rest[i] === "--ref" && rest[i + 1]) opts.refs.push(...rest[++i].split(",").filter(Boolean));
    else if (rest[i] === "--allow-mass-removal") opts.allowMassRemoval = true;
    else die(`unknown option ${rest[i]}`);
  }
  return { cmd, opts };
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const commands = { fetch: cmdFetch, build: cmdBuild, diff: cmdDiff, delta: cmdDelta, parse: cmdParse, sheet: cmdSheet };
  if (!commands[cmd]) die("usage: sync-distressstock.mjs fetch|build|diff|delta|parse|sheet --raw <dir> [--today YYYY-MM-DD] [--allow-mass-removal] [--ref <ref>]…");
  // Node's fetch ignores HTTPS_PROXY unless told to (NODE_USE_ENV_PROXY): run the network commands under it when a proxy is set.
  if ((cmd === "fetch" || cmd === "sheet") && (process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, ["--disable-warning=UNDICI-EHPA", ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
    process.exit(r.status ?? 1);
  }
  await commands[cmd](opts);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => die(err?.message ?? String(err)));
}
