import { MOTION_RUNTIME } from "./runtime";

/** The motion runtime, inlined in <head> (root layout): it runs before the first paint and before hydration. */
export function MotionScript() {
  return <script id="od-motion" dangerouslySetInnerHTML={{ __html: MOTION_RUNTIME }} />;
}
