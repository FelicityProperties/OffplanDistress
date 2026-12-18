import type { ElementType, HTMLAttributes } from "react";

// Reveals on entering the screen, played by the inline runtime (runtime.ts). These wrappers only write the attributes:
// any element can carry them itself (data-reveal="rise", data-reveal-delay="120", ...). Content is never hidden by CSS,
// so it shows without JS, in print and under reduced motion.

export type RevealFx = "rise" | "fade" | "scale" | "card" | "clip" | "mask";

type Common = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  /** Milliseconds before it starts. */
  delay?: number;
  /** Milliseconds it lasts (default 1000; 850 on phones). */
  duration?: number;
};

/** `<Reveal fx="scale">…</Reveal>`: the element rises, fades, scales or wipes in when it enters the screen. */
export function Reveal({ as: Tag = "div", fx = "rise", delay, duration, ...rest }: Common & { fx?: RevealFx }) {
  return <Tag data-reveal={fx} data-reveal-delay={delay} data-reveal-duration={duration} {...rest} />;
}

/** `<RevealGroup className="grid …">{cards}</RevealGroup>`: the children cascade in reading order (diagonally in a grid). */
export function RevealGroup({ as: Tag = "div", fx = "rise", step, delay, duration, ...rest }: Common & { fx?: RevealFx; step?: number }) {
  return <Tag data-reveal="stagger" data-reveal-fx={fx} data-reveal-step={step} data-reveal-delay={delay} data-reveal-duration={duration} {...rest} />;
}
