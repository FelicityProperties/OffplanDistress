import type { CSSProperties, ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FILM_TALL, filmClip, type FilmClip } from "./film";
import { FilmEngine } from "./FilmEngine";
import { SplitText, type TextPart } from "./SplitText";
// Only a page with a film loads its styles.
import "./film.css";

export type FilmScene = {
  /** Unique in the film. */
  id: string;
  /** The clip in src/data/film.json (tools/film/prepare.sh), e.g. "scene-1". */
  clip: string;
  /** How long the scene lasts, in screens of scrolling (default 2.2; the last scene 1.6). */
  length?: number;
  /** Where the copy sits: top (with the sky behind it), middle or bottom (default: top for the first scene, else bottom). */
  place?: "top" | "middle" | "bottom";
  align?: "start" | "center" | "end";
  /** The frame that stands for the scene without motion (default first; "last" for a closing view). */
  still?: "first" | "last";
  /** A small gold line over the title, or (the hero) a badge of its own. */
  eyebrow?: ReactNode;
  /** The title, whole or as runs with their own look (the hero's gold phrase). */
  title: string | TextPart[];
  titleAs?: ElementType;
  titleId?: string;
  /** Replaces the title's size classes. */
  titleClassName?: string;
  lead?: ReactNode;
  cta?: ReactNode;
  /** Under the buttons (the hero's checklist). */
  extra?: ReactNode;
  /** Beside the copy on wide screens (the hero's live deal card); not shown below 1024px. */
  aside?: ReactNode;
  /** When the copy rises in and when it leaves, as a share of the scene (0..1; past 1 it stays). Defaults: in at 0.05
   * (the last scene: 0.5), out at 0.74 (the first scene: 0.45; the last scene stays). */
  copyIn?: number;
  copyOut?: number;
  /** The small corner label (the film is illustrative); where the corner is too narrow, it ends the copy instead. */
  caption?: string;
};

function Poster({ clip, which, className, priority }: { clip: FilmClip; which: "first" | "last"; className: string; priority?: boolean }) {
  const t = clip.tall[which];
  const w = clip.wide[which];
  return (
    <picture className={className}>
      {t.avif ? <source media={FILM_TALL} type="image/avif" srcSet={t.avif} /> : null}
      <source media={FILM_TALL} type="image/webp" srcSet={t.webp} />
      {w.avif ? <source type="image/avif" srcSet={w.avif} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- already encoded per screen shape by prepare.sh */}
      <img
        src={w.webp}
        alt=""
        width={clip.wide.width}
        height={clip.wide.height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "low"}
        decoding="async"
      />
    </picture>
  );
}

