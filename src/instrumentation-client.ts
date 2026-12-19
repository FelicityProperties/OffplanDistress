// Runs once in the browser before hydration (Next 16 instrumentation-client convention).

// 1. Chrome's install offer, kept for the install card (src/lib/install-prompt.ts reads window.__odInstallEvent), which
//    may mount after the event has fired. preventDefault also stops Chrome's own mini-infobar, which would sit on top
//    of the tab bar.
try {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    (window as Window & { __odInstallEvent?: Event }).__odInstallEvent = e;
    window.dispatchEvent(new Event("od:installable"));
  });
} catch {}

// 2. The site's own bars (the header, its menu sheet, the bell's list and the phone's tab bar; data-bar-nav marks the
//    panels rendered outside the header): a click on one marks the page, html[data-od-bar], until the view transition
//    of the navigation it starts is over, so that page swaps at once with the bars left live (motion.css). Their links
//    also pass transitionTypes (BAR_NAVIGATION), but React can drop those when the navigation suspends. The click's
//    transition is the first one to start after it: document.startViewTransition is wrapped here, before React runs,
//    to see each one start (a page fade still running at the click is not the click's). Any other click clears the
//    mark, except one on <html>: while a transition runs every tap lands there, and it never navigates. A bar click
//    whose transition has not started within 5 s also clears it, unless its navigation has begun (a slow network) or
//    waits for a server action (Log out, the bell's items: data-bar-await); then after 30 s.
let navigations = 0;
try {
  const root = document.documentElement;
  const BAR = ":is([data-app-header], [data-tabbar], [data-bar-nav]) :is(a[href], button, [role=menuitem])";
  const AWAITS = "[data-bar-await], form button:not([type=button], [type=reset])";
  type Transition = { finished: Promise<unknown> };
  let claim: ((t: Transition) => void) | null = null;
  const proto = Document.prototype as unknown as { startViewTransition?: (this: Document, ...args: unknown[]) => Transition };
  const start = proto.startViewTransition;
  if (typeof start === "function") {
    proto.startViewTransition = function (...args) {
      const t = start.apply(this, args);
      claim?.(t);
      return t;
    };
  }
  let seq = 0;
  let current = 0;
  const clear = (id: number) => {
    if (current !== id) return;
    current = 0;
    claim = null;
    delete root.dataset.odBar;
  };
  document.addEventListener(
    "click",
    (e) => {
      if (e.target === root) return;
      const id = ++seq;
      current = id;
      claim = null;
      delete root.dataset.odBar;
      // ⌘/ctrl/shift-click opens another tab or window: this page does not change.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return clear(id);
      if (!(e.target instanceof Element) || !e.target.closest(BAR)) return clear(id);
      root.dataset.odBar = "";
      const started = navigations;
      const awaits = !!e.target.closest(AWAITS);
      let own = false;
      claim = (t) => {
        claim = null;
        own = true;
        const done = () => clear(id);
        t.finished.then(done, done);
      };
      setTimeout(() => {
        if (current !== id || own) return;
        if (navigations === started && !awaits) return clear(id);
        setTimeout(() => {
          if (!own) clear(id);
        }, 25000);
      }, 5000);
    },
    true,
  );
} catch {}

// 3. App Router navigations, for the progress bar (src/components/app/NavProgress.tsx). Not called for a full page
//    load or router.refresh().
export function onRouterTransitionStart(url: string, navigationType: "push" | "replace" | "traverse") {
  navigations++;
  window.dispatchEvent(new CustomEvent("od:navstart", { detail: { url, navigationType } }));
}
