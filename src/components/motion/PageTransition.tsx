import { ViewTransition, type ReactNode } from "react";

/**
 * `transitionTypes={BAR_NAVIGATION}` on the links of the site's own bars (the header, its menu, the phone's tab bar):
 * their pages swap at once, like an app's tabs. During a transition the bars are drawn above the moving page, and the
 * browser then takes no taps on them; a visitor tapping one tab after another must not wait out an animation for the
 * second tap (only the frame or two in which the browser captures the page still takes none). React can drop the type
 * when the navigation suspends, so the tap also marks the page (src/instrumentation-client.ts).
 */
export const BAR_NAVIGATION = ["od-bar"];

/**
 * `<PageTransition>{children}</PageTransition>` in a template.tsx: on a navigation between our pages the old page fades
 * and lifts away while the new one rises in; the header and the phone's tab bar stay put (motion.css). Opacity and
 * movement only (no blur over a full-screen snapshot), so it stays smooth on phones. Browsers without view
 * transitions, reduced motion and the bars' own links (BAR_NAVIGATION) simply swap the page.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ "od-bar": "none", default: "od-page-in" }}
      exit={{ "od-bar": "none", default: "od-page-out" }}
      default="none"
    >
      {/* One box for the whole page, so a transition captures one picture of it, not one per section. */}
      <div>{children}</div>
    </ViewTransition>
  );
}
