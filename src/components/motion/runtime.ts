/**
 * The motion runtime: a small script inlined in <head> by MotionScript (src/app/layout.tsx). It runs before the page
 * is painted and before React hydrates, needs no bundle, and never changes an attribute of an element React rendered
 * (React would report a hydration mismatch), so:
 *
 * - It sets html[data-motion] when motion is allowed (no prefers-reduced-motion, a browser with IntersectionObserver
 *   and Web Animations): "sda" with CSS scroll-driven animations, else "on". CSS gates the scroll-linked effects (the
 *   header's glass, the progress line) and the film's cinematic mode on it.
 * - Reveals: every [data-reveal] element is watched. One that is already on screen when the page loads is left alone
 *   (it was seen). One below the fold gets its "from" state from a paused Web Animation (no CSS hides anything: without
 *   JS, in print and under reduced motion everything shows) and plays it when it enters. Elements added later (a client
 *   navigation, a result rendered after a form) start hidden and play as soon as they are on screen. When an animation
 *   ends it is cancelled, so the element is left with its own styles (hover effects keep working).
 * - Only transform-type properties (translate, scale), opacity and clip-path move: no filter, nothing that lays out,
 *   so every reveal stays on the compositor, which is what keeps them smooth on phones.
 * - Pointer effects (data-spotlight, data-tilt) on mouse and trackpad only, once React has hydrated (window.__odHydrated,
 *   set by MotionHydrated): they write --mx/--my/--px/--py on the element.
 * - Without CSS scroll timelines (Firefox), it scrubs the scroll-progress line itself.
 *
 * data-reveal values: rise (default), fade, scale, card, clip, mask, lines (a SplitText heading: its words slide up
 * behind their line's mask, line by line), stagger (the element's children cascade, in reading order and diagonally
 * across a grid). Optional: data-reveal-delay (ms), data-reveal-step (ms between staggered items), data-reveal-duration
 * (ms), data-reveal-fx (the effect of a stagger's children), data-reveal-cap (the most steps a stagger waits).
 *
 * Keep the function self-contained (no outer references): it is serialised with Function.prototype.toString.
 */
