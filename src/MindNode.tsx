import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { AnimatePresence, motion, type TargetAndTransition, type Transition } from "motion/react";
import { sizeInfo, splitTags, stripTags, toneVars, type Library, type Module, type Size, type StatusValue, type Thing } from "./model";
import { AddModule, CategoryPicker, ModuleEditor, type EditThing } from "./modules";
import { dur, ease, exit, fade, reducedMotion, spring } from "./lib/motion";
import type { Side } from "./model";

export type MindNodeData = {
  text: string;
  collapsed: boolean;
  hiddenCount: number;
  hasKids: boolean;
  isRoot: boolean;
  color?: string;
  size?: Size;
  archived: boolean;
  status?: StatusValue;
  /** template name, e.g. "Book" (empty without a template) */
  typeLabel: string;
  modules: Module[];
  pinned?: Module;
  /** module stack open (overlay under the bubble) */
  expanded: boolean;
  notes: string;
  isTopic: boolean;
  isInbox: boolean;
  ageDays: number;
  linkCount: number;
  /** direction this bubble's branch grows in */
  dir: Side;
  /** sides where a new child fits (the main bubble can have several) */
  room: Side[];
  /** the main bubble: how many bubbles hang on each side, and whether that side is folded */
  sideInfo: Partial<Record<Side, { count: number; hidden: boolean }>>;
  /** ms to wait before blooming in (a branch blooms ring by ring) */
  enterDelay?: number;
  /** on its way out: folded into the bubble that hides it, or deleted */
  leaving?: "folding" | "popping";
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
  toggleExpand: (id: string) => void;
  /** change the thing behind a bubble (modules edited in its open card) */
  editThing: (id: string) => EditThing;
  /** the library and the thing behind a bubble, read fresh */
  lib: () => Library;
  thingOf: (id: string) => Thing | undefined;
  addModule: (id: string, kind: Module["kind"]) => void;
  /** new bubble under this one, ready to type */
  addChildOf: (id: string, side?: Side) => void;
  /** fold a bubble's children away; for the main bubble, one side (or all) */
  toggleCollapse: (id: string, side?: Side) => void;
  toggleTag: (tag: string) => void;
  /** start dragging a link line out of this bubble's + handle */
  beginLinkDrag: (id: string, from: HTMLElement, clientX: number, clientY: number) => void;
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

const SIDES = [
  ["l", Position.Left],
  ["r", Position.Right],
  ["t", Position.Top],
  ["b", Position.Bottom],
] as const;

/**
 * The "+" next to a bubble: click = new bubble under it, drag onto another
 * bubble = link (or unlink) the two.
 */
function PlusHandle({ id, side }: { id: string; side: Side }) {
  const ui = useContext(UICtx);
  return (
    <button
      className={"plus nodrag nopan side-" + side}
      title="Click: new bubble under this one · Drag onto another bubble: link them"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        const el = e.currentTarget;
        const x0 = e.clientX;
        const y0 = e.clientY;
        const move = (ev: PointerEvent) => {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
          done();
          ui.beginLinkDrag(id, el, ev.clientX, ev.clientY);
        };
        const up = () => {
          done();
          ui.addChildOf(id, side);
        };
        const done = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      onClick={(e) => e.stopPropagation()}
    >
      +
    </button>
  );
}

/** Is this bubble finished: status Done, or every progress bar / percentage full? */
function isDone(d: MindNodeData) {
  if (d.status === "done") return true;
  const bars = d.modules.filter((m) => (m.kind === "progress" && m.total) || m.kind === "percent");
  return bars.length > 0 && bars.every((m) => (m.current ?? 0) >= (m.kind === "percent" ? 100 : m.total ?? 0));
}

/**
 * When a bubble gets finished, a little burst of confetti bubbles flies out of it.
 * Returns the burst to draw (or nothing).
 */
function useCelebrate(d: MindNodeData) {
  const done = isDone(d);
  const was = useRef(done);
  const [shot, setShot] = useState(0);
  useEffect(() => {
    if (done && !was.current && !reducedMotion()) {
      setShot((x) => x + 1);
      const t = window.setTimeout(() => setShot(0), 1100);
      was.current = done;
      return () => window.clearTimeout(t);
    }
    was.current = done;
  }, [done]);
  if (!shot) return null;
  const tones = ["blue", "green", "yellow", "pink", "purple", "orange"];
  return (
    <div className="burst" key={shot} aria-hidden>
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2 + (i % 2 ? 0.17 : 0);
        const r = 70 + (i % 3) * 28;
        return (
          <motion.i
            key={i}
            className={i % 3 === 0 ? "pill" : undefined}
            style={{ background: `var(--c-${tones[i % tones.length]}-line)` }}
            initial={{ x: 0, y: 0, scale: 0.2, rotate: 0, opacity: 1 }}
            animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.8 + 26, scale: 1, rotate: (i * 47) % 360, opacity: [1, 1, 0] }}
            transition={{ duration: 0.9, ease: [0.15, 0.7, 0.3, 1], delay: (i % 4) * 0.025, opacity: { duration: 0.9, times: [0, 0.7, 1] } }}
          />
        );
      })}
      <motion.b
        className="ring"
        initial={{ scale: 0.3, opacity: 1, borderWidth: 3 }}
        animate={{ scale: 2.6, opacity: 0, borderWidth: 0.5 }}
        transition={{ duration: 0.7, ease: ease.standard }}
      />
    </div>
  );
}

