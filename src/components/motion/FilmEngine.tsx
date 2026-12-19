"use client";

import { useEffect, useRef } from "react";

// Plays ScrollFilm's clips with the scroll. A clip loads only once the visitor scrolls (the scene on screen first, the
// next one when the current is under way), whole, into memory, so every seek is instant; its frames are all keyframes
// (tools/film/prepare.sh). A scene that is no longer near the screen (a jump to the deals below the film, or the
// visitor has read on) is let go: its download is dropped or its clip released, and it loads again if the visitor comes
// back. Until a clip is ready, or if it fails, the scene's first frame dissolves into its last (CSS). Nothing loads on a
// data-saving or 2G connection, without the cinematic mode (film.css), or on a phone that refuses to play video to save
// power.
//
// Each animation frame puts the scene on the frame of the scroll position: at once, with no easing behind the finger
// (FilmFollow says how a sudden jump is played through instead). One seek at a time, and the next goes as soon as the
// asked-for frame is on screen (requestVideoFrameCallback; 'seeked' where that is missing), always to the newest
// position, skipping frames the scroll has already passed. Nothing runs while no clip is on screen or the film is still.
//
// It also keeps the film readable: the cinematic mode pins each scene's frame at one screen tall, so if a scene's copy
// does not fit in it (a short or zoomed window, very large text), the film falls back to still mode (data-still), where
// every frame grows to its copy. Without the cinematic mode (reduced motion, no scroll-driven animations) frames grow to
// their copy anyway, and one grown past a screen gets still mode's shade over the whole frame the same way.

export type EngineClip = { fps: number; frames: number; wide: string; tall: string };

/** How the shown frame follows the scroll. FilmEngine takes any of these (`follow`); FILM_FOLLOW has the defaults. */
export type FilmFollow = {
  /** Up to this speed, in screens of scrolling a second, the frame is exactly the scroll position's. What a move has
   * beyond it (a wheel notch without smooth scrolling, a drag of the scrollbar) is played through, not cut. */
  speed: number;
  /** How fast that is played through: the time constant of the catch-up, in ms. */
  ease: number;
  /** Hysteresis, in frames: the frame changes only once the position is this far past the middle between two frames,
   * so a finger resting on the boundary never makes them flicker. */
  hold: number;
  /** A seek whose frame has not come after this many ms is given up, and the next one goes. */
  stall: number;
};

// Measured on a slowed-down phone (the motion system's own defaults): keep them.
export const FILM_FOLLOW: FilmFollow = { speed: 2.5, ease: 50, hold: 0.2, stall: 500 };

type Scene = {
  el: HTMLElement;
  media: HTMLElement;
  video: HTMLVideoElement;
  clip: EngineClip;
  /** 0 waiting, 1 loading, 2 ready, 3 failed (the dissolve stays). */
  state: number;
  /** The frame position the film is at (fractional), and the scroll's own position at the last animation frame. */
  shown: number;
  target: number;
  /** The frame last asked for, and when (0: no seek in flight). */
  frame: number;
  seekAt: number;
  /** The pending requestVideoFrameCallback (0: none). */
  vfc: number;
  visible: boolean;
  url?: string;
  /** The current load: its download and its video listeners. */
  job?: AbortController;
};

type Connection = { saveData?: boolean; effectiveType?: string };

/** The cinematic mode's media condition (the same as film.css). */
const CINEMATIC = "(prefers-reduced-motion: no-preference) and (min-height: 500px)";

const hasFrameCallback = typeof HTMLVideoElement !== "undefined" && "requestVideoFrameCallback" in HTMLVideoElement.prototype;

// A phone that refused to play a muted video once (power saving, too hot) is not asked again in this visit: coming back
// to the page, or a rotation, would otherwise download another clip only to find out.
let playRefused = false;

