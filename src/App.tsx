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
  COLORS,
  countDescendants,
  dropTag,
  ensureInbox,
  forgotten,
  SHAPES,
  STATUSES,
  toggleLink,
  touch,
  estHeight,
  isWithin,
  place,
  clearPositions,
  shiftDescendants,
  move,
  newMap,
  NODE_W,
  remove,
  reorder,
  tagsOf,
  type MapDoc,
  type MNode,
} from "./model";
import { MindNode, UICtx, type MindFlowNode, type UIState } from "./MindNode";

const nodeTypes = { mind: MindNode };
const LAST_KEY = "mindmap:lastMap";
const HIDE_TAGS_KEY = "mindmap:hideTags";
const DAY = 86400000;

type Pt = { x: number; y: number };
/** Which sides of two bubbles a connecting line should leave from / arrive at. */
function sides(a: Pt, ah: number, b: Pt, bh: number): [string, string] {
  const dx = b.x - a.x;
  const dy = b.y + bh / 2 - (a.y + ah / 2);
  const hGap = Math.abs(dx) - NODE_W; // empty space between them side by side
  const vGap = Math.abs(dy) - (ah + bh) / 2; // and stacked
  if (hGap >= 40 || hGap > vGap) return dx > 0 ? ["s-r", "t-l"] : ["s-l", "t-r"];
  return dy > 0 ? ["s-b", "t-t"] : ["s-t", "t-b"];
}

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
  const isNewMap = initial.nodes[initial.rootId].text === "New map" && initial.nodes[initial.rootId].children.length <= 1;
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
  const [hideDropped, setHideDropped] = useState(false);
  const [hideTags, setHideTagsState] = useState(() => {
    try {
      return localStorage.getItem(HIDE_TAGS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const setHideTags = (v: boolean) => {
    setHideTagsState(v);
    try {
      localStorage.setItem(HIDE_TAGS_KEY, v ? "1" : "0");
    } catch {}
  };
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  /** a link line being dragged out of a bubble's link handle (canvas coordinates) */
  const [linkDrag, setLinkDrag] = useState<{ id: string; from: Pt; to: Pt } | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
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
      ((!hideDone || !doc.nodes[id].done) &&
        (!hideDropped || doc.nodes[id].status !== "dropped") &&
        (!matchSet || matchSet.has(id))),
    [doc, viewRoot, hideDone, hideDropped, matchSet],
  );

  const positions = useMemo(() => place(doc, viewRoot, visible), [doc, viewRoot, visible]);

  const [nodes, setNodes, onNodesChange] = useNodesState<MindFlowNode>([]);
  const [syncTick, setSyncTick] = useState(0);
  useEffect(() => {
    const out: MindFlowNode[] = [];
    const linkCounts = new Map<string, number>();
    for (const l of doc.links)
      for (const e of [l.a, l.b]) linkCounts.set(e, (linkCounts.get(e) || 0) + 1);
    const now = Date.now();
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
          checkbox: !!n.checkbox,
          color: n.color,
          shape: n.shape ?? "rounded",
          status: n.status ?? "active",
          notes: n.notes ?? "",
          isTopic: n.children.length > 0 || n.parentId === doc.rootId,
          isInbox: n.kind === "inbox",
          ageDays: n.touchedAt ? Math.floor((now - Date.parse(n.touchedAt)) / DAY) : 0,
          linkCount: linkCounts.get(id) || 0,
        },
      });
    }
    setNodes(out);
  }, [positions, doc, viewRoot, setNodes, syncTick]);

  const edges: Edge[] = useMemo(() => {
    const out: Edge[] = [];
    const hOf = (id: string) => estHeight(doc.nodes[id].text);
    for (const id of positions.keys()) {
      const pid = doc.nodes[id].parentId;
      if (id !== viewRoot && pid && positions.has(pid)) {
        const [sh, th] = sides(positions.get(pid)!, hOf(pid), positions.get(id)!, hOf(id));
        out.push({
          id: `${pid}-${id}`,
          source: pid,
          sourceHandle: sh,
          target: id,
          targetHandle: th,
          type: "default",
          selectable: false,
          style: {
            stroke: "#7d879c",
            strokeWidth: pid === viewRoot ? 3 : doc.nodes[id].children.length ? 2.2 : 1.5,
            opacity: doc.nodes[id].status === "paused" ? 0.45 : doc.nodes[id].status === "dropped" ? 0.25 : 1,
          },
        });
      }
    }
    // free links: dotted, drawn only when both ends are on screen
    for (const l of doc.links) {
      if (!positions.has(l.a) || !positions.has(l.b)) continue;
      const [sh, th] = sides(positions.get(l.a)!, hOf(l.a), positions.get(l.b)!, hOf(l.b));
      out.push({
        id: "link-" + l.id,
        source: l.a,
        sourceHandle: sh,
        target: l.b,
        targetHandle: th,
        type: "default",
        selectable: false,
        interactionWidth: 14,
        label: "×",
        labelStyle: { fill: "#b5651d", fontWeight: 700, fontSize: 15, cursor: "pointer" },
        labelBgStyle: { fill: "#fff3e3" },
        labelBgPadding: [4, 1],
        labelBgBorderRadius: 8,
        style: { stroke: "#d0812b", strokeWidth: 2, strokeDasharray: "3 5", cursor: "pointer" },
      });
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
      // a bubble just created and left empty is dropped before making the next one
      const prev = freshId.current;
      if (prev && editingRef.current === prev) {
        const pn = docRef.current.nodes[prev];
        if (pn && !pn.text && !pn.children.length) {
          const p = past.current.pop();
          if (p) {
            docRef.current = p;
            setDocState(p);
          }
        }
        freshId.current = null;
      }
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
    hideTags,
    linkFrom,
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
      if (text !== n.text)
        update((d) => {
          d.nodes[id].text = text;
          touch(d, id);
        }, !fresh);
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
    toggleDone: (id) =>
      update((d) => {
        const nn = d.nodes[id];
        nn.done = !nn.done;
        if (nn.done) nn.checkbox = true;
        touch(d, id);
      }),
    toggleCollapse: (id) =>
      update((d) => void (d.nodes[id].collapsed = !d.nodes[id].collapsed)),
    toggleTag: (t) =>
      setActiveTags((a) => (a.includes(t) ? a.filter((x) => x !== t) : [...a, t])),
    beginLinkDrag: (id, e) => {
      const box = wrapRef.current?.getBoundingClientRect();
      if (!box) return;
      const dot = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const from = { x: dot.left + dot.width / 2 - box.left, y: dot.top + dot.height / 2 - box.top };
      setLinkDrag({ id, from, to: { x: e.clientX - box.left, y: e.clientY - box.top } });
      setSelectedId(id);
    },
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

  /** Change fields of one bubble and mark it as touched. */
  const setField = (id: string, patch: Partial<MNode>) =>
    update((d) => {
      Object.assign(d.nodes[id], patch);
      touch(d, id);
    });

  const startLink = (id: string) => {
    setLinkFrom(id);
  };
  const finishLink = (to: string) => {
    const from = linkFrom;
    setLinkFrom(null);
    if (from && from !== to && docRef.current.nodes[from]) update((d) => toggleLink(d, from, to));
  };

  /** Make a bubble visible (clear focus/filters, expand its ancestors) and select it. */
  const reveal = (id: string) => {
    const d = docRef.current;
    if (!d.nodes[id]) return;
    setFocusId(null);
    setActiveTags([]);
    if (d.nodes[id].done) setHideDone(false);
    let needsExpand = false;
    for (let c = d.nodes[id].parentId; c; c = d.nodes[c].parentId) {
      if (d.nodes[c].collapsed) needsExpand = true;
      if (d.nodes[c].status === "dropped" || d.nodes[id].status === "dropped") setHideDropped(false);
    }
    if (needsExpand)
      update((dd) => {
        for (let c = dd.nodes[id].parentId; c; c = dd.nodes[c].parentId) dd.nodes[c].collapsed = false;
      }, false);
    setSelectedId(id);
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
      if (editingId || dumpOpen || captureOpen || tgt.closest("input, textarea, [contenteditable]")) return;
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
        case "l":
          if (linkFrom) setLinkFrom(null);
          else if (sel !== d.rootId) startLink(sel);
          break;
        case "i":
          setCaptureOpen(true);
          break;
        case "p":
          if (sel !== d.rootId) setField(sel, { status: n.status === "paused" ? "active" : "paused" });
          break;
        case "f":
          if (sel !== viewRoot) setFocusId(sel);
          else if (focusId) setFocusId(d.nodes[focusId].parentId === d.rootId ? null : d.nodes[focusId].parentId);
          break;
        case "Escape":
          if (helpOpen) setHelpOpen(false);
          else if (linkFrom) setLinkFrom(null);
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

  // ---- dragging -------------------------------------------------------
  // Drop on empty space: the bubble (and what hangs under it) stays where dropped.
  // Drop onto another bubble: it moves under that bubble.
  /** bubble under a screen point, ignoring `skip` and everything under it */
  const targetAt = (clientX: number, clientY: number, skip: string) => {
    const pt = rf.screenToFlowPosition({ x: clientX, y: clientY });
    for (const nd of rf.getNodes()) {
      if (isWithin(docRef.current, nd.id, skip)) continue;
      const w = nd.measured?.width ?? NODE_W;
      const h = nd.measured?.height ?? 40;
      if (pt.x >= nd.position.x && pt.x <= nd.position.x + w && pt.y >= nd.position.y && pt.y <= nd.position.y + h)
        return nd.id;
    }
    return null;
  };
  const pointer = (e: MouseEvent | TouchEvent) =>
    "touches" in e ? e.changedTouches[0] : e;

  const dragStart = useRef<{ id: string; at: Pt; kids: Map<string, Pt> } | null>(null);
  const onNodeDragStart: OnNodeDrag<MindFlowNode> = (_e, node) => {
    const kids = new Map<string, Pt>();
    for (const nd of rf.getNodes())
      if (nd.id !== node.id && isWithin(docRef.current, nd.id, node.id)) kids.set(nd.id, { ...nd.position });
    dragStart.current = { id: node.id, at: { ...node.position }, kids };
  };
  const onNodeDrag: OnNodeDrag<MindFlowNode> = (e, node) => {
    const p = pointer(e);
    const t = targetAt(p.clientX, p.clientY, node.id);
    if (t !== dropRef.current) {
      dropRef.current = t;
      setDropTargetId(t);
    }
    // carry the bubbles hanging under it along
    const st = dragStart.current;
    if (st && st.id === node.id && st.kids.size) {
      const dx = node.position.x - st.at.x;
      const dy = node.position.y - st.at.y;
      setNodes((ns) =>
        ns.map((nd) => {
          const k = st.kids.get(nd.id);
          return k ? { ...nd, position: { x: k.x + dx, y: k.y + dy } } : nd;
        }),
      );
    }
  };
  const onNodeDragStop: OnNodeDrag<MindFlowNode> = (_e, node) => {
    const t = dropRef.current;
    const st = dragStart.current;
    dropRef.current = null;
    dragStart.current = null;
    setDropTargetId(null);
    if (t) {
      if (docRef.current.nodes[node.id].parentId !== t) {
        update((d) => move(d, node.id, t));
        setSelectedId(node.id);
        return;
      }
    } else if (st && st.id === node.id) {
      const x = Math.round(node.position.x);
      const y = Math.round(node.position.y);
      const dx = x - st.at.x;
      const dy = y - st.at.y;
      if (dx || dy) {
        update((d) => {
          d.nodes[node.id].x = x;
          d.nodes[node.id].y = y;
          shiftDescendants(d, node.id, dx, dy);
          touch(d, node.id);
        });
        setSelectedId(node.id);
        return;
      }
    }
    setSyncTick((x) => x + 1); // nothing changed: put everything back
  };

  // link line dragged out of a bubble's handle
  useEffect(() => {
    if (!linkDrag) return;
    const move = (e: PointerEvent) => {
      const box = wrapRef.current!.getBoundingClientRect();
      setLinkDrag((ld) => ld && { ...ld, to: { x: e.clientX - box.left, y: e.clientY - box.top } });
      const t = targetAt(e.clientX, e.clientY, "\u0000");
      const tt = t === linkDrag.id ? null : t;
      if (tt !== dropRef.current) {
        dropRef.current = tt;
        setDropTargetId(tt);
      }
    };
    const up = () => {
      const from = linkDrag.id;
      const to = dropRef.current;
      dropRef.current = null;
      setDropTargetId(null);
      setLinkDrag(null);
      if (to && to !== from) update((d) => toggleLink(d, from, to));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkDrag?.id]);

  /** New bubble under the view root, placed where the user clicked. */
  const addAt = (clientX: number, clientY: number) => {
    const pt = rf.screenToFlowPosition({ x: clientX, y: clientY });
    createAndEdit((d) => {
      const id = addChild(d, viewRoot);
      d.nodes[id].x = Math.round(pt.x - NODE_W / 2);
      d.nodes[id].y = Math.round(pt.y - 19);
      return id;
    });
  };
  const addBubble = () => {
    const d = docRef.current;
    createAndEdit((dd) => addChild(dd, d.nodes[selectedRef.current] ? selectedRef.current : viewRoot));
  };
  const hasFreePositions = useMemo(() => [...positions.keys()].some((id) => doc.nodes[id].x != null), [positions, doc]);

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
          <button className="primary" onClick={addBubble} title="Add a bubble under the selected one (Tab). Right-click a bubble does the same.">
            + Add bubble
          </button>
          <button
            disabled={!hasFreePositions}
            onClick={() => update((d) => clearPositions(d, viewRoot))}
            title="Put every bubble back in the automatic layout (undo with ⌘Z)"
          >
            Tidy up
          </button>
          <button onClick={() => setCaptureOpen(true)} title="Quick capture to Inbox (I)">
            + Inbox (I)
          </button>
          <button onClick={() => setDumpOpen(true)}>Brain dump (B)</button>
          <button onClick={() => setForgotOpen(true)}>What did I forget?</button>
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
          <label className="chkbox">
            <input type="checkbox" checked={hideDropped} onChange={(e) => setHideDropped(e.target.checked)} />
            Hide dropped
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
            <span key={t} className={"tag" + (activeTags.includes(t) ? " on" : "")}>
              <span onClick={() => ui.toggleTag(t)}>
                #{t} <small>{c}</small>
              </span>
              <button
                className="tag-x"
                title={`Remove #${t} from every bubble`}
                onClick={() => {
                  if (!confirm(`Remove #${t} from ${c} bubble(s)? (Undo with ⌘Z)`)) return;
                  update((d) => dropTag(d, t));
                  setActiveTags((a) => a.filter((x) => x !== t));
                }}
              >
                ×
              </button>
            </span>
          ))}
          {activeTags.length > 0 && (
            <button className="pill" onClick={() => setActiveTags([])}>
              Clear
            </button>
          )}
          <label className="chkbox hide-tags">
            <input type="checkbox" checked={hideTags} onChange={(e) => setHideTags(e.target.checked)} />
            Hide tags on bubbles
          </label>
        </div>
      )}
      {linkFrom && doc.nodes[linkFrom] && (
        <div className="linkbar">
          Click another bubble to link it with <b>{doc.nodes[linkFrom].text || "(empty)"}</b> (clicking an
          already linked bubble unlinks it). <button onClick={() => setLinkFrom(null)}>Cancel (Esc)</button>
        </div>
      )}
      <div className="work">
      <div
        className="canvas"
        ref={wrapRef}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).classList.contains("react-flow__pane")) addAt(e.clientX, e.clientY);
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeClick={(_e, n) => (linkFrom ? finishLink(n.id) : setSelectedId(n.id))}
          onNodeDoubleClick={(_e, n) => ui.startEdit(n.id)}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          nodeDragThreshold={4}
          onNodeContextMenu={(e, n) => {
            e.preventDefault();
            createAndEdit((d) => addChild(d, n.id));
          }}
          onPaneContextMenu={(e) => {
            e.preventDefault();
            addAt(e.clientX, e.clientY);
          }}
          onEdgeClick={(_e, edge) => {
            if (!edge.id.startsWith("link-")) return;
            const id = edge.id.slice(5);
            update((d) => {
              const l = d.links.find((x) => x.id === id);
              if (l) toggleLink(d, l.a, l.b);
            });
          }}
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
        {linkDrag && (
          <svg className="link-drag">
            <line x1={linkDrag.from.x} y1={linkDrag.from.y} x2={linkDrag.to.x} y2={linkDrag.to.y} />
          </svg>
        )}
      </div>
      {doc.nodes[selectedId] && (
        <Panel
          key={selectedId}
          doc={doc}
          id={selectedId}
          isRoot={selectedId === doc.rootId}
          setField={setField}
          onTouch={() => update((d) => touch(d, selectedId))}
          onLink={() => startLink(selectedId)}
          onUnlink={(other) => update((d) => toggleLink(d, selectedId, other))}
          onGo={reveal}
        />
      )}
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
      {captureOpen && (
        <Capture
          onClose={() => setCaptureOpen(false)}
          onAdd={(text) =>
            update((d) => {
              const inbox = ensureInbox(d);
              addChild(d, inbox, text);
            })
          }
        />
      )}
      {forgotOpen && (
        <Forgot
          doc={doc}
          onClose={() => setForgotOpen(false)}
          onGo={(id) => {
            setForgotOpen(false);
            reveal(id);
          }}
          setField={setField}
          onTouch={(id) => update((d) => touch(d, id))}
        />
      )}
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
    ["+ Add bubble / Tab", "New bubble under the selected one"],
    ["Right-click a bubble", "New bubble connected to it"],
    ["Double-click or right-click empty space", "New bubble right there"],
    ["Drag a bubble to empty space", "It stays where you drop it (what hangs under it comes along)"],
    ["Drag a bubble onto another", "Move it under that bubble (also how you sort the Inbox)"],
    ["Drag the small dot under a bubble onto another", "Link / unlink them (dotted line)"],
    ["Click the × on a dotted line", "Unlink"],
    ["Tidy up", "Put everything back in the automatic layout"],
    ["Tab", "New child"],
    ["Enter", "New sibling"],
    ["E or F2 / double-click", "Edit text"],
    ["While editing: Enter / Tab / Esc", "Save / save + new child / cancel"],
    ["Delete / Backspace", "Delete node (and its children)"],
    ["Arrow keys", "Move around"],
    ["Alt + ↑ / ↓", "Reorder among siblings"],
    ["Space", "Collapse / expand"],
    ["X", "Done / not done (shows the checkbox)"],
    ["P", "Pause / resume the bubble"],
    ["L, then click a bubble", "Link / unlink two bubbles (dotted line)"],
    ["I", "Quick capture into the Inbox"],
    ["F", "Focus on node (F again on the focused node goes up)"],
    ["Esc", "Leave focus / clear tag filter"],
    ["B", "Brain dump under the selected node"],
    ["⌘Z / ⇧⌘Z", "Undo / redo"],
    ["Side panel", "Checkbox, color, shape, status, notes, links of the selected bubble"],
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

