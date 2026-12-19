"use client";

import { useEffect } from "react";

/** Tells the motion runtime that React has hydrated, so the mouse effects may now write to the page. */
export function MotionHydrated() {
  useEffect(() => {
    (window as Window & { __odHydrated?: boolean }).__odHydrated = true;
  }, []);
  return null;
}