function motionRuntime() {
  var w = window;
  var d = document;
  var de = d.documentElement;
  try {
    if (!("IntersectionObserver" in w) || !("animate" in de) || !w.matchMedia) return;
    var reduce = w.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;
    var sda = !!(w.CSS && CSS.supports && CSS.supports("animation-timeline: scroll()"));
    de.setAttribute("data-motion", sda ? "sda" : "on");

    var EASE = "cubic-bezier(.16,1,.3,1)";
    // Phones travel a little less far: the same feel on a smaller screen.
    var small = w.matchMedia("(max-width: 767.98px)").matches;
    var far = small ? "22px" : "30px";
    type Fx = Keyframe[];
    var fxOf = function (name: string): Fx {
      switch (name) {
        case "fade":
          return [{ opacity: 0 }, { opacity: 1 }];
        case "scale":
          return [
            { opacity: 0, scale: ".94" },
            { opacity: 1, scale: "1" },
          ];
        case "card":
          return [
            { opacity: 0, translate: small ? "0 28px" : "0 44px", scale: ".965" },
            { opacity: 1, translate: "0 0", scale: "1" },
          ];
        case "clip":
          return [
            { clipPath: "inset(100% 0 0 0)", translate: "0 28px" },
            { clipPath: "inset(0 0 0 0)", translate: "0 0" },
          ];
        case "mask":
          return [
            { clipPath: "inset(-.3em -.3em 100% -.3em)", translate: "0 100%" },
            { clipPath: "inset(-.3em -.3em -.4em -.3em)", translate: "0 0" },
          ];
        case "word":
          // A word span is inline (motion.css), so a phrase can be found in the page while it waits to appear; play()
          // makes it a box that can move, for as long as it moves (wordMoving).
          return [
            { opacity: 0, translate: "0 112%" },
            { opacity: 1, translate: "0 0" },
          ];
        case "draw":
          return [{ scale: "0 1" }, { scale: "1 1" }];
        default:
          return [
            { opacity: 0, translate: "0 " + far },
            { opacity: 1, translate: "0 0" },
          ];
      }
    };
    var wordMoving: Keyframe[] = [
      { display: "inline-block", opacity: 0, translate: "0 112%" },
      { display: "inline-block", opacity: 1, translate: "0 0" },
    ];
    var num = function (el: Element, attr: string, fallback: number) {
      var v = parseFloat(el.getAttribute(attr) || "");
      return isNaN(v) ? fallback : v;
    };

    type Target = { el: HTMLElement; fx: string; order: number };
    type Pending = { targets: Target[]; anims: Animation[]; kind: string };

    // What moves when an element is revealed, and in which order.
    var targetsOf = function (el: HTMLElement, kind: string): Target[] {
      var list: Target[] = [];
      var add = function (nodes: ArrayLike<Element>, fx: string) {
        for (var i = 0; i < nodes.length; i++) list.push({ el: nodes[i] as HTMLElement, fx: fx, order: i });
      };
      if (kind === "stagger") {
        // children with a reveal of their own play it themselves
        var kids: Element[] = [];
        for (var c = 0; c < el.children.length; c++) if (!el.children[c].hasAttribute("data-reveal")) kids.push(el.children[c]);
        add(kids, el.getAttribute("data-reveal-fx") || "rise");
      } else if (kind === "lines") add(el.querySelectorAll("[data-word] > span"), "word");
      else list.push({ el: el, fx: kind, order: 0 });
      return list;
    };

    var pending = new Map<Element, Pending>();
    var fresh = new Set<Element>();
    var known = new WeakSet<Element>();

    // The hidden state: each target's animation, created paused at its start.
    var prepare = function (el: HTMLElement) {
      var kind = el.getAttribute("data-reveal") || "rise";
      var targets = targetsOf(el, kind);
      var dur = num(el, "data-reveal-duration", kind === "lines" ? 1100 : small ? 850 : 1000);
      var anims: Animation[] = [];
      for (var i = 0; i < targets.length; i++) {
        var t = targets[i];
        var a = t.el.animate(fxOf(t.fx), { duration: dur, easing: EASE, fill: "both" });
        a.pause();
        anims.push(a);
      }
      pending.set(el, { targets: targets, anims: anims, kind: kind });
    };

    // Reading order for a stagger: rows top to bottom, and across each row from the start side, so a grid cascades
    // diagonally. Lines: every word of a line moves together.
    var orderOf = function (p: Pending): number[] {
      var ts = p.targets;
      var out: number[] = [];
      var i;
      if (p.kind === "stagger" || p.kind === "lines") {
        var rects = [];
        for (i = 0; i < ts.length; i++) rects.push(ts[i].el.getBoundingClientRect());
        var rows: number[] = [];
        for (i = 0; i < rects.length; i++) {
          var top = Math.round(rects[i].top);
          var r = -1;
          for (var k = 0; k < rows.length; k++) if (Math.abs(rows[k] - top) < 8) r = k;
          if (r < 0) {
            rows.push(top);
            r = rows.length - 1;
          }
          out.push(r);
        }
        if (p.kind === "stagger") {
          // add the column: the item's place in its row, counted from the start side
          var seen: number[] = [];
          for (i = 0; i < ts.length; i++) {
            var row = out[i];
            seen[row] = (seen[row] || 0) + 1;
            out[i] = row + (seen[row] - 1);
          }
        }
        return out;
      }
      for (i = 0; i < ts.length; i++) out.push(ts[i].order);
      return out;
    };

    var play = function (el: Element) {
      var p = pending.get(el);
      if (!p) return;
      pending.delete(el);
      var base = num(el, "data-reveal-delay", 0);
      var step = num(el, "data-reveal-step", p.kind === "lines" ? 110 : 80);
      var order = orderOf(p);
      var cap = num(el, "data-reveal-cap", 8);
      for (var i = 0; i < p.anims.length; i++) {
        var a = p.anims[i];
        var effect = a.effect as KeyframeEffect | null;
        if (effect) {
          if (p.targets[i].fx === "word") effect.setKeyframes(wordMoving);
          effect.updateTiming({ delay: base + Math.min(order[i], cap) * step });
        }
        a.play();
        a.finished.then(
          (function (x: Animation) {
            return function () {
              x.cancel();
            };
          })(a),
          function () {},
        );
      }
    };

    // Shows a pending element as it is (its animations dropped).
    var reveal = function (el: Element) {
      var p = pending.get(el);
      if (!p) return;
      pending.delete(el);
      io.unobserve(el);
      for (var i = 0; i < p.anims.length; i++) p.anims[i].cancel();
    };
    var showAll = function () {
      pending.forEach(function (_p, el) {
        reveal(el);
      });
    };

    // Plays an element when it enters the screen (its bottom 7% excepted).
    var io = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          var el = e.target as HTMLElement;
          if (fresh.has(el)) {
            // In the page as it loaded: on screen (or above it), it has been seen and stays as it is; further down, it
            // waits until it comes close.
            fresh.delete(el);
            io.unobserve(el);
            if (e.boundingClientRect.top >= w.innerHeight) wait(el);
            continue;
          }
          if (e.isIntersecting) {
            io.unobserve(el);
            play(el);
          }
        }
      },
      { rootMargin: "0px 0px -7% 0px" },
    );
    // An element is hidden (its paused animation made) only once it is within a screen of arriving, so few are at a
    // time: each one waiting to play is a layer of its own for the compositor.
    var waiting = new Set<Element>();
    var near = new IntersectionObserver(
      function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (!e.isIntersecting) continue;
          var el = e.target as HTMLElement;
          near.unobserve(el);
          waiting.delete(el);
          // Already on screen (a jump down the page): it shows as it is.
          if (e.boundingClientRect.top < w.innerHeight) continue;
          prepare(el);
          io.observe(el);
        }
      },
      { rootMargin: "0px 0px 100% 0px" },
    );
    var wait = function (el: Element) {
      waiting.add(el);
      near.observe(el);
    };

    var off = false;
    var add = function (el: HTMLElement, dynamic: HTMLElement[] | null) {
      if (off || known.has(el)) return;
      known.add(el);
      if (dynamic) dynamic.push(el);
      else {
        fresh.add(el);
        io.observe(el);
      }
    };
    var scan = function (node: Node, dynamic: HTMLElement[] | null) {
      if (node.nodeType !== 1) return;
      var el = node as HTMLElement;
      if (el.hasAttribute("data-reveal")) add(el, dynamic);
      if (!el.firstElementChild) return;
      var list = el.querySelectorAll("[data-reveal]");
      for (var i = 0; i < list.length; i++) add(list[i] as HTMLElement, dynamic);
    };
    // A page that was left takes its waiting elements with it.
    var sweep = function () {
      pending.forEach(function (_p, el) {
        if (!el.isConnected) reveal(el);
      });
      waiting.forEach(function (el) {
        if (el.isConnected) return;
        near.unobserve(el);
        waiting.delete(el);
      });
    };
    var mo = new MutationObserver(function (records) {
      // Added after the page loaded (a client navigation, a result rendered after a form): what is on screen, or close,
      // starts hidden and plays as soon as it is on screen; the rest waits until it comes close.
      var dynamic: HTMLElement[] | null = d.readyState !== "loading" ? [] : null;
      var removed = false;
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) scan(added[j], dynamic);
        if (records[i].removedNodes.length) removed = true;
      }
      if (removed && (pending.size || waiting.size)) sweep();
      if (!dynamic || !dynamic.length) return;
      // Every position first, then every change (one layout).
      var tops: number[] = [];
      for (i = 0; i < dynamic.length; i++) tops.push(dynamic[i].getBoundingClientRect().top);
      for (i = 0; i < dynamic.length; i++) {
        if (tops[i] < w.innerHeight * 2) {
          prepare(dynamic[i]);
          io.observe(dynamic[i]);
        } else wait(dynamic[i]);
      }
    });
    mo.observe(de, { childList: true, subtree: true });

    // Keyboard focus on something still waiting to appear shows it at once (it may sit low on the screen, where
    // nothing plays yet, and focus does not scroll to what is already on screen).
    d.addEventListener("focusin", function (e) {
      if (!pending.size) return;
      var t = e.target as Node;
      pending.forEach(function (_p, el) {
        if (el.contains(t)) reveal(el);
      });
    });

    // At the very end of the page, whatever is on screen plays (it may never reach the line above the bottom edge).
    var endQueued = 0;
    var atEnd = function () {
      endQueued = 0;
      if (!pending.size || w.scrollY + w.innerHeight < de.scrollHeight - 4) return;
      pending.forEach(function (_p, el) {
        if (el.getBoundingClientRect().top < w.innerHeight) {
          io.unobserve(el);
          play(el);
        }
      });
    };
    w.addEventListener(
      "scroll",
      function () {
        if (!endQueued && pending.size) endQueued = requestAnimationFrame(atEnd);
      },
      { passive: true },
    );

    w.addEventListener("beforeprint", showAll);
    // Reduced motion turned on while the site is open: everything shows, and from now on nothing moves (the CSS effects
    // and the film's cinematic mode go with html[data-motion]).
    var stop = function () {
      if (!reduce.matches || off) return;
      off = true;
      showAll();
      io.disconnect();
      near.disconnect();
      waiting.clear();
      mo.disconnect();
      de.removeAttribute("data-motion");
    };
    if (reduce.addEventListener) reduce.addEventListener("change", stop);

    // Pointer effects: mouse and trackpad only, after hydration.
    if (w.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      var cur: HTMLElement | null = null;
      var last: PointerEvent | null = null;
      var frame = 0;
      var clear = function (el: HTMLElement) {
        var s = el.style;
        s.removeProperty("--mx");
        s.removeProperty("--my");
        s.removeProperty("--px");
        s.removeProperty("--py");
      };
      var tick = function () {
        frame = 0;
        var e = last;
        if (!e) return;
        var t = e.target as Element | null;
        var el = t && t.closest ? (t.closest("[data-spotlight],[data-tilt]") as HTMLElement | null) : null;
        if (cur && cur !== el) clear(cur);
        cur = el;
        if (!el) return;
        var r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var x = (e.clientX - r.left) / r.width;
        var y = (e.clientY - r.top) / r.height;
        var s = el.style;
        s.setProperty("--mx", (x * 100).toFixed(1) + "%");
        s.setProperty("--my", (y * 100).toFixed(1) + "%");
        s.setProperty("--px", (x - 0.5).toFixed(3));
        s.setProperty("--py", (y - 0.5).toFixed(3));
      };
      d.addEventListener(
        "pointermove",
        function (e) {
          if (!(w as unknown as { __odHydrated?: boolean }).__odHydrated || e.pointerType === "touch") return;
          last = e;
          if (!frame) frame = requestAnimationFrame(tick);
        },
        { passive: true },
      );
      d.addEventListener("pointerout", function (e) {
        if (!e.relatedTarget && cur) {
          clear(cur);
          cur = null;
        }
      });
    }

    // Without CSS scroll timelines, the progress line is scrubbed here (a paused animation, no attribute changes).
    if (!sda) {
      var bar: Animation | null = null;
      var queued = 0;
      var update = function () {
        queued = 0;
        var t = bar && (bar.effect as KeyframeEffect | null);
        var a = bar;
        if (!a || !t || !t.target || !t.target.isConnected) {
          var node = d.getElementById("od-progress");
          if (!node) return;
          a = bar = node.animate([{ scale: "0 1" }, { scale: "1 1" }], { duration: 1000, fill: "both" });
          a.pause();
        }
        var max = de.scrollHeight - w.innerHeight;
        a.currentTime = max > 0 ? Math.min(1, Math.max(0, w.scrollY / max)) * 1000 : 0;
      };
      w.addEventListener(
        "scroll",
        function () {
          if (!queued) queued = requestAnimationFrame(update);
        },
        { passive: true },
      );
    }
  } catch {
    // Motion is decoration: if anything fails, the page stays as rendered.
  }
}

/** The runtime as the text of an inline script. */
export const MOTION_RUNTIME = `(${motionRuntime.toString()})();`;