export function FilmEngine({ clips, tallQuery, follow }: { clips: (EngineClip | null)[]; tallQuery: string; follow?: Partial<FilmFollow> }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { speed, ease, hold, stall } = { ...FILM_FOLLOW, ...follow };
  // The clips as text: a server refresh of the page (after a watch or a sign-in) hands over an equal list, which must
  // not drop the clips already in memory.
  const sig = clips.map((c) => (c ? `${c.wide}|${c.tall}|${c.frames}|${c.fps}` : "")).join(",");

  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>(".od-film");
    if (!root) return;
    const timelines = CSS.supports("animation-timeline: view()");
    const cinematic = window.matchMedia(CINEMATIC);
    const tallMq = window.matchMedia(tallQuery);
    const conn = (navigator as Navigator & { connection?: Connection }).connection;
    const lowData = !!conn?.saveData || /2g/.test(conn?.effectiveType ?? "");

    const frames = () => root.querySelectorAll<HTMLElement>(":scope > .od-film__scene > .od-film__frame");
    // Does every scene's copy fit in its pinned frame? (Without the cinematic mode a frame grows to its copy: it fits.)
    const fits = () => {
      for (const frame of frames()) {
        const copy = frame.querySelector<HTMLElement>(":scope > .od-film__copy");
        if (copy && copy.offsetHeight > frame.clientHeight + 1) return false;
      }
      return true;
    };
    // The same test in still mode, where a frame is one screen tall or as tall as its copy, whichever is more: the copy
    // fits again (a window made taller again, the zoom reset) when no frame is taller than its one screen.
    const fitsAgain = () => {
      for (const frame of frames()) if (frame.offsetHeight > parseFloat(getComputedStyle(frame).minHeight) + 1) return false;
      return true;
    };

    const start = (tall: boolean) => {
      const scenes: Scene[] = [];
      root.querySelectorAll<HTMLElement>(":scope > .od-film__scene").forEach((el, i) => {
        const clip = clips[i];
        const media = el.querySelector<HTMLElement>(".od-film__media");
        const video = el.querySelector("video");
        if (clip && media && video)
          scenes.push({ el, media, video, clip, state: 0, shown: 0, target: 0, frame: -1, seekAt: 0, vfc: 0, visible: false });
      });
      if (!scenes.length) return () => {};

      let alive = true;
      let raf = 0;
      let last = 0;
      let scrolled = window.scrollY > 0;
      let checkLoads = scrolled;
      let fast = false;
      let lastY = window.scrollY;
      let lastT = performance.now();
      let settle = 0;
      // A phone that refuses to play even a muted video (power saving, too hot): the stills stay, nothing more loads.
      let blocked = playRefused;

      // Where the scroll is in a scene (0 at its start, 1 at its end), and how many pixels of scrolling that takes.
      const measure = (s: Scene) => {
        const r = s.el.getBoundingClientRect();
        const span = r.height - window.innerHeight;
        return { p: span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0, span };
      };
      const progress = (s: Scene) => measure(s).p;

      // A scene is worth loading while at least half a screen of it is still to come and it starts within a screen and a
      // half; it is let go once it is well out of reach.
      const wanted = (s: Scene) => {
        const r = s.el.getBoundingClientRect();
        return r.bottom > window.innerHeight * 0.5 && r.top < window.innerHeight * 1.5;
      };
      const gone = (s: Scene) => {
        const r = s.el.getBoundingClientRect();
        return r.bottom < -window.innerHeight * 0.5 || r.top > window.innerHeight * 2.5;
      };

      // Back to waiting: the download dropped, the clip released, the stills shown again.
      const unload = (s: Scene) => {
        s.job?.abort();
        s.job = undefined;
        s.state = 0;
        s.frame = -1;
        s.seekAt = 0;
        if (s.vfc) s.video.cancelVideoFrameCallback(s.vfc);
        s.vfc = 0;
        s.media.removeAttribute("data-ready");
        if (s.url) {
          s.video.removeAttribute("src");
          s.video.load();
          URL.revokeObjectURL(s.url);
          s.url = undefined;
        }
      };

      const load = (s: Scene) => {
        const job = new AbortController();
        const on = { signal: job.signal };
        s.job = job;
        s.state = 1;
        fetch(tall ? s.clip.tall : s.clip.wide, on)
          .then((r) => {
            if (!r.ok) throw new Error(String(r.status));
            return r.blob();
          })
          .then((blob) => {
            if (job.signal.aborted) return;
            const v = s.video;
            s.url = URL.createObjectURL(blob);
            v.muted = true;
            v.addEventListener("seeked", () => onFrame(s), on);
            v.addEventListener(
              "loadeddata",
              () => {
                // Some browsers draw no frame of a video that has never played: play it for an instant.
                const ready = () => {
                  v.pause();
                  if (job.signal.aborted) return;
                  s.state = 2;
                  // Straight to the frame of the scroll position (the clip may arrive part-way through its scene).
                  s.shown = s.target = progress(s) * (s.clip.frames - 1);
                  s.frame = -1;
                  checkLoads = true;
                  kick();
                };
                const fail = (e: unknown) => {
                  if (job.signal.aborted) return;
                  if (e instanceof DOMException && e.name === "NotAllowedError") {
                    blocked = playRefused = true;
                    for (const x of scenes) if (x.state !== 2) unload(x);
                  }
                  s.state = 3;
                  checkLoads = true;
                  kick();
                };
                const p = v.play();
                if (p) p.then(ready, fail);
                else ready();
              },
              { once: true, signal: job.signal },
            );
            v.addEventListener(
              "error",
              () => {
                if (!job.signal.aborted) s.state = 3;
              },
              { once: true, signal: job.signal },
            );
            v.src = s.url;
            v.load();
          })
          .catch(() => {
            // Dropped (the visitor moved away, or the film stopped): it may load again later.
            if (s.job !== job) return;
            s.job = undefined;
            s.state = 3;
            checkLoads = true;
            kick();
          });
      };

      // The scene on screen loads first; the next one once the current is under way. One download at a time.
      const loads = () => {
        checkLoads = false;
        for (const s of scenes) if (s.state !== 0 && gone(s)) unload(s);
        // Nothing starts while the page flies past (a jump to the deals): the settled position decides.
        if (blocked || !scrolled || fast || scenes.some((s) => s.state === 1)) return;
        let cur = 0;
        scenes.forEach((s, i) => {
          if (s.el.getBoundingClientRect().top <= 1) cur = i;
        });
        const s = scenes[cur];
        // Only while the film is close (the visitor may have gone past it).
        if (!wanted(s)) return;
        if (s.state === 0) return load(s);
        const n = scenes[cur + 1];
        if (n && n.state === 0 && wanted(n) && (s.state === 3 || progress(s) > 0.3)) load(n);
      };

      // The asked-for frame is on screen: the next seek may go, and a clip that has just loaded fades in over the stills
      // (film.css), as it now shows the frame for the scroll position.
      const onFrame = (s: Scene) => {
        s.seekAt = 0;
        if (s.state === 2 && !s.media.hasAttribute("data-ready")) s.media.setAttribute("data-ready", "");
        kick();
      };
      // That frame is on screen when the video hands it to the compositor. 'seeked' can come several frames later (Chrome
      // first decodes a few frames past the one asked for), so it is only the fallback.
      const watch = (s: Scene) => {
        if (!hasFrameCallback || s.vfc) return;
        s.vfc = s.video.requestVideoFrameCallback((_, meta) => {
          s.vfc = 0;
          if (!alive || s.state !== 2) return;
          if (s.seekAt && Math.abs(meta.mediaTime * s.clip.fps - s.frame) < 0.6) onFrame(s);
          else if (s.seekAt) watch(s);
        });
      };
      const seek = (s: Scene, f: number, now: number) => {
        s.frame = f;
        s.seekAt = now;
        s.video.currentTime = (f + 0.5) / s.clip.fps;
        watch(s);
      };

      const tick = (now: number) => {
        raf = 0;
        if (checkLoads) loads();
        const dt = last ? Math.min(100, now - last) : 16.7;
        last = now;
        const k = 1 - Math.exp(-dt / ease);
        let busy = false;
        for (const s of scenes) {
          if (!s.visible || s.state !== 2) continue;
          const n = s.clip.frames - 1;
          const { p, span } = measure(s);
          const target = p * n;
          // Move with the scroll, exactly up to `speed`; whatever a sudden jump has beyond that is played through.
          const cap = span > 0 ? (speed * window.innerHeight * dt * n) / (1000 * span) : n;
          s.shown += Math.max(-cap, Math.min(cap, target - s.target));
          s.target = target;
          s.shown += (target - s.shown) * k;
          if (Math.abs(target - s.shown) < 0.05) s.shown = target;
          else busy = true;
          // One seek at a time, to the newest position (a stuck one is given up).
          if (s.seekAt && now - s.seekAt > stall) s.seekAt = 0;
          let f = s.frame;
          if (f < 0 || Math.abs(s.shown - f) > 0.5 + hold) f = Math.min(n, Math.max(0, Math.round(s.shown)));
          if (!s.seekAt && f !== s.frame) seek(s, f, now);
          if (s.seekAt) busy = true;
        }
        if (busy) raf = requestAnimationFrame(tick);
        else last = 0;
      };
      const kick = () => {
        if (!raf) raf = requestAnimationFrame(tick);
      };

      const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const s = scenes.find((x) => x.el === e.target);
          if (s) s.visible = e.isIntersecting;
        }
        kick();
      });
      scenes.forEach((s) => io.observe(s.el));
      const onScroll = () => {
        // Faster than about three screens a second on a desktop: a jump or a fling, not someone watching.
        const t = performance.now();
        fast = Math.abs(window.scrollY - lastY) / Math.max(1, t - lastT) > 3;
        lastY = window.scrollY;
        lastT = t;
        scrolled = true;
        checkLoads = true;
        window.clearTimeout(settle);
        settle = window.setTimeout(() => {
          fast = false;
          checkLoads = true;
          kick();
        }, 160);
        kick();
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      kick();

      return () => {
        alive = false;
        cancelAnimationFrame(raf);
        raf = -1; // nothing more is scheduled
        window.clearTimeout(settle);
        io.disconnect();
        window.removeEventListener("scroll", onScroll);
        for (const s of scenes) unload(s);
      };
    };

    // Runs on load, on every change of the screen's shape or the copy's size (a resize, a rotation, the fonts arriving)
    // and when the visitor turns reduced motion on or off.
    let running: { tall: boolean; stop: () => void } | null = null;
    const sync = () => {
      // The cinematic mode's conditions (film.css). Reduced motion turned on takes html[data-motion] away for good
      // (runtime.ts): turned off again, the page stays still, and so does the film (it would load clips into hidden videos).
      const on = timelines && cinematic.matches && document.documentElement.hasAttribute("data-motion");
      // Without it, a frame grown past one screen gets the still shade; nothing else changes (no clip ever loads).
      if (!on) root.toggleAttribute("data-still", !fitsAgain());
      else if (!root.hasAttribute("data-still")) {
        if (!fits()) root.setAttribute("data-still", "");
      } else if (fitsAgain()) root.removeAttribute("data-still");
      const want = on && !root.hasAttribute("data-still") && !lowData;
      const tall = tallMq.matches;
      if (running && (!want || running.tall !== tall)) {
        running.stop();
        running = null;
      }
      if (want && !running) running = { tall, stop: start(tall) };
    };
    // A size change is acted on in the next frame, not inside the observer's callback: going still there would resize
    // what it watches in the same frame (the browser reports a ResizeObserver loop).
    let queued = 0;
    const ro = new ResizeObserver(() => {
      if (!queued)
        queued = requestAnimationFrame(() => {
          queued = 0;
          sync();
        });
    });
    root.querySelectorAll(":scope > .od-film__scene > .od-film__frame, :scope > .od-film__scene > .od-film__frame > .od-film__copy").forEach((el) => ro.observe(el));
    cinematic.addEventListener("change", sync);
    tallMq.addEventListener("change", sync);
    sync();

    return () => {
      ro.disconnect();
      cancelAnimationFrame(queued);
      cinematic.removeEventListener("change", sync);
      tallMq.removeEventListener("change", sync);
      running?.stop();
      running = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` stands for `clips`
  }, [sig, tallQuery, speed, ease, hold, stall]);

  return <span ref={ref} hidden />;
}
