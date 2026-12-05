// The line from a bubble to its parent. It draws itself out of the parent when
// the bubble appears, and rolls back up when the bubble goes away.
import { getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import { motion } from "motion/react";
import { dur, ease, exit, reducedMotion } from "./lib/motion";

export type TreeEdgeData = { leaving?: boolean };
export type TreeEdge = Edge<TreeEdgeData, "tree">;

export function TreeEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, data }: EdgeProps<TreeEdge>) {
  const [d] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  return (
    <motion.path
      className="react-flow__edge-path"
      d={d}
      fill="none"
      style={style}
      initial={reducedMotion() ? false : { pathLength: 0 }}
      animate={data?.leaving ? { pathLength: 0, opacity: 0, transition: exit(dur.base) } : { pathLength: 1 }}
      transition={{ duration: 0.7, ease: ease.standard, delay: 0.14 }}
    />
  );
}
