// The MindMap mark: a soft "cookie" center (the main idea) with four petals
// swirling around it, like the flower a map grows into. Drawn in a 100×100 box.
// The same geometry is drawn by mac/make-icon.swift for the app icon.
import { motion, type Variants } from "motion/react";
import { cookie } from "./shapes";
import { ease, reducedMotion, spring } from "./lib/motion";

export const PETAL_TONES = ["var(--c-blue-line)", "var(--c-green-line)", "var(--c-yellow-line)", "var(--c-pink-line)"];
const PETAL = { d: 25, w: 38, h: 22, tilt: 35, start: -45 };
export const LOGO_CENTER = cookie(8, 1.3, 17);

/** Where petal i sits and how it turns. */
export function petal(i: number) {
  const a = PETAL.start + i * 90;
  const r = (a * Math.PI) / 180;
  return { x: 50 + PETAL.d * Math.cos(r), y: 50 + PETAL.d * Math.sin(r), rot: a + PETAL.tilt };
}

// the opening bloom: the center pops, then the petals swirl out of it one by one
const bloomCenter: Variants = { hidden: { scale: 0, rotate: -90 }, show: { scale: 1, rotate: 0, transition: { ...spring.snappy, delay: 0.08 } } };
const bloomPetals: Variants = { hidden: { rotate: -60 }, show: { rotate: 0, transition: { duration: 1.7, ease: ease.standard, delay: 0.26 } } };
const bloomPetal: Variants = {
  hidden: { rotate: -150, scale: 0.1, opacity: 0 },
  show: (i: number) => ({ rotate: 0, scale: 1, opacity: 1, transition: { ...spring.gentle, delay: 0.26 + i * 0.07, opacity: { duration: 0.25, delay: 0.26 + i * 0.07 } } }),
};
// in the sidebar: it turns into place once, and twirls when hovered
const brandSvg: Variants = { hidden: { rotate: -120, scale: 0.4, opacity: 0 }, show: { rotate: 0, scale: 1, opacity: 1, transition: { ...spring.gentle, delay: 0.2 } } };
const brandPetals: Variants = { rest: { rotate: 0, transition: spring.gentle }, hover: { rotate: 180, transition: spring.gentle } };
const brandCenter: Variants = { rest: { rotate: 0, scale: 1, transition: spring.default }, hover: { rotate: -45, scale: 1.08, transition: spring.default } };

/**
 * The mark. `animated` plays the bloom (petals swirl out of the center), used on
 * the opening screen; `interactive` makes it turn in and twirl on hover (the
 * sidebar); `gap` is the color of the thin ring that separates the parts.
 */
export function Logo({
  size = 32,
  animated,
  interactive,
  gap = "var(--background)",
  className,
}: {
  size?: number;
  animated?: boolean;
  interactive?: boolean;
  gap?: string;
  className?: string;
}) {
  const still = reducedMotion();
  const bloom = animated && !still;
  const brand = interactive && !still;
  return (
    <motion.svg
      className={"logo" + (className ? " " + className : "")}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
      variants={brand ? brandSvg : undefined}
      initial={bloom ? "hidden" : brand ? ["hidden", "rest"] : false}
      animate={bloom ? "show" : brand ? ["show", "rest"] : undefined}
      whileHover={brand ? "hover" : undefined}
    >
      <motion.g className="logo-petals" variants={bloom ? bloomPetals : brand ? brandPetals : undefined}>
        {PETAL_TONES.map((tone, i) => {
          const p = petal(i);
          return (
            <motion.g key={i} className="logo-petal" custom={i} variants={bloom ? bloomPetal : undefined}>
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
            </motion.g>
          );
        })}
      </motion.g>
      <motion.path
        className="logo-center"
        d={LOGO_CENTER}
        fill="var(--logo-center, var(--c-blue-v))"
        stroke={gap}
        strokeWidth={3.5}
        variants={bloom ? bloomCenter : brand ? brandCenter : undefined}
      />
    </motion.svg>
  );
}
