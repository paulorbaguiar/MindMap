// A deck of cards: the Atlas areas stacked like a big pack, the top one in
// front and the rest peeking out behind it. Scroll down over the deck and the
// top card goes to the back; scroll up and the last card comes back on top.
// An index under the deck jumps straight to any card.
// (After Aceternity UI's Card Stack, made scroll-driven.) Animated with Motion.
import { useEffect, useRef, useState } from "react";
import { motion, type TargetAndTransition, type Transition } from "motion/react";
import { reducedMotion, spring } from "./lib/motion";
import { cn } from "@/lib/utils";
import { toneKey } from "./model";

export type DeckCard = { id: string; label: string; tone?: string; node: React.ReactNode };

const OFFSET = 16; // how far each card behind peeks out above the one in front
const SCALE = 0.055; // how much smaller each card behind is
const SHOWN = 4; // cards visibly stacked; the rest wait, hidden, at the back
const STEP = 40; // wheel travel that turns one card
const COOLDOWN = 340; // ms before the next turn, so one flick turns one card
const SWOOP = 0.72; // s for a card to travel round the deck
const OUT = [0.45, 0, 0.55, 1] as const; // the swoop down

/** Where a card sits `pos` places from the top. */
function placeOf(pos: number) {
  const p = Math.min(pos, SHOWN);
  return {
    y: -p * OFFSET,
    scale: 1 - p * SCALE,
    rotate: pos === 0 ? 0 : (pos % 2 ? -1 : 1) * Math.min(pos, 3) * 0.6,
    opacity: pos >= SHOWN ? 0 : 1,
  };
}

type Turn = { id: string; dir: 1 | -1; key: number };

export function Deck({ cards, footer }: { cards: DeckCard[]; footer?: React.ReactNode }) {
  const n = cards.length;
  const [top, setTop] = useState(0);
  /** the card travelling round the deck on the last turn */
  const [turn, setTurn] = useState<Turn | null>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const topRef = useRef(top);
  topRef.current = top;

  // keep the index in range when areas come and go
  useEffect(() => {
    if (n && top >= n) setTop(0);
  }, [n, top]);

  const go = (dir: 1 | -1) => {
    if (n < 2) return;
    const t = topRef.current;
    // scrolling down sends the top card to the back; scrolling up brings the last one forward
    if (!reducedMotion()) setTurn({ id: cards[dir === 1 ? t : (t - 1 + n) % n].id, dir, key: performance.now() });
    setTop((t + dir + n) % n);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const mountedAt = useRef(performance.now());
  const jump = (i: number) => {
    setTurn(null);
    setTop(i);
  };

  // the wheel turns cards (and stops the page from scrolling while over the deck)
  useEffect(() => {
    const el = deckRef.current;
    if (!el) return;
    let acc = 0;
    let lockedUntil = 0;
    let idle = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      const now = performance.now();
      window.clearTimeout(idle);
      idle = window.setTimeout(() => (acc = 0), 180);
      if (now < lockedUntil) return;
      acc += e.deltaY;
      if (Math.abs(acc) >= STEP) {
        goRef.current(acc > 0 ? 1 : -1);
        acc = 0;
        lockedUntil = now + COOLDOWN;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  /**
   * The card that changes ends takes the long way round: it swoops down and
   * slips behind (or comes up from behind and lands on top). One keyframe
   * track per value, with the side switch (zIndex) at 40%.
   */
  const swoop = (tr: Turn, to: ReturnType<typeof placeOf>, z: number): { animate: TargetAndTransition; transition: Transition } => {
    const front = placeOf(0);
    const back = placeOf(Math.min(n - 1, SHOWN));
    const low = { y: 0.62 * 360, rotate: tr.dir === 1 ? -7 : 7, scale: 0.96 };
    const [a, b] = tr.dir === 1 ? [front, back] : [back, front];
    const [za, zb] = tr.dir === 1 ? [n + 2, 0] : [0, n + 2];
    return {
      animate: {
        y: [a.y, low.y, low.y, to.y],
        rotate: [a.rotate, low.rotate, low.rotate, to.rotate],
        scale: [a.scale, low.scale, low.scale, to.scale],
        opacity: [tr.dir === 1 ? 1 : 0.6, 1, 1, b.opacity],
        zIndex: [za, za, zb, z],
      },
      transition: {
        duration: SWOOP,
        times: [0, 0.4, 0.41, 1],
        ease: [OUT, "linear", [0.38, 1.21, 0.22, 1]],
        zIndex: { duration: SWOOP, times: [0, 0.4, 0.41, 1], ease: "linear" },
      },
    };
  };

  return (
    <div className="flex flex-col items-center gap-4 pt-14 pb-6">
      <div
        ref={deckRef}
        className="deck"
        tabIndex={0}
        aria-roledescription="deck of cards"
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "ArrowDown" || e.key === "ArrowRight") (e.preventDefault(), go(1));
          if (e.key === "ArrowUp" || e.key === "ArrowLeft") (e.preventDefault(), go(-1));
        }}
      >
        {cards.map((c, i) => {
          const pos = (i - top + n) % n;
          const to = placeOf(pos);
          const z = n - pos;
          const travelling = turn && turn.id === c.id ? swoop(turn, to, z) : null;
          return (
            <motion.div
              key={c.id}
              className={cn("deck-card", pos === 0 && "is-top")}
              initial={{ ...to, opacity: 0, y: to.y + 40, zIndex: z }}
              animate={travelling ? travelling.animate : { ...to, zIndex: z }}
              transition={
                travelling
                  ? travelling.transition
                  : {
                      ...spring.default,
                      // on arrival the cards come up one after another
                      delay: performance.now() - mountedAt.current < 400 ? Math.min(pos, 3) * 0.06 : 0,
                      opacity: { duration: 0.3 },
                      zIndex: { duration: 0 },
                    }
              }
              style={{ zIndex: z }}
              inert={pos !== 0 || undefined}
              onClick={pos !== 0 && pos < SHOWN ? () => jump(i) : undefined}
            >
              {c.node}
            </motion.div>
          );
        })}
      </div>
      <div className="flex max-w-[760px] flex-wrap items-center justify-center gap-1.5">
        <span className="mr-1.5 min-w-[42px] text-right text-[13px] font-semibold text-muted-foreground tabular-nums">
          {n ? top + 1 : 0} / {n}
        </span>
        {cards.map((c, i) => (
          <motion.button
            key={c.id}
            layout
            transition={spring.snappy}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-full pr-3.5 pl-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent",
              i === top ? "bg-secondary text-secondary-foreground" : "bg-transparent",
            )}
            onClick={() => jump(i)}
            title={c.label}
          >
            <motion.i
              className="block size-2.5"
              style={{ background: c.tone ? `var(--c-${toneKey(c.tone)}-line)` : "var(--muted-foreground)" }}
              animate={{ scale: i === top ? 1.3 : 1, borderRadius: i === top ? 3 : 999 }}
              transition={spring.snappy}
            />
            {c.label}
          </motion.button>
        ))}
        {footer}
      </div>
      {n > 1 && <p className="-mt-1.5 text-[12.5px] text-muted-foreground opacity-75">Scroll over the deck to shuffle, or pick an area</p>}
    </div>
  );
}
