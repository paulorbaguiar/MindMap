// The MindMap mark: a soft "cookie" center (the main idea) with four petals
// swirling around it, like the flower a map grows into. Drawn in a 100×100 box.
// The same geometry is drawn by mac/make-icon.swift for the app icon.
import { cookie } from "./shapes";

export const PETAL_TONES = ["var(--c-blue-line)", "var(--c-green-line)", "var(--c-yellow-line)", "var(--c-pink-line)"];
const PETAL = { d: 25, w: 38, h: 22, tilt: 35, start: -45 };
export const LOGO_CENTER = cookie(8, 1.3, 17);

/** Where petal i sits and how it turns. */
export function petal(i: number) {
  const a = PETAL.start + i * 90;
  const r = (a * Math.PI) / 180;
  return { x: 50 + PETAL.d * Math.cos(r), y: 50 + PETAL.d * Math.sin(r), rot: a + PETAL.tilt };
}

/**
 * The mark. `animated` plays the bloom (petals swirl out of the center), used on
 * the opening screen; `gap` is the color of the thin ring that separates the parts.
 */
export function Logo({
  size = 32,
  animated,
  gap = "var(--surface)",
  className,
}: {
  size?: number;
  animated?: boolean;
  gap?: string;
  className?: string;
}) {
  return (
    <svg
      className={"logo" + (animated ? " logo-anim" : "") + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
    >
      <g className="logo-petals">
        {PETAL_TONES.map((tone, i) => {
          const p = petal(i);
          return (
            <g key={i} className="logo-petal" style={{ "--i": i } as React.CSSProperties}>
              <rect
                x={p.x - PETAL.w / 2}
                y={p.y - PETAL.h / 2}
                width={PETAL.w}
                height={PETAL.h}
                rx={PETAL.h / 2}
                fill={tone}
                stroke={gap}
                strokeWidth={3.5}
                transform={`rotate(${p.rot} ${p.x} ${p.y})`}
              />
            </g>
          );
        })}
      </g>
      <path className="logo-center" d={LOGO_CENTER} fill="var(--logo-center, var(--root))" stroke={gap} strokeWidth={3.5} />
    </svg>
  );
}