function Scene({ s, clip, index, count }: { s: FilmScene; clip: FilmClip | null; index: number; count: number }) {
  const first = index === 0;
  const last = index === count - 1;
  const H = s.titleAs ?? (first ? "h1" : "h2");
  const vars = {
    "--len": s.length ?? (last ? 1.6 : 2.2),
    // The closing scene arrives on its last view (the city at dusk), so its copy waits for it.
    "--in": s.copyIn ?? (last && !first ? 0.5 : 0.05),
    "--out": s.copyOut ?? (last ? 9 : first ? 0.45 : 0.74),
  } as CSSProperties;
  let n = 0;
  const k = () => ({ "--k": n++ }) as CSSProperties;
  // The copy's last line (its buttons, when it has any): film.css lets the copy take taps once that line is half in.
  const lastLine = { "--kmax": [s.eyebrow, s.title, s.lead, s.cta, s.extra].filter(Boolean).length - 1 } as CSSProperties;
  const parts: TextPart[] = typeof s.title === "string" ? [{ text: s.title }] : s.title;
  return (
    <section
      className="od-film__scene"
      data-place={s.place ?? (first ? "top" : "bottom")}
      data-align={s.align ?? "start"}
      data-still={s.still}
      data-aside={s.aside ? "" : undefined}
      style={vars}
      aria-labelledby={s.titleId}
    >
      <div className="od-film__frame">
        <div className="od-film__media" aria-hidden="true">
          {clip ? (
            <>
              <Poster clip={clip} which="first" className="od-film__poster" priority={first} />
              <Poster clip={clip} which="last" className="od-film__poster-end" />
              <video className="od-film__video" muted playsInline preload="none" disablePictureInPicture disableRemotePlayback tabIndex={-1} />
            </>
          ) : null}
        </div>
        {/* Two layers, so that the shade can come in with the copy and go with it (film.css). */}
        <div className="od-film__shade">
          <div className="od-film__scrim" />
        </div>
        <div className="od-film__copy container-page">
          <div className="od-film__row">
            {/* The first scene is the page's hero: its copy is there from the first paint and materialises as it loads. */}
            <div className="od-film__copy-in" data-in={first ? undefined : ""} style={first ? undefined : lastLine}>
              {s.eyebrow ? (
                typeof s.eyebrow === "string" ? (
                  <p className={cn("text-xs font-semibold tracking-[0.18em] text-gold uppercase rtl:tracking-normal", first && "od-hero__eyebrow")} style={k()}>
                    {s.eyebrow}
                  </p>
                ) : (
                  <div className={cn(first && "od-hero__eyebrow")} style={k()}>
                    {s.eyebrow}
                  </div>
                )
              ) : null}
              {first ? (
                <SplitText
                  as={H}
                  id={s.titleId}
                  parts={parts}
                  style={k()}
                  className={cn("od-film__title od-hero__title mt-4 font-semibold text-primary-foreground sm:mt-6", s.titleClassName ?? "text-[2.6rem] leading-[1.04] sm:text-6xl lg:text-7xl")}
                />
              ) : (
                <H id={s.titleId} style={k()} className={cn("od-film__title mt-3 font-semibold text-balance text-primary-foreground", s.titleClassName ?? "text-3xl leading-[1.08] sm:text-5xl")}>
                  {parts.map((p, i) => (
                    <span key={i} className={cn(p.className, p.wrapClassName)}>
                      {p.text}
                    </span>
                  ))}
                </H>
              )}
              {s.lead ? (
                <div className={cn("mt-4 max-w-xl text-base leading-relaxed text-primary-foreground/85 sm:mt-6 sm:text-lg", first && "od-hero__lead")} style={k()}>
                  {s.lead}
                </div>
              ) : null}
              {s.cta ? (
                <div className={cn("od-film__cta mt-6 flex flex-wrap gap-3 sm:mt-9", first && "od-hero__actions")} style={k()}>
                  {s.cta}
                </div>
              ) : null}
              {s.extra ? (
                <div className={cn("mt-6 sm:mt-9", first && "od-hero__note")} style={k()}>
                  {s.extra}
                </div>
              ) : null}
              {/* The corner label again, displayed instead of it where the corner is too narrow for it (very large
                  text or zoom on a narrow phone; film.css). */}
              {s.caption ? (
                <p className="od-film__note" aria-hidden={first ? undefined : true} style={k()}>
                  {s.caption}
                </p>
              ) : null}
            </div>
            {s.aside ? <div className={cn("od-film__aside", first && "od-hero__card")}>{s.aside}</div> : null}
          </div>
        </div>
        {/* Said once to assistive technology; the same label sits on every scene's frame for sighted visitors. */}
        {s.caption ? (
          <p className="od-film__caption" aria-hidden={first ? undefined : true}>
            {s.caption}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The home page's opening: `<ScrollFilm underHeader scenes={[…]} />`. Each scene is a tall section whose full-screen
 * frame stays pinned while scrolling plays it (its clip, scrubbed), and hands over to the next scene on the very frame
 * it starts with. Its copy rises in and leaves at set points. Without motion (reduced motion, no script, a browser
 * without scroll-driven animations, a screen under 500px tall) it is a plain page of full-screen stills with the same
 * copy.
 */
export function ScrollFilm({ scenes, underHeader, className }: { scenes: FilmScene[]; underHeader?: boolean; className?: string }) {
  const clips = scenes.map((s) => filmClip(s.clip));
  return (
    <div className={cn("od-film", className)} data-under-header={underHeader ? "" : undefined}>
      {scenes.map((s, i) => (
        <Scene key={s.id} s={s} clip={clips[i]} index={i} count={scenes.length} />
      ))}
      {clips.some(Boolean) ? (
        <FilmEngine
          tallQuery={FILM_TALL}
          clips={clips.map((c) => (c ? { fps: c.fps, frames: c.frames, wide: c.wide.video, tall: c.tall.video } : null))}
        />
      ) : null}
    </div>
  );
}
