import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { COLORS, NODE_W, SVG_SHAPES, splitTags, stripTags, type Lifecycle, type Shape } from "./model";

export type MindNodeData = {
  text: string;
  done: boolean;
  collapsed: boolean;
  hiddenCount: number;
  hasKids: boolean;
  isRoot: boolean;
  checkbox: boolean;
  color?: string;
  shape: Shape;
  lifecycle: Lifecycle;
  /** "Book", "Game"… (empty for generic things) */
  typeLabel: string;
  notes: string;
  isTopic: boolean;
  isInbox: boolean;
  ageDays: number;
  linkCount: number;
};
export type MindFlowNode = Node<MindNodeData, "mind">;

export type UIState = {
  selectedId: string | null;
  editingId: string | null;
  dropTargetId: string | null;
  activeTags: string[];
  hideTags: boolean;
  linkFrom: string | null;
  select: (id: string) => void;
  takePendingKeys: () => string;
  startEdit: (id: string) => void;
  commitEdit: (id: string, text: string, then?: "child" | "sibling") => void;
  cancelEdit: (id: string) => void;
  toggleDone: (id: string) => void;
  toggleCollapse: (id: string) => void;
  toggleTag: (tag: string) => void;
  /** start dragging a link line out of this bubble's link handle */
  beginLinkDrag: (id: string, e: React.PointerEvent) => void;
};
export const UICtx = createContext<UIState>(null as unknown as UIState);

function EditBox({ id, initial }: { id: string; initial: string }) {
  const ui = useContext(UICtx);
  const [val, setVal] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    // React Flow keeps a new node invisible until it has been measured, and an
    // invisible element can't take focus, so keep trying briefly.
    let tries = 0;
    let timer = 0;
    const tryFocus = () => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (document.activeElement === el) {
        const extra = ui.takePendingKeys();
        if (extra) setVal((v) => v + extra);
        if (initial === "New map" && !extra) el.select(); // brand-new map: type to replace the title
        else el.setSelectionRange(el.value.length + extra.length, el.value.length + extra.length);
      } else if (tries++ < 100) timer = window.setTimeout(tryFocus, 16);
    };
    tryFocus();
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const el = ref.current!;
    el.style.height = "0px";
    el.style.height = el.scrollHeight + "px";
  }, [val]);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  return (
    <textarea
      ref={ref}
      className="edit nodrag nowheel"
      value={val}
      rows={1}
      onChange={(e) => setVal(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          finish(() => ui.commitEdit(id, val, e.metaKey || e.ctrlKey ? "sibling" : undefined));
        } else if (e.key === "Tab") {
          e.preventDefault();
          finish(() => ui.commitEdit(id, val, "child"));
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(() => ui.cancelEdit(id));
        }
      }}
      onBlur={() => finish(() => ui.commitEdit(id, val))}
    />
  );
}

/** Outline path for the wavy / spiky / cloud borders, drawn around a w×h box. */
function outlinePath(shape: Shape, w: number, h: number): string {
  const amp = shape === "spiky" ? 5 : shape === "cloud" ? 4 : 3;
  const step = shape === "spiky" ? 11 : shape === "cloud" ? 20 : 16;
  const m = amp + 1.5;
  const [x0, y0, x1, y1] = [m, m, w - m, h - m];
  // each side with its outward normal
  const sides = [
    [x0, y0, x1, y0, 0, -1],
    [x1, y0, x1, y1, 1, 0],
    [x1, y1, x0, y1, 0, 1],
    [x0, y1, x0, y0, -1, 0],
  ];
  let d = `M${x0},${y0}`;
  for (const [ax, ay, bx, by, nx, ny] of sides) {
    const k = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 0; i < k; i++) {
      const tm = (i + 0.5) / k;
      const t1 = (i + 1) / k;
      const mx = ax + (bx - ax) * tm;
      const my = ay + (by - ay) * tm;
      const ex = (ax + (bx - ax) * t1).toFixed(1);
      const ey = (ay + (by - ay) * t1).toFixed(1);
      if (shape === "spiky") d += ` L${(mx + nx * amp).toFixed(1)},${(my + ny * amp).toFixed(1)} L${ex},${ey}`;
      else {
        const sgn = shape === "cloud" ? 1 : i % 2 ? -1 : 1;
        d += ` Q${(mx + nx * amp * 2 * sgn).toFixed(1)},${(my + ny * amp * 2 * sgn).toFixed(1)} ${ex},${ey}`;
      }
    }
  }
  return d + " Z";
}

