// The opening screen: the mark blooms (center first, then the petals swirl out),
// the name rises in letter by letter, and the whole thing opens onto the app.
// Plays once per launch; a click or any key skips it.
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Logo } from "./Logo";
import { ease, reducedMotion, spring } from "./lib/motion";

const SEEN = "mm-splash-seen";
const HOLD = 1750; // ms on screen before it opens
const EXIT = 620;

export function useSplash() {
  const [phase, setPhase] = useState<"show" | "leaving" | "gone">(() =>
    reducedMotion() || sessionStorage.getItem(SEEN) ? "gone" : "show",
  );
  useEffect(() => {
    if (phase === "show") {
      sessionStorage.setItem(SEEN, "1");
      const t = window.setTimeout(() => setPhase("leaving"), HOLD);
      const skip = () => setPhase((p) => (p === "show" ? "leaving" : p));
      window.addEventListener("keydown", skip, { once: true });
      return () => {
        window.clearTimeout(t);
        window.removeEventListener("keydown", skip);
      };
    }
    if (phase === "leaving") {
      const t = window.setTimeout(() => setPhase("gone"), EXIT);
      return () => window.clearTimeout(t);
    }
  }, [phase]);
  return { phase, skip: () => setPhase((p) => (p === "show" ? "leaving" : p)) };
}

const AURORA = [
  { cls: "a1", delay: 0 },
  { cls: "a2", delay: 0.12 },
  { cls: "a3", delay: 0.24, opacity: 0.7 },
];

export function Splash({ phase, onSkip }: { phase: "show" | "leaving"; onSkip: () => void }) {
  const name = "MindMap";
  const leaving = phase === "leaving";
  return (
    <motion.div
      className="splash"
      onPointerDown={onSkip}
      initial={false}
      animate={{ clipPath: leaving ? "circle(0% at 50% 44%)" : "circle(150% at 50% 44%)" }}
      transition={{ duration: EXIT / 1000, ease: ease.standard }}
      style={{ pointerEvents: leaving ? "none" : undefined }}
    >
      <div className="splash-aurora" aria-hidden>
        {AURORA.map((a) => (
          <motion.i
            key={a.cls}
            className={a.cls}
            initial={{ scale: 0.3, y: "10%", opacity: 0 }}
            animate={{ scale: 1, y: "0%", opacity: a.opacity ?? 1 }}
            transition={{ duration: 3.2, ease: ease.standard, delay: a.delay }}
          />
        ))}
      </div>
      <motion.div
        className="relative mb-3.5"
        style={{ filter: "drop-shadow(0 14px 30px color-mix(in oklab, var(--c-blue-v) 30%, transparent))" }}
        animate={leaving ? { scale: 0.6, rotate: 90 } : { scale: 1, rotate: 0 }}
        transition={{ duration: EXIT / 1000, ease: ease.standard }}
      >
        <Logo size={184} animated gap="var(--background)" />
      </motion.div>
      <h1 className="splash-name" aria-label={name}>
        {[...name].map((ch, i) => (
          <motion.span
            key={i}
            initial={{ opacity: 0, y: 40, rotate: 8, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
            transition={{ ...spring.default, delay: 0.62 + i * 0.045, opacity: { duration: 0.3, delay: 0.62 + i * 0.045 } }}
          >
            {ch}
          </motion.span>
        ))}
      </h1>
      <motion.p
        className="splash-tag"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: ease.standard, delay: 1.05 }}
      >
        Let your ideas bloom.
      </motion.p>
    </motion.div>
  );
}
