// The opening screen: the mark blooms (center first, then the petals swirl out),
// the name rises in letter by letter, and the whole thing opens onto the app.
// Plays once per launch; a click or any key skips it.
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { reducedMotion } from "./motion";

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

export function Splash({ phase, onSkip }: { phase: "show" | "leaving"; onSkip: () => void }) {
  const name = "MindMap";
  return (
    <div className={"splash" + (phase === "leaving" ? " leaving" : "")} onPointerDown={onSkip}>
      <div className="splash-aurora" aria-hidden>
        <i className="a1" />
        <i className="a2" />
        <i className="a3" />
      </div>
      <div className="splash-mark">
        <Logo size={184} animated gap="var(--surface)" />
      </div>
      <h1 className="splash-name" aria-label={name}>
        {[...name].map((ch, i) => (
          <span key={i} style={{ "--i": i } as React.CSSProperties}>
            {ch}
          </span>
        ))}
      </h1>
      <p className="splash-tag">Let your ideas bloom.</p>
    </div>
  );
}
