// Motion helpers: one place for the app's M3 Expressive motion rules.
// Spatial changes (things that move or grow) use springs that settle slightly
// past the target; effects (fades, color) use the standard ease, with no overshoot.
import { useEffect, useState } from "react";

const rmq = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
export const reducedMotion = () => !!rmq?.matches;

/** Durations in ms, in step with the CSS tokens --dur-* in styles.css. */
export const DUR = { exit: 160, fast: 220, default: 380, slow: 520 } as const;

/** A light spring: a quick rise with a small overshoot that settles (≈ M3 "spatial default"). */
export function spring(t: number) {
  if (t >= 1) return 1;
  const c = 1.15; // overshoot amount
  const x = t - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/**
 * Keep something mounted while it animates out.
 * Returns whether to render it and whether it is currently leaving.
 */
export function usePresence(open: boolean, ms: number = DUR.exit) {
  const [mounted, setMounted] = useState(open);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      setLeaving(false);
      return;
    }
    if (!mounted) return;
    if (reducedMotion()) {
      setMounted(false);
      return;
    }
    setLeaving(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setLeaving(false);
    }, ms);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return { mounted: open || mounted, leaving: !open && leaving };
}

type VT = { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

/**
 * Run a DOM-changing update as a circular reveal growing from (x, y),
 * where the View Transitions API exists; otherwise just run it.
 */
export function revealFrom(x: number, y: number, update: () => void) {
  const d = document as unknown as VT;
  if (!d.startViewTransition || reducedMotion()) return update();
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = d.startViewTransition(update);
  vt.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: DUR.slow, easing: "cubic-bezier(0.2, 0, 0, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {});
}