// ---------------------------------------------------------------- side panel

const ago = (iso?: string) => {
  if (!iso) return "never";
  const d = Math.floor((Date.now() - Date.parse(iso)) / DAY);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

function Panel({
  doc,
  id,
  isRoot,
  setField,
  onTouch,
  onLink,
  onUnlink,
  onGo,
}: {
  doc: MapDoc;
  id: string;
  isRoot: boolean;
  setField: (id: string, patch: Partial<MNode>) => void;
  onTouch: () => void;
  onLink: () => void;
  onUnlink: (other: string) => void;
  onGo: (id: string) => void;
}) {
  const n = doc.nodes[id];
  const [notes, setNotes] = useState(n.notes ?? "");
  const notesRef = useRef(notes);
  notesRef.current = notes;
  // save notes when leaving the box or switching bubbles
  const saveNotes = useCallback(() => {
    const v = notesRef.current.trim() ? notesRef.current : "";
    if (v !== (doc.nodes[id]?.notes ?? "")) setField(id, { notes: v || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, doc]);
  const saveRef = useRef(saveNotes);
  saveRef.current = saveNotes;
  useEffect(() => () => saveRef.current(), []);

  const links = doc.links
    .filter((l) => l.a === id || l.b === id)
    .map((l) => (l.a === id ? l.b : l.a))
    .filter((o) => doc.nodes[o]);

  return (
    <aside className="panel">
      <div className="panel-title">{n.text || "(empty)"}</div>
      {!isRoot && (
        <>
          <label className="chkbox">
            <input
              type="checkbox"
              checked={!!n.checkbox}
              onChange={(e) => setField(id, { checkbox: e.target.checked, done: e.target.checked ? n.done : false })}
            />
            Show checkbox
          </label>

          <div className="row-label">Status</div>
          <div className="seg">
            {STATUSES.map((st) => (
              <button
                key={st}
                className={(n.status ?? "active") === st ? "on" : ""}
                onClick={() => setField(id, { status: st === "active" ? undefined : st })}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="row-label">Color</div>
          <div className="swatches">
            <button
              className={"sw" + (!n.color ? " on" : "")}
              style={{ background: "#fff" }}
              title="none"
              onClick={() => setField(id, { color: undefined })}
            />
            {Object.entries(COLORS).map(([k, c]) => (
              <button
                key={k}
                className={"sw" + (n.color === k ? " on" : "")}
                style={{ background: c.bg, borderColor: c.border }}
                title={k}
                onClick={() => setField(id, { color: k })}
              />
            ))}
          </div>

          <div className="row-label">Shape</div>
          <div className="seg">
            {SHAPES.map((sh) => (
              <button
                key={sh}
                className={(n.shape ?? "rounded") === sh ? "on" : ""}
                onClick={() => setField(id, { shape: sh === "rounded" ? undefined : sh })}
              >
                {sh}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="row-label">Notes</div>
      <textarea
        className="notes"
        value={notes}
        placeholder="A few lines about this…"
        onChange={(e) => setNotes(e.target.value)}
        onBlur={saveNotes}
        onKeyDown={(e) => {
          if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
        }}
      />

      {!isRoot && (
        <>
          <div className="row-label">Links</div>
          {links.length === 0 && <div className="muted">No links yet.</div>}
          <ul className="links">
            {links.map((o) => (
              <li key={o}>
                <span className="go" onClick={() => onGo(o)}>
                  {doc.nodes[o].text || "(empty)"}
                </span>
                <button title="Unlink" onClick={() => onUnlink(o)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <button onClick={onLink}>Link to another bubble (L)</button>
        </>
      )}

      <div className="row-label">Last touched</div>
      <div className="muted">
        {ago(n.touchedAt)} <button onClick={onTouch}>Still on my mind</button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- quick capture

function Capture({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  const [val, setVal] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Capture to Inbox</h3>
        <p className="hint">Type a thought and press Enter. Sort it later by dragging it out of the Inbox.</p>
        <input
          className="capture"
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && val.trim()) {
              onAdd(val.trim());
              setAdded((a) => [...a, val.trim()]);
              setVal("");
            }
          }}
        />
        {added.length > 0 && (
          <ul className="captured">
            {added.map((t, i) => (
              <li key={i}>✓ {t}</li>
            ))}
          </ul>
        )}
        <div className="modal-actions">
          <button onClick={onClose}>Done (Esc)</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- what did I forget?

function Forgot({
  doc,
  onClose,
  onGo,
  setField,
  onTouch,
}: {
  doc: MapDoc;
  onClose: () => void;
  onGo: (id: string) => void;
  setField: (id: string, patch: Partial<MNode>) => void;
  onTouch: (id: string) => void;
}) {
  const [weeks, setWeeks] = useState(3);
  const list = forgotten(doc, weeks * 7);
  const path = (id: string) => {
    const out: string[] = [];
    for (let c = doc.nodes[id].parentId; c && c !== doc.rootId; c = doc.nodes[c].parentId)
      out.unshift(doc.nodes[c].text || "(empty)");
    return out.join(" › ");
  };
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>What did I forget?</h3>
        <p className="hint">
          Bubbles nobody touched for{" "}
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[1, 2, 3, 4, 8, 12].map((w) => (
              <option key={w} value={w}>
                {w} week{w > 1 ? "s" : ""}
              </option>
            ))}
          </select>{" "}
          (counting everything inside them). Dropped and done bubbles are left out.
        </p>
        {list.length === 0 ? (
          <p className="muted">Nothing forgotten. Nice.</p>
        ) : (
          <ul className="forgot">
            {list.map(({ id, last }) => {
              const n = doc.nodes[id];
              return (
                <li key={id}>
                  <div className="f-main" onClick={() => onGo(id)}>
                    <b>{n.text || "(empty)"}</b>
                    <small>
                      {path(id) && <>{path(id)} · </>}
                      {Math.floor((Date.now() - last) / DAY)} days{n.status === "paused" ? " · paused" : ""}
                    </small>
                  </div>
                  <button title="Mark as touched today" onClick={() => onTouch(id)}>
                    Still on my mind
                  </button>
                  {n.status !== "paused" && (
                    <button onClick={() => setField(id, { status: "paused" })}>Pause</button>
                  )}
                  <button onClick={() => setField(id, { status: "dropped" })}>Drop</button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
