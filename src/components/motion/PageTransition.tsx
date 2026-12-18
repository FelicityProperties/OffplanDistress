import { ViewTransition, type ReactNode } from "react";

/**
 * `<PageTransition>{children}</PageTransition>` in a template.tsx: on a navigation between our pages the old page fades
 * and lifts away while the new one rises in; the header and the phone's tab bar stay put (motion.css). Opacity and
 * movement only (no blur over a full-screen snapshot), so it stays smooth on phones. Browsers without view
 * transitions, and reduced motion, simply swap the page.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="od-page-in" exit="od-page-out" default="none">
      {/* One box for the whole page, so a transition captures one picture of it, not one per section. */}
      <div>{children}</div>
    </ViewTransition>
  );
}
