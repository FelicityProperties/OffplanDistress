import { PageTransition } from "@/components/motion/PageTransition";

// Every page of the site changes with a short transition (the old page lifts away, the new one rises in; the header
// stays). Browsers without view transitions, and reduced motion, simply swap the page.
export default function SiteTemplate({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
