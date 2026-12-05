// Motion helpers: the app's one animation vocabulary, on top of Motion (motion.dev).
// Timings and springs come from the design tokens in src/styles/tokens.css, so
// changing the feel of the whole app means changing numbers there.
//
// Rules: things that move or grow use springs; fades and colors use the
// standard ease; things that leave go fast on the exit ease.
import { animate, animateView, type Transition } from "motion";

const rmq = typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
export const reducedMotion = () => !!rmq?.matches;

// ---------------------------------------------------------------- tokens

let cache: Record<string, string> | null = null;
function token(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  cache ??= {};
  if (!(name in cache)) cache[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  return cache[name];
}
/** A duration token ("380ms" or "0.38s") in seconds, as Motion wants it. */
const secs = (name: string, fallback: number) => {
  const v = token(name, "");
  if (!v) return fallback;
  return v.endsWith("ms") ? parseFloat(v) / 1000 : parseFloat(v);
};
const num = (name: string, fallback: number) => parseFloat(token(name, "")) || fallback;

/** Durations in seconds (tokens --duration-*). */
export const dur = {
  get exit() {
    return secs("--duration-exit", 0.16);
  },
  get fast() {
    return secs("--duration-fast", 0.22);
  },
  get base() {
    return secs("--duration-base", 0.38);
  },
  get slow() {
    return secs("--duration-slow", 0.52);
  },
  get stagger() {
    return secs("--stagger", 0.035);
  },
};

/** Cubic-bezier eases as Motion arrays (tokens --ease-*). */
export const ease = {
  standard: [0.2, 0, 0, 1] as const,
  exit: [0.3, 0, 0.8, 0.15] as const,
  out: [0.16, 1, 0.3, 1] as const,
};

const springOf = (prefix: string, k: number, d: number): Transition => ({
  type: "spring",
  stiffness: num(`--${prefix}-stiffness`, k),
  damping: num(`--${prefix}-damping`, d),
  mass: 1,
});

/** Springs (tokens --spring-*): default for movement, snappy for small controls, gentle for big surfaces. */
export const spring = {
  get default() {
    return springOf("spring", 320, 26);
  },
  get snappy() {
    return springOf("spring-snappy", 520, 30);
  },
  get gentle() {
    return springOf("spring-gentle", 180, 22);
  },
};

/** Fade/color change: the standard ease. */
export const fade = (d = dur.fast): Transition => ({ duration: d, ease: ease.standard });
/** Leaving: fast, on the exit ease. */
export const exit = (d = dur.exit): Transition => ({ duration: d, ease: ease.exit });

// ---------------------------------------------------------------- page-level transitions

type VTDoc = { startViewTransition?: unknown };
const canViewTransition = () => typeof document !== "undefined" && !!(document as VTDoc).startViewTransition && !reducedMotion();

/**
 * Run a DOM-changing update as a circular reveal growing from (x, y)
 * (the theme switch). `update` must change the DOM synchronously.
 */
export function revealFrom(x: number, y: number, update: () => void) {
  if (!canViewTransition()) return update();
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  animateView(update)
    .old({ opacity: [1, 1] }, { duration: dur.slow })
    .new({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: dur.slow, ease: ease.standard });
}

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

/** True while a screen change is running (screens skip their own entrance then). */
export const navigating = () => typeof document !== "undefined" && document.documentElement.classList.contains("vt-nav");

/**
 * Change screens as one motion: the old screen sinks away, the new one rises in,
 * and if the change started from something marked `data-morph` (a map chip),
 * that thing flies into `target` on the new screen (the map's main bubble).
 * `update` must change the DOM synchronously.
 */
export function navTransition(update: () => void, target = ".mind-node.root") {
  if (!canViewTransition()) return update();
  const fresh = performance.now() - pressedAt < 2000;
  const src = fresh ? ((lastPressed?.closest("[data-morph]") as HTMLElement | null) ?? null) : null;
  lastPressed = null;
  const html = document.documentElement;
  html.classList.add("vt-nav");
  const view = animateView(async () => {
    update();
    if (!src) return;
    // wait (briefly) for the target to be laid out and visible
    for (let i = 0; i < 20; i++) {
      const el = document.querySelector(target) as HTMLElement | null;
      const box = el?.getBoundingClientRect();
      const shown = el && box && box.width > 0 && getComputedStyle(el.closest(".react-flow__node") ?? el).visibility !== "hidden";
      if (shown) break;
      await nextFrame();
    }
  });
  view
    .add(".main")
    .old({ opacity: [1, 0], filter: ["blur(0px)", "blur(6px)"], transform: ["scale(1)", "scale(0.96)"] }, { duration: 0.26, ease: ease.exit })
    .new(
      { opacity: [0, 1], filter: ["blur(4px)", "blur(0px)"], transform: ["scale(1.04) translateY(10px)", "scale(1) translateY(0px)"] },
      { ...spring.gentle, duration: undefined },
    );
  if (src) view.add(src, target).group(false).crop(false).layout(spring.default);
  view.then(
    () => html.classList.remove("vt-nav"),
    () => html.classList.remove("vt-nav"),
  );
}

// ---------------------------------------------------------------- press ripples

/** A soft circle spreads from where you pressed, on anything marked `data-ripple`. */
if (typeof window !== "undefined")
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (reducedMotion() || e.button !== 0) return;
      const el = (e.target as Element).closest?.("[data-ripple]") as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const size = Math.hypot(r.width, r.height) * 2;
      const dot = document.createElement("span");
      dot.className = "ripple";
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      el.appendChild(dot);
      animate(dot, { scale: [0, 1], opacity: [0.2, 0] }, { duration: 0.56, ease: ease.standard }).then(() => dot.remove());
    },
    true,
  );
