"use client";

import { useEffect, useRef } from "react";

// Plays ScrollFilm's clips with the scroll. A clip loads only once the visitor scrolls (the scene on screen first, the
// next one when the current is under way), whole, into memory, so every seek is instant; its frames are all keyframes
// (tools/film/prepare.sh). A scene that is no longer near the screen (a jump to the deals below the film, or the
// visitor has read on) is let go: its download is dropped or its clip released, and it loads again if the visitor comes
// back. Each animation frame eases the shown frame towards the scroll position and asks for at most one seek at a time;
// nothing runs while no clip is on screen or the film is still. Until a clip is ready, or if it fails, the scene's first
// frame dissolves into its last (CSS). Nothing loads on a data-saving or 2G connection, without the cinematic mode
// (film.css), or on a phone that refuses to play video to save power.
//
// It also keeps the film readable: the cinematic mode pins each scene's frame at one screen tall, so if a scene's copy
// does not fit in it (a short or zoomed window, very large text), the film falls back to still mode (data-still), where
// every frame grows to its copy.

export type EngineClip = { fps: number; frames: number; wide: string; tall: string };

type Scene = {
  el: HTMLElement;
  media: HTMLElement;
  video: HTMLVideoElement;
  clip: EngineClip;
  /** 0 waiting, 1 loading, 2 ready, 3 failed (the dissolve stays). */
  state: number;
  shown: number;
  frame: number;
  seekAt: number;
  visible: boolean;
  url?: string;
  /** The current load: its download and its video listeners. */
  job?: AbortController;
};

type Connection = { saveData?: boolean; effectiveType?: string };

/** The cinematic mode's media condition (the same as film.css). */
const CINEMATIC = "(prefers-reduced-motion: no-preference) and (min-height: 500px)";

export function FilmEngine({ clips, tallQuery }: { clips: (EngineClip | null)[]; tallQuery: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  // The clips as text: a server refresh of the page (after a watch or a sign-in) hands over an equal list, which must
  // not drop the clips already in memory.
  const sig = clips.map((c) => (c ? `${c.wide}|${c.tall}|${c.frames}|${c.fps}` : "")).join(",");

  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>(".od-film");
    if (!root || !document.documentElement.hasAttribute("data-motion") || !CSS.supports("animation-timeline: view()")) return;
    const cinematic = window.matchMedia(CINEMATIC);
    const tallMq = window.matchMedia(tallQuery);
    const conn = (navigator as Navigator & { connection?: Connection }).connection;
    const lowData = !!conn?.saveData || /2g/.test(conn?.effectiveType ?? "");

    // Does every scene's copy fit in its pinned frame? (Without the cinematic mode a frame grows to its copy: it fits.)
    const fits = () => {
      for (const frame of root.querySelectorAll<HTMLElement>(":scope > .od-film__scene > .od-film__frame")) {
        const copy = frame.querySelector<HTMLElement>(":scope > .od-film__copy");
        if (copy && copy.offsetHeight > frame.clientHeight + 1) return false;
      }
      return true;
    };

    const start = (tall: boolean) => {
      const scenes: Scene[] = [];
      root.querySelectorAll<HTMLElement>(":scope > .od-film__scene").forEach((el, i) => {
        const clip = clips[i];
        const media = el.querySelector<HTMLElement>(".od-film__media");
        const video = el.querySelector("video");
        if (clip && media && video) scenes.push({ el, media, video, clip, state: 0, shown: 0, frame: -1, seekAt: 0, visible: false });
      });
      if (!scenes.length) return () => {};

      let raf = 0;
      let last = 0;
      let scrolled = window.scrollY > 0;
      let checkLoads = scrolled;
      let fast = false;
      let lastY = window.scrollY;
      let lastT = performance.now();
      let settle = 0;
      // A phone that refuses to play even a muted video (power saving, too hot): the stills stay, nothing more loads.
      let blocked = false;

      const progress = (s: Scene) => {
        const r = s.el.getBoundingClientRect();
        const span = r.height - window.innerHeight;
        return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      };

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
            v.addEventListener(
              "seeked",
              () => {
                s.seekAt = 0;
                // The clip now shows the frame for the scroll position: it fades in over the stills (film.css).
                if (s.state === 2 && !s.media.hasAttribute("data-ready")) s.media.setAttribute("data-ready", "");
                kick();
              },
              on,
            );
            v.addEventListener(
              "loadeddata",
              () => {
                // Some browsers draw no frame of a video that has never played: play it for an instant.
                const ready = () => {
                  v.pause();
                  if (job.signal.aborted) return;
                  s.state = 2;
                  // Straight to where the visitor is, not from the first frame up.
                  s.shown = progress(s) * (s.clip.frames - 1);
                  s.frame = -1;
                  checkLoads = true;
                  kick();
                };
                const fail = (e: unknown) => {
                  if (job.signal.aborted) return;
                  if (e instanceof DOMException && e.name === "NotAllowedError") {
                    blocked = true;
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

      const tick = (now: number) => {
        raf = 0;
        if (checkLoads) loads();
        const dt = last ? Math.min(100, now - last) : 16.7;
        last = now;
        const k = 1 - Math.pow(0.8, dt / 16.7);
        let busy = false;
        for (const s of scenes) {
          if (!s.visible || s.state !== 2) continue;
          const target = progress(s) * (s.clip.frames - 1);
          s.shown += (target - s.shown) * k;
          if (Math.abs(target - s.shown) < 0.05) s.shown = target;
          else busy = true;
          // One seek at a time (a stuck one is given up after half a second).
          if (s.seekAt && now - s.seekAt > 500) s.seekAt = 0;
          const f = Math.round(s.shown);
          if (!s.seekAt && f !== s.frame) {
            s.frame = f;
            s.seekAt = now;
            s.video.currentTime = (f + 0.5) / s.clip.fps;
          }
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
      if (!root.hasAttribute("data-still") && cinematic.matches && !fits()) root.setAttribute("data-still", "");
      const want = cinematic.matches && !root.hasAttribute("data-still") && !lowData;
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
  }, [sig, tallQuery]);

  return <span ref={ref} hidden />;
}
