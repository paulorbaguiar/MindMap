// Motion helpers: one place for the app's M3 Expressive motion rules.
// Spatial changes (things that move or grow) use springs that settle slightly
// past the target; effects (fades, color) use the standard ease, with no overshoot.
import { useEffect, useRef, useState } from "react";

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

// ---------------------------------------------------------------- screen changes

/** The element last pressed, so a screen change can grow out of it. */
let lastPressed: Element | null = null;
let pressedAt = 0;
if (typeof window !== "undefined")
  window.addEventListener(
    "pointerdown",
    (e) => {
      lastPressed = e.target as Element;
      pressedAt = performance.now();
    },
    true,
  );

const nextFrame = () => new Promise<void>((r) => window.setTimeout(r, 16));

/**
 * Change screens as one motion (View Transitions): the old screen sinks away,
 * the new one rises in, and if the change started from something marked
 * `data-morph` (a map chip), that thing flies into `target` on the new screen
 * (the map's main bubble). `update` must change the DOM synchronously.
 */
export function navTransition(update: () => void, target = ".mind-node.root") {
  const d = document as unknown as { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> } };
  if (!d.startViewTransition || reducedMotion()) return update();
  const fresh = performance.now() - pressedAt < 2000;
  const src = fresh ? ((lastPressed?.closest("[data-morph]") as HTMLElement | null) ?? null) : null;
  lastPressed = null;
  const html = document.documentElement;
  html.classList.add("vt-nav");
  if (src) src.style.viewTransitionName = "hero";
  let dest: HTMLElement | null = null;
  const vt = d.startViewTransition(async () => {
    update();
    if (src) src.style.viewTransitionName = "";
    if (!src) return;
    // wait (briefly) for the target to be laid out and visible
    for (let i = 0; i < 20; i++) {
      const el = document.querySelector(target) as HTMLElement | null;
      const box = el?.getBoundingClientRect();
      const shown = el && box && box.width > 0 && getComputedStyle(el.closest(".react-flow__node") ?? el).visibility !== "hidden";
      if (shown) {
        dest = el;
        break;
      }
      await nextFrame();
    }
    if (dest) dest.style.viewTransitionName = "hero";
  });
  vt.ready.catch(() => {});
  vt.finished
    .catch(() => {})
    .finally(() => {
      html.classList.remove("vt-nav");
      if (dest) dest.style.viewTransitionName = "";
    });
}

// ---------------------------------------------------------------- lists

/**
 * Keep removed list items around for a moment so they can animate out.
 * Returns every item to draw, the leaving ones flagged, each in its old place.
 */
export function useListPresence<T>(items: T[], key: (t: T) => string, ms: number = DUR.default) {
  const prev = useRef<T[]>(items);
  const ghosts = useRef(new Map<string, { item: T; index: number; until: number }>());
  const [, tick] = useState(0);
  const now = performance.now();
  if (prev.current !== items) {
    const keep = new Set(items.map(key));
    prev.current.forEach((it, index) => {
      const k = key(it);
      if (!keep.has(k) && !ghosts.current.has(k) && !reducedMotion()) ghosts.current.set(k, { item: it, index, until: now + ms });
    });
    for (const k of keep) ghosts.current.delete(k);
    prev.current = items;
  }
  for (const [k, g] of ghosts.current) if (g.until <= now) ghosts.current.delete(k);
  useEffect(() => {
    if (!ghosts.current.size) return;
    const t = window.setTimeout(() => tick((x) => x + 1), ms + 20);
    return () => window.clearTimeout(t);
  });
  const out: { item: T; leaving: boolean }[] = items.map((item) => ({ item, leaving: false }));
  [...ghosts.current.values()]
    .sort((a, b) => a.index - b.index)
    .forEach((g) => out.splice(Math.min(g.index, out.length), 0, { item: g.item, leaving: true }));
  return out;
}

// ---------------------------------------------------------------- ripples

const RIPPLE = ".fab, .fab-extended, .side-nav button, .toolbar-float button, .theme-switch button, .cat-chip, .seg button";

/** M3 press ripples: a soft circle spreads from where you pressed. */
if (typeof window !== "undefined")
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (reducedMotion() || e.button !== 0) return;
      const el = (e.target as Element).closest?.(RIPPLE) as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const size = Math.hypot(r.width, r.height) * 2;
      const dot = document.createElement("span");
      dot.className = "ripple";
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      el.appendChild(dot);
      dot.addEventListener("animationend", () => dot.remove());
    },
    true,
  );
