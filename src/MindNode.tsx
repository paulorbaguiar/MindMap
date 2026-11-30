import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { COLORS, NODE_W, splitTags, stripTags, type Shape, type Status } from "./model";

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
  status: Status;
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
    "status-" + data.status,
    ui.linkFrom === id && "link-from",
    ui.dropTargetId === id && "drop-target",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={cls}
      style={{
        width: NODE_W,
        ...(data.color && COLORS[data.color] && !data.isRoot
          ? { background: COLORS[data.color].bg, borderColor: COLORS[data.color].border }
          : {}),
      }}
      title={data.notes || undefined}
    >
      <Handle type="target" position={Position.Left} className="hdl" />
      <Handle type="target" position={Position.Top} id="lt" className="hdl" />
      {(data.notes || data.ageDays >= 14 || data.status !== "active" || data.linkCount > 0) && !editing && (
        <span className="badges">
          {data.status !== "active" && <span>{data.status}</span>}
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
      <Handle type="source" position={Position.Right} className="hdl" />
      <Handle type="source" position={Position.Bottom} id="ls" className="hdl" />
    </div>
  );
}

export const MindNode = memo(MindNodeImpl);