/** How a bubble looks while it blooms in, sits still, or leaves. */
function bubbleMotion(d: MindNodeData, lifted: boolean): { initial: TargetAndTransition; animate: TargetAndTransition } {
  const initial = d.isRoot
    ? { opacity: 0, scale: 0.6, rotate: -14, filter: "blur(0px)" }
    : { opacity: 0, scale: 0.45, rotate: -6, filter: "blur(3px)" };
  if (d.leaving === "folding")
    return { initial, animate: { opacity: 0, scale: 0.35, rotate: 0, filter: "blur(2px)", transition: exit(dur.base) } };
  if (d.leaving === "popping")
    return {
      initial,
      animate: {
        scale: [1, 1.12, 0.2],
        rotate: [0, 2, -8],
        opacity: [1, 1, 0],
        filter: ["blur(0px)", "blur(0px)", "blur(4px)"],
        transition: { duration: dur.base, times: [0, 0.3, 1], ease: ease.standard },
      },
    };
  return { initial, animate: { opacity: 1, scale: lifted ? 1.03 : 1, rotate: 0, filter: "blur(0px)" } };
}

/** The open card's module, growing into place and shrinking away. */
function ModuleSlot({ delay, children }: { delay: number; children: React.ReactNode }) {
  return (
    <motion.div
      className="mod-slot"
      initial={{ height: 0, opacity: 0, scale: 0.92, y: -6 }}
      animate={{ height: "auto", opacity: 1, scale: 1, y: 0, transition: { ...spring.default, delay, opacity: fade(), height: { ...spring.default, delay } } }}
      exit={{ height: 0, opacity: 0, scale: 0.92, x: -12, transition: { duration: dur.base, ease: ease.standard } }}
    >
      {children}
    </motion.div>
  );
}