function Outline({ shape, fill, stroke, width }: { shape: Shape; fill: string; stroke: string; width: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize([el.offsetWidth, el.offsetHeight]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <svg ref={ref} className="outline" width={size?.[0] ?? 0} height={size?.[1] ?? 0}>
      {size && <path d={outlinePath(shape, size[0], size[1])} fill={fill} stroke={stroke} strokeWidth={width} strokeLinejoin="round" />}
    </svg>
  );
}

const SIDES = [
  ["l", Position.Left],
  ["r", Position.Right],
  ["t", Position.Top],
  ["b", Position.Bottom],
] as const;

function MindNodeImpl({ id, data }: NodeProps<MindFlowNode>) {
  const ui = useContext(UICtx);
  const selected = ui.selectedId === id;
  const editing = ui.editingId === id;
  const cls = [
    "mind-node",
    selected && "selected",
    data.done && "done",
    data.isRoot && "root",
    data.isTopic && "topic",
    data.isInbox && "inbox",
    "shape-" + data.shape,
    "status-" + data.lifecycle,
    ui.linkFrom === id && "link-from",
    ui.dropTargetId === id && "drop-target",
    SVG_SHAPES.includes(data.shape) && !data.isRoot && "svg-shape",
  ]
    .filter(Boolean)
    .join(" ");

  const svgShape = SVG_SHAPES.includes(data.shape) && !data.isRoot;
  const c = data.color ? COLORS[data.color] : undefined;
  return (
    <div
      className={cls}
      style={{
        width: NODE_W,
        ...(c && !data.isRoot && !svgShape ? { background: c.bg, borderColor: c.border } : {}),
      }}
      title={data.notes || undefined}
    >
      {svgShape && (
        <Outline
          shape={data.shape}
          fill={c?.bg ?? (data.isInbox ? "#fff8ef" : "#fff")}
          stroke={
            selected
              ? "#3b6ef5"
              : ui.dropTargetId === id
                ? "#2a9a4a"
                : c?.border ?? (data.isInbox ? "#d0812b" : data.isTopic ? "#9aa5bd" : "#a9b1c2")
          }
          width={selected || ui.dropTargetId === id ? 3 : data.isTopic ? 2.5 : 1.8}
        />
      )}
      {SIDES.map(([k, pos]) => (
        <Handle key={"t" + k} type="target" position={pos} id={"t-" + k} className="hdl" />
      ))}
      {SIDES.map(([k, pos]) => (
        <Handle key={"s" + k} type="source" position={pos} id={"s-" + k} className="hdl" />
      ))}
      {!editing && (
        <span
          className="link-dot nodrag nopan"
          title="Drag onto another bubble to link (or unlink) them"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            ui.beginLinkDrag(id, e);
          }}
        />
      )}
      {(data.notes || data.ageDays >= 14 || data.lifecycle !== "ongoing" || data.typeLabel || data.linkCount > 0) && !editing && (
        <span className="badges">
          {data.typeLabel && <span className="type-badge">{data.typeLabel}</span>}
          {data.lifecycle !== "ongoing" && <span>{data.lifecycle}</span>}
          {data.linkCount > 0 && <span title="Linked bubbles">🔗{data.linkCount}</span>}
          {data.notes && <span title={data.notes}>📝</span>}
          {data.ageDays >= 14 && <span title="Days since last touched">{data.ageDays}d</span>}
        </span>
      )}
      {data.checkbox && !data.isRoot && (
        <input
          type="checkbox"
          className="nodrag chk"
          checked={data.done}
          title="Done (X)"
          onChange={() => ui.toggleDone(id)}
          onClick={(e) => e.stopPropagation()}
        />
      )}
      <div className="body">
        {editing ? (
          <EditBox id={id} initial={data.text} />
        ) : (
          <span className="txt">
            {data.text
              ? (ui.hideTags ? [{ text: stripTags(data.text) || data.text }] as { text: string; tag?: string }[] : splitTags(data.text)).map((p, i) =>
                  p.tag ? (
                    <span
                      key={i}
                      className={"tag nodrag" + (ui.activeTags.includes(p.tag) ? " on" : "")}
                      onClick={(e) => {
                        e.stopPropagation();
                        ui.toggleTag(p.tag!);
                      }}
                    >
                      {p.text}
                    </span>
                  ) : (
                    <span key={i}>{p.text}</span>
                  ),
                )
              : <span className="placeholder">(empty)</span>}
          </span>
        )}
      </div>
      {data.hasKids && (
        <button
          className="nodrag toggle"
          title={data.collapsed ? "Expand (Space)" : "Collapse (Space)"}
          onClick={(e) => {
            e.stopPropagation();
            ui.toggleCollapse(id);
          }}
        >
          {data.collapsed ? `+${data.hiddenCount}` : "−"}
        </button>
      )}
    </div>
  );
}

export const MindNode = memo(MindNodeImpl);
