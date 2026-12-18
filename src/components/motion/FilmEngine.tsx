"use client";

import { useEffect, useRef } from "react";

// Plays ScrollFilm's clips with the scroll. A clip loads only once the visitor scrolls (the scene on screen first, the
// next one when the current is under way), whole, into memory, so every seek is instant; its frames are all keyframes
// (tools/film/prepare.sh). A scene that is no longer near the screen (a jump to the deals below the film) is not
// loaded, and its download, if one is under way, is dropped. Each animation frame eases the shown frame towards the
// scroll position and asks for at most one seek at a time; nothing runs while no clip is on screen or the film is
// still. Until a clip is ready, or if it fails, the scene's first frame dissolves into its last (CSS). Nothing loads on
// a data-saving or 2G connection, on a screen under 500px tall, or without the cinematic mode (film.css).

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
  ctrl?: AbortController;
};

type Connection = { saveData?: boolean; effectiveType?: string };

export function FilmEngine({ clips, tallQuery }: { clips: (EngineClip | null)[]; tallQuery: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  // The clips as text: a server refresh of the page (after a watch or a sign-in) hands over an equal list, which must
  // not drop the clips already in memory.
  const sig = clips.map((c) => (c ? `${c.wide}|${c.tall}|${c.frames}|${c.fps}` : "")).join(",");

  useEffect(() => {
    const root = ref.current?.closest(".od-film");
    const conn = (navigator as Navigator & { connection?: Connection }).connection;
    if (
      !root ||
      !document.documentElement.hasAttribute("data-motion") ||
      !CSS.supports("animation-timeline: view()") ||
      !window.matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 500px)").matches ||
      conn?.saveData ||
      /2g/.test(conn?.effectiveType ?? "")
    )
      return;
    const tall = window.matchMedia(tallQuery).matches;
    const scenes: Scene[] = [];
    root.querySelectorAll<HTMLElement>(":scope > .od-film__scene").forEach((el, i) => {
      const clip = clips[i];
      const media = el.querySelector<HTMLElement>(".od-film__media");
      const video = el.querySelector("video");
      if (clip && media && video) scenes.push({ el, media, video, clip, state: 0, shown: 0, frame: -1, seekAt: 0, visible: false });
    });
    if (!scenes.length) return;

    let alive = true;
    let raf = 0;
    let last = 0;
    let scrolled = window.scrollY > 0;
    let checkLoads = scrolled;
    let fast = false;
    let lastY = window.scrollY;
    let lastT = performance.now();
    let settle = 0;

    const progress = (s: Scene) => {
      const r = s.el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      return span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
    };

    // A scene is worth loading while at least half a screen of it is still to come and it starts within a screen and a
    // half; a download under way is dropped once the scene is well out of reach.
    const wanted = (s: Scene) => {
      const r = s.el.getBoundingClientRect();
      return r.bottom > window.innerHeight * 0.5 && r.top < window.innerHeight * 1.5;
    };
    const gone = (s: Scene) => {
      const r = s.el.getBoundingClientRect();
      return r.bottom < -window.innerHeight * 0.5 || r.top > window.innerHeight * 2.5;
    };

    const load = (s: Scene) => {
      s.state = 1;
      s.ctrl = new AbortController();
      fetch(tall ? s.clip.tall : s.clip.wide, { signal: s.ctrl.signal })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.blob();
        })
        .then((blob) => {
          if (!alive) return;
          s.ctrl = undefined;
          const v = s.video;
          s.url = URL.createObjectURL(blob);
          v.muted = true;
          v.addEventListener("seeked", () => {
            s.seekAt = 0;
            kick();
          });
          v.addEventListener(
            "loadeddata",
            () => {
              // Some browsers draw no frame of a video that has never played: play it for an instant. Where even a
              // muted video may not play (a phone's power saving), the dissolve stays.
              const ready = () => {
                v.pause();
                if (!alive) return;
                s.state = 2;
                s.frame = -1;
                s.media.setAttribute("data-ready", "");
                checkLoads = true;
                kick();
              };
              const fail = () => {
                s.state = 3;
                checkLoads = true;
                kick();
              };
              const p = v.play();
              if (p) p.then(ready, fail);
              else ready();
            },
            { once: true },
          );
          v.addEventListener("error", () => (s.state = 3), { once: true });
          v.src = s.url;
          v.load();
        })
        .catch(() => {
          // Dropped because the visitor moved away: it may load again later.
          s.state = s.ctrl?.signal.aborted ? 0 : 3;
          s.ctrl = undefined;
          checkLoads = true;
          kick();
        });
    };

    // The scene on screen loads first; the next one once the current is under way. One download at a time.
    const loads = () => {
      checkLoads = false;
      for (const s of scenes) if (s.state === 1 && s.ctrl && gone(s)) s.ctrl.abort();
      // Nothing starts while the page flies past (a jump to the deals): the settled position decides.
      if (!scrolled || fast || scenes.some((s) => s.state === 1)) return;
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
      if (!raf && alive) raf = requestAnimationFrame(tick);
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
      window.clearTimeout(settle);
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      for (const s of scenes) {
        s.ctrl?.abort();
        s.media.removeAttribute("data-ready");
        if (!s.url) continue;
        s.video.removeAttribute("src");
        s.video.load();
        URL.revokeObjectURL(s.url);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sig` stands for `clips`
  }, [sig, tallQuery]);

  return <span ref={ref} hidden />;
}
