import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { COLORS, sizeInfo, splitTags, stripTags, type Module, type Size, type StatusValue } from "./model";
import { ModuleCard, ModuleMini } from "./modules";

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
  updateModule: (id: string, moduleId: string, patch: Partial<Module>) => void;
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
  const si = sizeInfo(data.isRoot ? undefined : data.size);
  const cls = [
    "mind-node",
    "size-" + si.key,
    selected && "selected",
    data.isRoot && "root",
    data.isTopic && "topic",
    data.isInbox && "inbox",
    data.status && "status-" + data.status,
    data.archived && "status-archived",
    data.expanded && "expanded",
    ui.linkFrom === id && "link-from",
    ui.dropTargetId === id && "drop-target",
  ]
    .filter(Boolean)
    .join(" ");

  const c = data.color ? COLORS[data.color] : undefined;
  const colorStyle = c && !data.isRoot ? { background: c.bg, borderColor: c.border } : {};
  return (
    <div className={cls} style={{ width: si.w, fontSize: si.font, ...colorStyle }} title={data.notes || undefined}>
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
      {(data.typeLabel || data.archived || data.linkCount > 0) && !editing && (
        <span className="badges">
          {data.typeLabel && <span className="type-badge">{data.typeLabel}</span>}
          {data.archived && <span>archived</span>}
          {data.linkCount > 0 && <span title="Linked bubbles">🔗{data.linkCount}</span>}
        </span>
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
        {data.pinned && !data.expanded && <ModuleMini m={data.pinned} />}
      </div>
      {data.modules.length > 0 && (
        <button
          className="nodrag chevron"
          title={data.expanded ? "Close modules" : `Open modules (${data.modules.length})`}
          onClick={(e) => {
            e.stopPropagation();
            ui.toggleExpand(id);
          }}
        >
          {data.expanded ? "⌃" : "⌄"}
        </button>
      )}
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
      {data.expanded && (
        <div className="module-stack nodrag nopan nowheel" style={{ width: si.w }} onDoubleClick={(e) => e.stopPropagation()}>
          {data.modules.map((m) => (
            <div key={m.id} className="module-wrap" style={colorStyle}>
              <ModuleCard m={m} onChange={(patch) => ui.updateModule(id, m.id, patch)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const MindNode = memo(MindNodeImpl);
