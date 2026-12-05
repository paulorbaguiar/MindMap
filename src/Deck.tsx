// A deck of cards: the Atlas areas stacked like a big pack, the top one in
// front and the rest peeking out behind it. Scroll down over the deck and the
// top card goes to the back; scroll up and the last card comes back on top.
// An index under the deck jumps straight to any card.
// (After Aceternity UI's Card Stack, made scroll-driven and in our M3 style.)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "./motion";

export type DeckCard = { id: string; label: string; tone?: string; node: React.ReactNode };

const OFFSET = 16; // how far each card behind peeks out above the one in front
const SCALE = 0.055; // how much smaller each card behind is
const SHOWN = 4; // cards visibly stacked; the rest wait, hidden, at the back
const STEP = 40; // wheel travel that turns one card
const COOLDOWN = 340;
const OUT = "cubic-bezier(0.45, 0, 0.55, 1)"; // the swoop down
const SPRING = "cubic-bezier(0.38, 1.21, 0.22, 1)"; // settling into place // ms before the next turn, so one flick turns one card

/** Where a card sits `pos` places from the top. */
function placeOf(pos: number) {
  const p = Math.min(pos, SHOWN);
  const tilt = pos === 0 ? 0 : (pos % 2 ? -1 : 1) * Math.min(pos, 3) * 0.6;
  return {
    transform: `translateY(${-p * OFFSET}px) scale(${1 - p * SCALE}) rotate(${tilt}deg)`,
    opacity: pos >= SHOWN ? 0 : 1,
  };
}

export function Deck({ cards, footer }: { cards: DeckCard[]; footer?: React.ReactNode }) {
  const n = cards.length;
  const [top, setTop] = useState(0);
  const deckRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLDivElement>());
  /** the last turn, for the card that has to travel around the deck */
  const turn = useRef<{ id: string; dir: 1 | -1 } | null>(null);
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
    turn.current = { id: cards[dir === 1 ? t : (t - 1 + n) % n].id, dir };
    setTop((t + dir + n) % n);
  };
  const goRef = useRef(go);
  goRef.current = go;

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

  // the card that changes ends takes the long way round: it swoops down and
  // slips behind (or comes up from behind and lands on top)
  useLayoutEffect(() => {
    const tr = turn.current;
    turn.current = null;
    if (!tr || reducedMotion()) return;
    const el = els.current.get(tr.id);
    if (!el) return;
    const front = placeOf(0).transform;
    const back = placeOf(Math.min(n - 1, SHOWN)).transform;
    const low = `translateY(62%) rotate(${tr.dir === 1 ? -7 : 7}deg) scale(0.96)`;
    const zTop = String(n + 2);
    const frames: Keyframe[] =
      tr.dir === 1
        ? [
            { transform: front, zIndex: zTop, opacity: 1, easing: OUT },
            { transform: low, zIndex: zTop, opacity: 1, offset: 0.4 },
            { transform: low, zIndex: "0", opacity: 1, offset: 0.41, easing: SPRING },
            { transform: back, zIndex: "0", opacity: n - 1 >= SHOWN ? 0 : 1 },
          ]
        : [
            { transform: back, zIndex: "0", opacity: 0.6, easing: OUT },
            { transform: low, zIndex: "0", opacity: 1, offset: 0.4 },
            { transform: low, zIndex: zTop, opacity: 1, offset: 0.41, easing: SPRING },
            { transform: front, zIndex: zTop, opacity: 1 },
          ];
    // easing per leg (an overall easing would also bend the moment it changes sides)
    el.animate(frames, { duration: 720, easing: "linear" });
  }, [top, n]);

  return (
    <div className="deck-wrap">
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
          const p = placeOf(pos);
          return (
            <div
              key={c.id}
              ref={(el) => void (el ? els.current.set(c.id, el) : els.current.delete(c.id))}
              className={"deck-card" + (pos === 0 ? " is-top" : "")}
              style={{ transform: p.transform, opacity: p.opacity, zIndex: n - pos }}
              inert={pos !== 0 || undefined}
              onClick={pos !== 0 && pos < SHOWN ? () => setTop(i) : undefined}
            >
              {c.node}
            </div>
          );
        })}
      </div>
      <div className="deck-index">
        <span className="deck-count">
          {n ? top + 1 : 0} / {n}
        </span>
        {cards.map((c, i) => (
          <button
            key={c.id}
            className={"deck-dot" + (i === top ? " on" : "")}
            style={c.tone ? ({ "--dot": `var(--c-${c.tone}-line)` } as React.CSSProperties) : undefined}
            onClick={() => setTop(i)}
            title={c.label}
          >
            <i />
            {c.label}
          </button>
        ))}
        {footer}
      </div>
      {n > 1 && <p className="deck-hint">Scroll over the deck to shuffle, or pick an area</p>}
    </div>
  );
}
