/**
 * The thin gold line along the header's bottom edge that fills as the page is read. It lives in the header, so it hides
 * with it on phones. CSS-driven (motion.css; the runtime scrubs it where scroll timelines are missing), decorative.
 */
export function ScrollProgress() {
  return <div id="od-progress" className="od-progress" aria-hidden="true" />;
}
