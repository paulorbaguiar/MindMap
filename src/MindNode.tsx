import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { sizeInfo, splitTags, stripTags, toneVars, type Module, type Size, type StatusValue } from "./model";
import { AddModule, ModuleEditor, type EditThing } from "./modules";
import { usePresence } from "./motion";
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

function MindNodeImpl({ id, data }: NodeProps<MindFlowNode>) {
  const ui = useContext(UICtx);
  const selected = ui.selectedId === id;
  const editing = ui.editingId === id;
  const si = sizeInfo(data.isRoot ? undefined : data.size);
  const stack = usePresence(data.expanded);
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
    ui.linkFrom === id && "link-from",
    ui.dropTargetId === id && "drop-target",
  ]
    .filter(Boolean)
    .join(" ");

  const style = data.isRoot
    ? data.color
      ? ({ "--root": toneVars(data.color)["--v"] } as React.CSSProperties)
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
    <div className={cls} style={style} title={data.notes || undefined}>
      {SIDES.map(([k, pos]) => (
        <Handle key={"t" + k} type="target" position={pos} id={"t-" + k} className="hdl" />
      ))}
      {SIDES.map(([k, pos]) => (
        <Handle key={"s" + k} type="source" position={pos} id={"s-" + k} className="hdl" />
      ))}
      {!data.isRoot && !editing && data.typeLabel && (
        <div className="node-head">
          <span className="tpl">{data.typeLabel}</span>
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
          <span className="g">{data.expanded || data.modules.length ? "⌄" : "＋"}</span>
        </button>
      )}
      {data.isRoot &&
        (Object.entries(data.sideInfo) as [Side, { count: number; hidden: boolean }][]).map(([sd, info]) => (
          <button
            key={sd}
            className={"nodrag toggle side-" + sd + (info.hidden ? " folded" : "")}
            title={info.hidden ? `Show the ${info.count} on this side` : "Hide this side"}
            onClick={(e) => {
              e.stopPropagation();
              ui.toggleCollapse(id, sd);
            }}
          >
            {info.hidden ? `+${info.count}` : "−"}
          </button>
        ))}
      {data.hasKids && !(data.isRoot && Object.keys(data.sideInfo).length) && (
        <button
          className={"nodrag toggle" + (data.collapsed ? " folded" : "")}
          title={data.collapsed ? "Expand (Space)" : "Collapse (Space)"}
          onClick={(e) => {
            e.stopPropagation();
            ui.toggleCollapse(id);
          }}
        >
          {data.collapsed ? `+${data.hiddenCount}` : "−"}
        </button>
      )}
      {!editing &&
        (data.isRoot ? (data.room.length ? data.room : (["r"] as Side[])) : [data.dir]).map((sd) => (
          <PlusHandle key={sd} id={id} side={sd} />
        ))}
      {stack.mounted && (
        <div
          className={"module-stack nodrag nopan nowheel" + (stack.leaving ? " leaving" : "")}
          style={{ minWidth: Math.max(si.w, 290) }}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="stack-scroll">
          {data.modules.map((m, i) => (
            <ModuleEditor
              key={m.id}
              m={m}
              pinned={data.pinned?.id === m.id}
              first={i === 0}
              last={i === data.modules.length - 1}
              edit={ui.editThing(id)}
            />
          ))}
          {data.modules.length === 0 && <p className="stack-empty">No modules yet. Add progress, a status, notes…</p>}
          <AddModule short label="+ Add module" onAdd={(k) => ui.addModule(id, k)} />
          </div>
        </div>
      )}
    </div>
  );
}

export const MindNode = memo(MindNodeImpl);
