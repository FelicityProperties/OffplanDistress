import type { CSSProperties, ElementType, ReactNode } from "react";

// Splits a line of copy into word boxes that can move (the film's headline, headings revealed line by line), without
// changing how it reads or wraps: the spaces stay text between the boxes. Assistive technology gets the whole line once.
// Deterministic (no Intl.Segmenter, whose dictionaries differ between the server and browsers), so it hydrates.

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
// Punctuation that may not start a line stays with the character before it; opening brackets and quotes with the one after.
const CLOSE = /^[，。、！？；：）」』】》〉”’…·,.!?;:)\]}%]+$/;
const CLOSE_CH = /[，。、！？；：）」』】》〉”’…·,.!?;:)\]}%]/;
const OPEN = /[（「『【《〈“‘([{]/;
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/;
const LATIN = /[A-Za-z0-9\u00c0-\u024f]/;
// Ordinary white space only: a no-break space (the copy glues "Verify\u00a0→") stays inside its word box.
const SPACE = /([\t\n\f\r ]+)/;
const isSpace = (t: string) => /^[\t\n\f\r ]+$/.test(t);

function splitCjk(chunk: string): string[] {
  const out: string[] = [];
  let open = "";
  for (const ch of Array.from(chunk)) {
    if (OPEN.test(ch)) {
      open += ch;
    } else if (CLOSE_CH.test(ch) && out.length && !open) {
      out[out.length - 1] += ch;
    } else if (!CJK.test(ch) && LATIN.test(ch) && out.length && !open && LATIN.test(out[out.length - 1].slice(-1))) {
      out[out.length - 1] += ch; // "AED", "2025" inside Chinese stay one box
    } else {
      out.push(open + ch);
      open = "";
    }
  }
  if (open) out.push(open);
  return out;
}

/** The boxes of a line: words, and the whitespace between them (kept as text). keepAll: CJK words are not split. */
export function splitWords(text: string, keepAll = false): string[] {
  const tokens: string[] = [];
  for (const part of text.split(SPACE)) {
    if (!part) continue;
    if (isSpace(part)) tokens.push(part);
    else if (CJK.test(part) && !keepAll) tokens.push(...splitCjk(part));
    else tokens.push(part);
  }
  if (!ARABIC.test(text)) return tokens;
  // In Arabic, word boxes are laid out right to left: a run of Latin words or digits ("Dubai Marina", "2 bedrooms")
  // stays one box, so it still reads left to right.
  const merged: string[] = [];
  for (const t of tokens) {
    const n = merged.length;
    if (n >= 2 && !ARABIC.test(t) && LATIN.test(t) && /^ $/.test(merged[n - 1]) && !ARABIC.test(merged[n - 2]) && LATIN.test(merged[n - 2])) {
      merged[n - 2] += " " + t;
      merged.pop();
    } else merged.push(t);
  }
  return merged;
}

/** A run of the line with its own look, e.g. the gold phrase of the hero's headline. */
export type TextPart = {
  text: string;
  /** On each word of the run (a gradient fill belongs here: it is drawn per word). */
  className?: string;
  /** On a span around the whole run (e.g. keeping it on one line). */
  wrapClassName?: string;
};

type Piece = { text: string; className?: string };
type Box = Piece[];

export type SplitTextProps = {
  /** The line, whole, or as runs (`parts`) that each keep their own look. */
  text?: string;
  parts?: TextPart[];
  as?: ElementType;
  id?: string;
  className?: string;
  style?: CSSProperties;
  /** Reveal the words line by line, each line rising behind its own mask, when the element enters the screen. */
  reveal?: boolean;
  /** Milliseconds before the reveal starts. */
  delay?: number;
  /** Chinese and Japanese words stay whole (a heading that may only break between its steps). */
  keepAll?: boolean;
};

/**
 * `<SplitText as="h2" text={t("title")} reveal />`: a heading whose words rise line by line when it enters the screen.
 * In the film's first scene (ScrollFilm) the words instead materialise one after another as the page loads.
 */
export function SplitText({ text, parts, as: Tag = "span", id, className, style, reveal, delay, keepAll }: SplitTextProps) {
  const runs: TextPart[] = parts ?? [{ text: text ?? "" }];
  // Each run's tokens; a run that starts with closing punctuation right after a word ("price" + ".") hands that
  // punctuation to the word before, so a line can never start with it.
  const tokenRuns = runs.map((r) => splitWords(r.text, keepAll));
  const boxesOf: (Box | string)[][] = runs.map(() => []);
  let lastBox: Box | null = null;
  runs.forEach((r, ri) => {
    const out = boxesOf[ri];
    tokenRuns[ri].forEach((t, ti) => {
      if (isSpace(t)) {
        out.push(t);
        lastBox = null;
        return;
      }
      if (ti === 0 && lastBox && CLOSE.test(t)) {
        lastBox.push({ text: t, className: r.className });
        return;
      }
      const box: Box = [{ text: t, className: r.className }];
      out.push(box);
      lastBox = box;
    });
  });

  let i = 0;
  const render = (items: (Box | string)[]): ReactNode[] =>
    items.map((b, k) =>
      typeof b === "string" ? (
        b
      ) : (
        <span key={k} data-word="">
          {b.map((p, j) => (
            <span key={j} className={p.className} style={{ "--i": i++ } as CSSProperties}>
              {p.text}
            </span>
          ))}
        </span>
      ),
    );

  const full = runs.map((r) => r.text).join("");
  const visual = (
    <span aria-hidden="true">
      {runs.map((r, ri) =>
        r.wrapClassName ? (
          <span key={ri} className={r.wrapClassName}>
            {render(boxesOf[ri])}
          </span>
        ) : (
          <span key={ri}>{render(boxesOf[ri])}</span>
        ),
      )}
    </span>
  );
  const heading = typeof Tag === "string" && /^h[1-6]$/.test(Tag);
  const reveals = reveal ? { "data-reveal": "lines", "data-reveal-delay": delay } : {};
  // Headings are named by aria-label; other elements carry a visually hidden copy of the text.
  return heading ? (
    <Tag id={id} className={className} style={style} aria-label={full} {...reveals}>
      {visual}
    </Tag>
  ) : (
    <Tag id={id} className={className} style={style} {...reveals}>
      <span className="sr-only">{full}</span>
      {visual}
    </Tag>
  );
}