function MindNodeImpl({ id, data, dragging }: NodeProps<MindFlowNode>) {
  const ui = useContext(UICtx);
  const selected = ui.selectedId === id;
  const editing = ui.editingId === id;
  const si = sizeInfo(data.isRoot ? undefined : data.size);
  const burst = useCelebrate(data);
  // the first animation waits its turn in the bloom; later ones (lifting, dropping) start at once
  const [entering, setEntering] = useState(true);
  const lifted = ui.dropTargetId === id || dragging;
  const look = bubbleMotion(data, lifted);
  const transition: Transition = entering
    ? { ...spring.gentle, delay: (data.enterDelay ?? 0) / 1000, opacity: { ...fade(), delay: (data.enterDelay ?? 0) / 1000 }, filter: { ...fade(dur.base), delay: (data.enterDelay ?? 0) / 1000 } }
    : { ...spring.snappy, opacity: fade(), filter: fade() };
  const cls = [
    "mind-node",
    "size-" + si.key,
    selected && "selected",
    data.isRoot && "root",
    "dir-" + data.dir,
    data.isTopic && "topic",
    data.status && "status-" + data.status,
    data.archived && "status-archived",
    data.expanded && "expanded",
    dragging && "dragging",
    ui.linkFrom === id && "link-from",
    ui.dropTargetId === id && "drop-target",
  ]
    .filter(Boolean)
    .join(" ");

  const style = data.isRoot
    ? data.color
      ? ({ "--root": toneVars(data.color)["--v"], "--on-root": "#fff" } as React.CSSProperties)
      : {}
    : ({ width: si.w, fontSize: si.font, ...toneVars(data.color) } as React.CSSProperties);
  const text = data.text
    ? (ui.hideTags ? ([{ text: stripTags(data.text) || data.text }] as { text: string; tag?: string }[]) : splitTags(data.text)).map((p, i) =>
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
    : <span className="placeholder">(empty)</span>;

  return (
    <motion.div
      className={cls}
      style={style}
      title={data.notes || undefined}
      initial={reducedMotion() ? false : look.initial}
      animate={look.animate}
      transition={transition}
      whileHover={data.isRoot || data.leaving || dragging ? undefined : { y: -1 }}
      onAnimationComplete={() => entering && setEntering(false)}
    >
      {SIDES.map(([k, pos]) => (
        <Handle key={"t" + k} type="target" position={pos} id={"t-" + k} className="hdl" />
      ))}
      {SIDES.map(([k, pos]) => (
        <Handle key={"s" + k} type="source" position={pos} id={"s-" + k} className="hdl" />
      ))}
      {!data.isRoot && !editing && data.typeLabel && (
        <div className="node-head">
          <span
            className="tpl nodrag"
            title="Change category"
            onClick={(e) => {
              e.stopPropagation();
              if (!data.expanded) ui.toggleExpand(id);
            }}
          >
            {data.typeLabel}
          </span>
        </div>
      )}
      <div className="body">
        {editing ? <EditBox id={id} initial={data.text} /> : <span className="txt">{text}</span>}
      </div>
      {!data.isRoot && !editing && (
        <button
          className="nodrag chevron"
          title={data.expanded ? "Close card (M)" : data.modules.length ? `Open card: ${data.modules.length} module(s) (M)` : "Open card to add modules (M)"}
          onClick={(e) => {
            e.stopPropagation();
            ui.toggleExpand(id);
          }}
        >
          <motion.span className="g" animate={{ rotate: data.expanded ? 180 : 0 }} transition={spring.default}>
            {data.expanded || data.modules.length ? "⌄" : "＋"}
          </motion.span>
        </button>
      )}
      {data.isRoot &&
        (Object.entries(data.sideInfo) as [Side, { count: number; hidden: boolean }][]).map(([sd, info]) => (
          <motion.button
            key={sd + (info.hidden ? "-h" : "")}
            className={"nodrag toggle side-" + sd + (info.hidden ? " folded" : "")}
            title={info.hidden ? `Show the ${info.count} on this side` : "Hide this side"}
            initial={info.hidden ? { scale: 0.4 } : false}
            animate={{ scale: 1 }}
            whileTap={{ scale: 0.9 }}
            transition={spring.snappy}
            onClick={(e) => {
              e.stopPropagation();
              ui.toggleCollapse(id, sd);
            }}
          >
            {info.hidden ? `+${info.count}` : "−"}
          </motion.button>
        ))}
      {data.hasKids && !(data.isRoot && Object.keys(data.sideInfo).length) && (
        <motion.button
          key={data.collapsed ? "folded" : "open"}
          className={"nodrag toggle" + (data.collapsed ? " folded" : "")}
          title={data.collapsed ? "Expand (Space)" : "Collapse (Space)"}
          initial={data.collapsed ? { scale: 0.4 } : false}
          animate={{ scale: 1 }}
          whileTap={{ scale: 0.9 }}
          transition={spring.snappy}
          onClick={(e) => {
            e.stopPropagation();
            ui.toggleCollapse(id);
          }}
        >
          {data.collapsed ? `+${data.hiddenCount}` : "−"}
        </motion.button>
      )}
      {!editing &&
        (data.isRoot ? (data.room.length ? data.room : (["r"] as Side[])) : [data.dir]).map((sd) => (
          <PlusHandle key={sd} id={id} side={sd} />
        ))}
      {burst}
      <AnimatePresence>{data.expanded && <ModuleStack key="stack" id={id} data={data} minWidth={Math.max(si.w, 290)} />}</AnimatePresence>
    </motion.div>
  );
}

/** The open card beside a bubble: its category and its modules, all editable. */
function ModuleStack({ id, data, minWidth }: { id: string; data: MindNodeData; minWidth: number }) {
  const ui = useContext(UICtx);
  const left = data.dir === "l";
  const openedAt = useRef(performance.now());
  // on opening, the items follow each other in; anything added later just grows in
  const delayOf = (i: number) => (performance.now() - openedAt.current < 250 ? 0.06 + i * dur.stagger : 0);
  const t = ui.thingOf(id);
  return (
    <motion.div
      className="module-stack nodrag nopan nowheel"
      style={{ minWidth, transformOrigin: left ? "100% 28px" : "0 28px" }}
      initial={{ opacity: 0, x: left ? 16 : -16, scale: 0.9 }}
      animate={{ opacity: 1, x: 0, scale: 1, transition: { ...spring.default, opacity: fade() } }}
      exit={{ opacity: 0, x: left ? 10 : -10, scale: 0.94, transition: exit() }}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="stack-scroll">
        {t && (
          <motion.div className="card-cat" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.default, delay: 0.03 }}>
            <div className="card-cat-label">Category</div>
            <CategoryPicker compact t={t} lib={ui.lib()} edit={ui.editThing(id)} />
          </motion.div>
        )}
        <AnimatePresence initial>
          {data.modules.map((m, i) => (
            <ModuleSlot key={m.id} delay={delayOf(i)}>
              <ModuleEditor
                m={m}
                pinned={data.pinned?.id === m.id}
                first={i === 0}
                last={i === data.modules.length - 1}
                edit={ui.editThing(id)}
              />
            </ModuleSlot>
          ))}
        </AnimatePresence>
        {data.modules.length === 0 && (
          <motion.p className="stack-empty" initial={{ opacity: 0 }} animate={{ opacity: 0.75 }} transition={fade()}>
            No modules yet. Add progress, a status, notes…
          </motion.p>
        )}
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.default, delay: delayOf(data.modules.length) }}>
          <AddModule short label="+ Add module" onAdd={(k) => ui.addModule(id, k)} />
        </motion.div>
      </div>
    </motion.div>
  );
}

export const MindNode = memo(MindNodeImpl);
