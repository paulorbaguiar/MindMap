import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import * as api from "./api";
import {
  addChild,
  addSibling,
  brainDump,
  clone,
  countDescendants,
  estHeight,
  isWithin,
  layout,
  move,
  newMap,
  NODE_W,
  remove,
  reorder,
  tagsOf,
  type MapDoc,
} from "./model";
import { MindNode, UICtx, type MindFlowNode, type UIState } from "./MindNode";

const nodeTypes = { mind: MindNode };
const LAST_KEY = "mindmap:lastMap";

// ---------------------------------------------------------------- App shell

export default function App() {
  const [maps, setMaps] = useState<api.MapMeta[]>([]);
  const [doc, setDoc] = useState<MapDoc | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(async (id: string) => {
    try {
      setDoc(await api.loadMap(id));
      localStorage.setItem(LAST_KEY, id);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const createMap = useCallback(async (title = "New map") => {
    const m = newMap(title);
    await api.saveMap(m);
    setMaps(await api.listMaps());
    await open(m.id);
  }, [open]);

  useEffect(() => {
    (async () => {
      try {
        const list = await api.listMaps();
        if (!list.length) return createMap("My mind");
        setMaps(list);
        const last = localStorage.getItem(LAST_KEY);
        await open(list.find((m) => m.id === last)?.id ?? list[0].id);
      } catch (e) {
        setError("Can't reach the MindMap server. Is it running? " + String(e));
      }
    })();
  }, [createMap, open]);

  const onTitle = useCallback((id: string, title: string) => {
    setMaps((ms) => ms.map((m) => (m.id === id ? { ...m, title } : m)));
  }, []);

  const del = async (m: api.MapMeta) => {
    if (!confirm(`Delete "${m.title}"? (It moves to data/trash, so it can be recovered.)`)) return;
    await api.deleteMap(m.id);
    const list = await api.listMaps();
    setMaps(list);
    if (doc?.id === m.id) {
      if (list.length) await open(list[0].id);
      else await createMap("My mind");
    }
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="side-head">
          <strong>Maps</strong>
          <button onClick={() => createMap()}>+ New</button>
        </div>
        <ul>
          {maps.map((m) => (
            <li key={m.id} className={m.id === doc?.id ? "active" : ""}>
              <span className="map-title" onClick={() => m.id !== doc?.id && open(m.id)}>
                {m.title || "Untitled"}
              </span>
              <button className="del" title="Delete map" onClick={() => del(m)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main className="main">
        {error && <div className="error">{error}</div>}
        {doc && (
          <ReactFlowProvider key={doc.id}>
            <Editor initial={doc} onTitle={onTitle} />
          </ReactFlowProvider>
        )}
      </main>
    </div>
  );
}

// ---------------------------------------------------------------- Editor

function Editor({ initial, onTitle }: { initial: MapDoc; onTitle: (id: string, t: string) => void }) {
  const [doc, setDocState] = useState(initial);
  const docRef = useRef(initial);
  const past = useRef<MapDoc[]>([]);
  const future = useRef<MapDoc[]>([]);
  const [, bump] = useState(0); // re-render after undo stack changes

  const [selectedId, setSelectedState] = useState<string>(initial.rootId);
  // a brand-new map starts with its title ready to be typed over
  const isNewMap = initial.nodes[initial.rootId].text === "New map" && !initial.nodes[initial.rootId].children.length;
  const [editingId, setEditingState] = useState<string | null>(isNewMap ? initial.rootId : null);
  // Refs mirror these so the key handler never sees a stale value when keys
  // arrive faster than React re-renders.
  const selectedRef = useRef(initial.rootId);
  const editingRef = useRef<string | null>(isNewMap ? initial.rootId : null);
  const setSelectedId = useCallback((id: string) => {
    selectedRef.current = id;
    setSelectedState(id);
  }, []);
  const setEditingId = useCallback((id: string | null) => {
    editingRef.current = id;
    setEditingState(id);
  }, []);
  const freshId = useRef<string | null>(null); // node just created, still being named
  const pendingKeys = useRef("");
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dropRef = useRef<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [hideDone, setHideDone] = useState(false);
  const [dumpOpen, setDumpOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved" | "error">("saved");

  const rf = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);

  /** Apply a mutation to a copy of the doc. Returns whatever fn returns. */
  const update = useCallback(<T,>(fn: (d: MapDoc) => T, history = true): T => {
    const prev = docRef.current;
    const next = clone(prev);
    const result = fn(next);
    if (history) {
      past.current.push(prev);
      if (past.current.length > 200) past.current.shift();
      future.current = [];
    }
    docRef.current = next;
    setDocState(next);
    return result;
  }, []);

  const undo = useCallback(() => {
    const p = past.current.pop();
    if (!p) return;
    future.current.push(docRef.current);
    docRef.current = p;
    setDocState(p);
    setEditingId(null);
    bump((n) => n + 1);
  }, []);
  const redo = useCallback(() => {
    const f = future.current.pop();
    if (!f) return;
    past.current.push(docRef.current);
    docRef.current = f;
    setDocState(f);
    bump((n) => n + 1);
  }, []);

  // ---- auto-save --------------------------------------------------------
  const firstRender = useRef(true);
  const saveTimer = useRef<number | undefined>(undefined);
  const flush = useCallback(async (keepalive = false) => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    setSaveState("saving");
    try {
      await api.saveMap(docRef.current, keepalive);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, []);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState("unsaved");
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => flush(), 400);
    onTitle(doc.id, doc.nodes[doc.rootId].text);
  }, [doc, flush, onTitle]);
  useEffect(() => {
    const onUnload = () => {
      if (saveTimer.current !== undefined) api.saveMap(docRef.current, true);
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      if (saveTimer.current !== undefined) flush(true); // switching maps
    };
  }, [flush]);

  // ---- visibility (focus, tag filter, hide done) & layout ----------------
  const viewRoot = focusId && doc.nodes[focusId] ? focusId : doc.rootId;

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of Object.values(doc.nodes))
      for (const t of new Set(tagsOf(n.text))) counts.set(t, (counts.get(t) || 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [doc]);

  const matchSet = useMemo(() => {
    if (!activeTags.length) return null;
    const s = new Set<string>();
    for (const n of Object.values(doc.nodes)) {
      if (!tagsOf(n.text).some((t) => activeTags.includes(t))) continue;
      // keep the match, its ancestors (for context) and its descendants
      let cur: string | null = n.id;
      while (cur && !s.has(cur)) {
        s.add(cur);
        cur = doc.nodes[cur].parentId;
      }
      const stack = [...n.children];
      while (stack.length) {
        const c = stack.pop()!;
        s.add(c);
        stack.push(...doc.nodes[c].children);
      }
    }
    return s;
  }, [doc, activeTags]);

  const visible = useCallback(
    (id: string) =>
      id === viewRoot ||
      ((!hideDone || !doc.nodes[id].done) && (!matchSet || matchSet.has(id))),
    [doc, viewRoot, hideDone, matchSet],
  );

  const positions = useMemo(() => layout(doc, viewRoot, visible), [doc, viewRoot, visible]);

  const [nodes, setNodes, onNodesChange] = useNodesState<MindFlowNode>([]);
  const [syncTick, setSyncTick] = useState(0);
  useEffect(() => {
    const out: MindFlowNode[] = [];
    for (const [id, p] of positions) {
      const n = doc.nodes[id];
      const hidden = n.children.filter((c) => !positions.has(c));
      out.push({
        id,
        type: "mind",
        position: { x: p.x, y: p.y },
        draggable: id !== viewRoot,
        data: {
          text: n.text,
          done: !!n.done,
          collapsed: !!n.collapsed,
          hasKids: n.children.length > 0,
          hiddenCount: n.collapsed
            ? countDescendants(doc, id)
            : hidden.reduce((a, c) => a + 1 + countDescendants(doc, c), 0),
          isRoot: id === viewRoot,
        },
      });
    }
    setNodes(out);
  }, [positions, doc, viewRoot, setNodes, syncTick]);

  const edges: Edge[] = useMemo(() => {
    const out: Edge[] = [];
    for (const id of positions.keys()) {
      const pid = doc.nodes[id].parentId;
      if (id !== viewRoot && pid && positions.has(pid))
        out.push({ id: `${pid}-${id}`, source: pid, target: id, type: "default", selectable: false });
    }
    return out;
  }, [positions, doc, viewRoot]);

  // keep selection valid
  useEffect(() => {
    if (!positions.has(selectedId)) setSelectedId(viewRoot);
  }, [positions, selectedId, viewRoot]);

  // fit the view once nodes are measured, and again whenever the visible root changes
  const nodesReady = useNodesInitialized();
  const fittedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!nodesReady || fittedFor.current === viewRoot) return;
    fittedFor.current = viewRoot;
    const t = window.setTimeout(() => rf.fitView({ maxZoom: 1, padding: 0.15, duration: 200 }), 30);
    return () => window.clearTimeout(t);
  }, [nodesReady, viewRoot, rf]);

  // scroll the selected node into view if it's off-screen
  useEffect(() => {
    const p = positions.get(selectedId);
    const box = wrapRef.current?.getBoundingClientRect();
    if (!p || !box) return;
    const { x, y, zoom } = rf.getViewport();
    const sx = p.x * zoom + x;
    const sy = p.y * zoom + y;
    // only move the view when the node's middle is actually out of sight
    const cx = sx + (NODE_W / 2) * zoom;
    const cy = sy + 20 * zoom;
    if (cx < 0 || cy < 0 || cx > box.width || cy > box.height)
      rf.setCenter(p.x + NODE_W / 2, p.y + estHeight(doc.nodes[selectedId]?.text ?? "") / 2, {
        zoom,
        duration: 200,
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, positions]);

  // ---- actions ----------------------------------------------------------
  const createAndEdit = useCallback(
    (fn: (d: MapDoc) => string) => {
      const id = update(fn);
      freshId.current = id;
      pendingKeys.current = "";
      setSelectedId(id);
      setEditingId(id);
    },
    [update, setSelectedId, setEditingId],
  );

  const ui: UIState = {
    selectedId,
    editingId,
    dropTargetId,
    activeTags,
    select: setSelectedId,
    takePendingKeys: () => {
      const k = pendingKeys.current;
      pendingKeys.current = "";
      return k;
    },
    startEdit: (id) => {
      pendingKeys.current = "";
      setSelectedId(id);
      setEditingId(id);
    },
    commitEdit: (id, raw, then) => {
      const text = raw.replace(/\s*\n\s*/g, " ").trim();
      const fresh = freshId.current === id;
      freshId.current = null;
      setEditingId(null);
      const n = docRef.current.nodes[id];
      if (!n) return;
      if (fresh && !text && !n.children.length) {
        // abandoned new node: drop it and the history entry that created it
        const p = past.current.pop();
        if (p) {
          docRef.current = p;
          setDocState(p);
        }
        setSelectedId(n.parentId ?? viewRoot);
        return;
      }
      if (text !== n.text) update((d) => void (d.nodes[id].text = text), !fresh);
      if (then === "child") createAndEdit((d) => addChild(d, id));
      if (then === "sibling" && id !== viewRoot) createAndEdit((d) => addSibling(d, id));
    },
    cancelEdit: (id) => {
      setEditingId(null);
      if (freshId.current === id) {
        freshId.current = null;
        const n = docRef.current.nodes[id];
        if (n && !n.text && !n.children.length) {
          const p = past.current.pop();
          if (p) {
            docRef.current = p;
            setDocState(p);
          }
          setSelectedId(n.parentId ?? viewRoot);
        }
      }
    },
    toggleDone: (id) => update((d) => void (d.nodes[id].done = !d.nodes[id].done)),
    toggleCollapse: (id) =>
      update((d) => void (d.nodes[id].collapsed = !d.nodes[id].collapsed)),
    toggleTag: (t) =>
      setActiveTags((a) => (a.includes(t) ? a.filter((x) => x !== t) : [...a, t])),
  };

  const deleteNode = (id: string) => {
    const n = docRef.current.nodes[id];
    if (!n.parentId || id === viewRoot) return;
    const sibs = docRef.current.nodes[n.parentId].children;
    const i = sibs.indexOf(id);
    const nextSel = sibs[i + 1] ?? sibs[i - 1] ?? n.parentId;
    update((d) => remove(d, id));
    setSelectedId(nextSel);
  };

  /** Up/Down: nearest visible node in the same column, by vertical position. */
  const verticalNeighbour = (id: string, dir: 1 | -1) => {
    const p = positions.get(id);
    if (!p) return null;
    let best: string | null = null;
    let bestDy = Infinity;
    for (const [oid, op] of positions) {
      if (op.depth !== p.depth || oid === id) continue;
      const dy = (op.y - p.y) * dir;
      if (dy > 0 && dy < bestDy) {
        bestDy = dy;
        best = oid;
      }
    }
    return best;
  };

  // ---- keyboard ---------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement;
      const editingId = editingRef.current;
      const selectedId = selectedRef.current;
      if (editingId && !tgt.closest("textarea")) {
        // the edit box is still appearing: keep typed characters for it
        if (e.key === "Escape") ui.cancelEdit(editingId);
        else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          pendingKeys.current += e.key;
          e.preventDefault();
        }
        return;
      }
      if (editingId || dumpOpen || tgt.closest("input, textarea, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey;
      const d = docRef.current;
      const sel = d.nodes[selectedId] ? selectedId : viewRoot;
      const n = d.nodes[sel];
      const k = e.key;

      if (mod && k.toLowerCase() === "z") {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && k.toLowerCase() === "y") return (e.preventDefault(), redo());
      if (mod || (e.altKey && !k.startsWith("Arrow"))) return;

      let handled = true;
      switch (k) {
        case "Tab":
          createAndEdit((dd) => addChild(dd, sel));
          break;
        case "Enter":
          createAndEdit((dd) => (sel === viewRoot ? addChild(dd, sel) : addSibling(dd, sel)));
          break;
        case "F2":
        case "e":
          ui.startEdit(sel);
          break;
        case "Delete":
        case "Backspace":
          deleteNode(sel);
          break;
        case " ":
          if (n.children.length) ui.toggleCollapse(sel);
          break;
        case "x":
          if (sel !== d.rootId) ui.toggleDone(sel);
          break;
        case "f":
          if (sel !== viewRoot) setFocusId(sel);
          else if (focusId) setFocusId(d.nodes[focusId].parentId === d.rootId ? null : d.nodes[focusId].parentId);
          break;
        case "Escape":
          if (helpOpen) setHelpOpen(false);
          else if (focusId) setFocusId(null);
          else if (activeTags.length) setActiveTags([]);
          break;
        case "b":
          setDumpOpen(true);
          break;
        case "?":
          setHelpOpen((h) => !h);
          break;
        case "ArrowLeft":
          if (sel !== viewRoot && n.parentId) setSelectedId(n.parentId);
          break;
        case "ArrowRight": {
          if (n.collapsed && n.children.length) ui.toggleCollapse(sel);
          const first = n.children.find((c) => positions.has(c)) ?? (n.collapsed ? n.children[0] : undefined);
          if (first) setSelectedId(first);
          break;
        }
        case "ArrowUp":
        case "ArrowDown": {
          const dir = k === "ArrowUp" ? -1 : 1;
          if (e.altKey) update((dd) => reorder(dd, sel, dir));
          else {
            const nb = verticalNeighbour(sel, dir);
            if (nb) setSelectedId(nb);
          }
          break;
        }
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // After clicking a button or checkbox, hand the keyboard back to the map so
  // shortcuts keep working (otherwise Space/Enter would press the button again).
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("button, input[type=checkbox]") && !t.closest(".modal"))
        window.setTimeout(() => (document.activeElement as HTMLElement | null)?.blur?.(), 0);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // ---- drag to reparent -------------------------------------------------
  const targetAt = (clientX: number, clientY: number, dragged: string) => {
    const pt = rf.screenToFlowPosition({ x: clientX, y: clientY });
    for (const nd of rf.getNodes()) {
      if (nd.id === dragged) continue;
      const w = nd.measured?.width ?? NODE_W;
      const h = nd.measured?.height ?? 40;
      if (pt.x >= nd.position.x && pt.x <= nd.position.x + w && pt.y >= nd.position.y && pt.y <= nd.position.y + h)
        return isWithin(docRef.current, nd.id, dragged) ? null : nd.id;
    }
    return null;
  };
  const pointer = (e: MouseEvent | TouchEvent) =>
    "touches" in e ? e.changedTouches[0] : e;

  const onNodeDrag: OnNodeDrag<MindFlowNode> = (e, node) => {
    const p = pointer(e);
    const t = targetAt(p.clientX, p.clientY, node.id);
    if (t !== dropRef.current) {
      dropRef.current = t;
      setDropTargetId(t);
    }
  };
  const onNodeDragStop: OnNodeDrag<MindFlowNode> = (_e, node) => {
    const t = dropRef.current;
    dropRef.current = null;
    setDropTargetId(null);
    if (t && docRef.current.nodes[node.id].parentId !== t) {
      update((d) => move(d, node.id, t));
      setSelectedId(node.id);
    }
    setSyncTick((x) => x + 1); // snap everything back into the tidy layout
  };

  // ---- render -----------------------------------------------------------
  const crumbs: { id: string; text: string }[] = [];
  for (let c: string | null = viewRoot; c; c = doc.nodes[c].parentId) crumbs.unshift({ id: c, text: doc.nodes[c].text });

  return (
    <UICtx.Provider value={ui}>
      <div className="toolbar">
        <div className="crumbs">
          {crumbs.map((c, i) => (
            <span key={c.id}>
              {i > 0 && <span className="sep">›</span>}
              <button
                className={"crumb" + (c.id === viewRoot ? " current" : "")}
                onClick={() => setFocusId(c.id === doc.rootId ? null : c.id)}
              >
                {c.text || "(empty)"}
              </button>
            </span>
          ))}
          {focusId && (
            <button className="pill" onClick={() => setFocusId(null)}>
              Exit focus (Esc)
            </button>
          )}
        </div>
        <div className="tools">
          <button onClick={() => setDumpOpen(true)}>Brain dump (B)</button>
          <button
            disabled={selectedId === viewRoot && !focusId}
            onClick={() => (selectedId !== viewRoot ? setFocusId(selectedId) : setFocusId(null))}
          >
            {selectedId !== viewRoot ? "Focus (F)" : "Unfocus"}
          </button>
          <label className="chkbox">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
            Hide done
          </label>
          <button onClick={undo} disabled={!past.current.length} title="Undo (⌘Z)">
            ↶
          </button>
          <button onClick={redo} disabled={!future.current.length} title="Redo (⇧⌘Z)">
            ↷
          </button>
          <button onClick={() => setHelpOpen((h) => !h)}>? Keys</button>
          <span className={"save " + saveState}>
            {{ saved: "Saved", saving: "Saving…", unsaved: "Unsaved", error: "Save failed!" }[saveState]}
          </span>
        </div>
      </div>
      {allTags.length > 0 && (
        <div className="tagbar">
          <span className="label">Filter:</span>
          {allTags.map(([t, c]) => (
            <button
              key={t}
              className={"tag" + (activeTags.includes(t) ? " on" : "")}
              onClick={() => ui.toggleTag(t)}
            >
              #{t} <small>{c}</small>
            </button>
          ))}
          {activeTags.length > 0 && (
            <button className="pill" onClick={() => setActiveTags([])}>
              Clear
            </button>
          )}
        </div>
      )}
      <div className="canvas" ref={wrapRef}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeClick={(_e, n) => setSelectedId(n.id)}
          onNodeDoubleClick={(_e, n) => ui.startEdit(n.id)}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          nodesConnectable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          disableKeyboardA11y
          panOnScroll
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      {dumpOpen && (
        <BrainDump
          targetText={doc.nodes[selectedId]?.text || "(empty)"}
          onClose={() => setDumpOpen(false)}
          onAdd={(raw) => {
            const target = doc.nodes[selectedId] ? selectedId : viewRoot;
            update((d) => brainDump(d, target, raw));
            setSelectedId(target);
            setDumpOpen(false);
          }}
        />
      )}
      {helpOpen && <Help onClose={() => setHelpOpen(false)} />}
    </UICtx.Provider>
  );
}

function BrainDump({
  targetText,
  onAdd,
  onClose,
}: {
  targetText: string;
  onAdd: (raw: string) => void;
  onClose: () => void;
}) {
  const [val, setVal] = useState("");
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Brain dump</h3>
        <p className="hint">
          One thought per line. Indent a line (Tab or spaces) to nest it under the line above. Add
          #tags anywhere. Everything lands under <b>{targetText}</b>.
        </p>
        <textarea
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={"call dentist #health\nfinish report #work\n  slides\n  numbers\nbuy milk"}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onAdd(val);
            if (e.key === "Tab") {
              e.preventDefault();
              const el = e.currentTarget;
              const s = el.selectionStart;
              const next = val.slice(0, s) + "  " + val.slice(el.selectionEnd);
              setVal(next);
              requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
            }
          }}
        />
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onAdd(val)}>
            Add to map (⌘Enter)
          </button>
        </div>
      </div>
    </div>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["Tab", "New child"],
    ["Enter", "New sibling"],
    ["E or F2 / double-click", "Edit text"],
    ["While editing: Enter / Tab / Esc", "Save / save + new child / cancel"],
    ["Delete / Backspace", "Delete node (and its children)"],
    ["Arrow keys", "Move around"],
    ["Alt + ↑ / ↓", "Reorder among siblings"],
    ["Space", "Collapse / expand"],
    ["X", "Done / not done"],
    ["F", "Focus on node (F again on the focused node goes up)"],
    ["Esc", "Leave focus / clear tag filter"],
    ["B", "Brain dump under the selected node"],
    ["⌘Z / ⇧⌘Z", "Undo / redo"],
    ["Drag a node onto another", "Move it there"],
    ["Write #tag in text", "Tag it, then filter from the bar"],
  ];
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Keyboard</h3>
        <table className="keys">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
