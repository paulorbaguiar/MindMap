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
  LIFECYCLES,
  lifecycleOf,
  mapLinks,
  normalize,
  SHAPES,
  th,
  thing,
  toggleLink,
  touch,
  TYPES,
  typeInfo,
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
  type Library,
  type Thing,
  type World,
} from "./model";
import { MindNode, UICtx, type MindFlowNode, type UIState } from "./MindNode";

const nodeTypes = { mind: MindNode };
const LAST_KEY = "mindmap:lastMap";
const HIDE_TAGS_KEY = "mindmap:hideTags";
const SHOW_ACTIONS_KEY = "mindmap:showActions";
const readFlag = (key: string) => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const writeFlag = (key: string, v: boolean) => {
  try {
    localStorage.setItem(key, v ? "1" : "0");
  } catch {}
};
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
  const [world, setWorld] = useState<World | null>(null);
  const [places, setPlaces] = useState<api.Places>({});
  const [error, setError] = useState<string | null>(null);
  // The library of things is shared by every map. The open editor keeps this
  // ref current, and it is what gets saved.
  const libRef = useRef<Library | null>(null);
  const getLib = useCallback(() => libRef.current!, []);
  const onLib = useCallback((lib: Library) => void (libRef.current = lib), []);
  const refreshPlaces = useCallback(async () => setPlaces(await api.loadPlaces()), []);

  const open = useCallback(async (id: string) => {
    try {
      libRef.current ??= await api.loadLibrary();
      const map = await api.loadMap(id);
      const w: World = { map, lib: structuredClone(libRef.current) };
      normalize(w);
      libRef.current = w.lib;
      setPlaces(await api.loadPlaces());
      setWorld(w);
      localStorage.setItem(LAST_KEY, id);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const createMap = useCallback(async (title = "New map") => {
    libRef.current ??= await api.loadLibrary();
    const lib = structuredClone(libRef.current);
    const m = newMap(lib, title);
    libRef.current = lib;
    await api.save(m, lib);
    setMaps(await api.listMaps());
    await open(m.id);
  }, [open]);

  useEffect(() => {
    (async () => {
      try {
        libRef.current = await api.loadLibrary();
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
    refreshPlaces();
    if (world?.map.id === m.id) {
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
            <li key={m.id} className={m.id === world?.map.id ? "active" : ""}>
              <span className="map-title" onClick={() => m.id !== world?.map.id && open(m.id)}>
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
        {world && (
          <ReactFlowProvider key={world.map.id}>
            <Editor
              initial={world}
              onTitle={onTitle}
              getLib={getLib}
              onLib={onLib}
              maps={maps}
              places={places}
              refreshPlaces={refreshPlaces}
              openMap={open}
            />
          </ReactFlowProvider>
        )}
      </main>
    </div>
  );
}

// ---------------------------------------------------------------- Editor

function Editor({
  initial,
  onTitle,
  getLib,
  onLib,
  maps,
  places,
  refreshPlaces,
  openMap,
}: {
  initial: World;
  onTitle: (id: string, t: string) => void;
  getLib: () => Library;
  onLib: (lib: Library) => void;
  maps: api.MapMeta[];
  places: api.Places;
  refreshPlaces: () => Promise<void>;
  openMap: (id: string) => void;
}) {
  const [w, setDocState] = useState(initial);
  const doc = w.map; // the placements on this map (structure); things live in w.lib
  const docRef = useRef(initial);
  const past = useRef<World[]>([]);
  const future = useRef<World[]>([]);
  const [, bump] = useState(0); // re-render after undo stack changes

  const initRoot = initial.map.rootId;
  const [selectedId, setSelectedState] = useState<string>(initRoot);
  // a brand-new map starts with its title ready to be typed over
  const isNewMap = thing(initial, initRoot).text === "New map" && initial.map.nodes[initRoot].children.length <= 1;
  const [editingId, setEditingState] = useState<string | null>(isNewMap ? initRoot : null);
  // Refs mirror these so the key handler never sees a stale value when keys
  // arrive faster than React re-renders.
  const selectedRef = useRef(initRoot);
  const editingRef = useRef<string | null>(isNewMap ? initRoot : null);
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
  const [hideArchived, setHideArchived] = useState(false);
  const [hideTags, setHideTagsState] = useState(() => readFlag(HIDE_TAGS_KEY));
  const setHideTags = (v: boolean) => {
    setHideTagsState(v);
    writeFlag(HIDE_TAGS_KEY, v);
  };
  // the optional action layer (checkboxes, done): off unless switched on
  const [showActions, setShowActionsState] = useState(() => readFlag(SHOW_ACTIONS_KEY));
  const setShowActions = (v: boolean) => {
    setShowActionsState(v);
    writeFlag(SHOW_ACTIONS_KEY, v);
    if (!v) setHideDone(false);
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
  const update = useCallback(<T,>(fn: (d: World) => T, history = true): T => {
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
      await api.save(docRef.current.map, getLib(), keepalive);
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
    onLib(w.lib);
    setSaveState("unsaved");
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => flush(), 400);
    onTitle(doc.id, thing(w, doc.rootId).text);
  }, [w, doc, flush, onTitle, onLib]);
  useEffect(() => {
    const onUnload = () => {
      if (saveTimer.current !== undefined) api.save(docRef.current.map, getLib(), true);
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
    for (const id of Object.keys(doc.nodes))
      for (const t of new Set(tagsOf(thing(w, id).text))) counts.set(t, (counts.get(t) || 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [w, doc]);

  const matchSet = useMemo(() => {
    if (!activeTags.length) return null;
    const s = new Set<string>();
    for (const n of Object.values(doc.nodes)) {
      if (!tagsOf(thing(w, n.id).text).some((t) => activeTags.includes(t))) continue;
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
  }, [w, doc, activeTags]);

  const visible = useCallback(
    (id: string) =>
      id === viewRoot ||
      ((!hideDone || !thing(w, id).done) &&
        (!hideArchived || lifecycleOf(thing(w, id)) !== "archived") &&
        (!matchSet || matchSet.has(id))),
    [w, viewRoot, hideDone, hideArchived, matchSet],
  );

  const positions = useMemo(() => place(w, viewRoot, visible), [w, viewRoot, visible]);
  const links = useMemo(() => mapLinks(w), [w]);

  const [nodes, setNodes, onNodesChange] = useNodesState<MindFlowNode>([]);
  const [syncTick, setSyncTick] = useState(0);
  useEffect(() => {
    const out: MindFlowNode[] = [];
    const linkCounts = new Map<string, number>();
    for (const l of links)
      for (const e of [l.a, l.b]) linkCounts.set(e, (linkCounts.get(e) || 0) + 1);
    const now = Date.now();
    for (const [id, p] of positions) {
      const n = doc.nodes[id];
      const t = thing(w, id);
      const ti = typeInfo(t.type);
      const hidden = n.children.filter((c) => !positions.has(c));
      out.push({
        id,
        type: "mind",
        position: { x: p.x, y: p.y },
        draggable: id !== viewRoot,
        data: {
          text: t.text,
          done: !!t.done,
          collapsed: !!n.collapsed,
          hasKids: n.children.length > 0,
          hiddenCount: n.collapsed
            ? countDescendants(doc, id)
            : hidden.reduce((a, c) => a + 1 + countDescendants(doc, c), 0),
          isRoot: id === viewRoot,
          checkbox: showActions && !!t.checkbox,
          color: t.color,
          shape: t.shape ?? "rounded",
          lifecycle: lifecycleOf(t),
          typeLabel: ti.key === "generic" ? "" : ti.label,
          notes: [t.leftOff && "Where I left off: " + t.leftOff, t.notes].filter(Boolean).join("\n\n"),
          isTopic: n.children.length > 0 || n.parentId === doc.rootId,
          isInbox: n.kind === "inbox",
          ageDays: t.touchedAt ? Math.floor((now - Date.parse(t.touchedAt)) / DAY) : 0,
          linkCount: linkCounts.get(id) || 0,
        },
      });
    }
    setNodes(out);
  }, [positions, w, doc, links, viewRoot, setNodes, syncTick, showActions]);

  const edges: Edge[] = useMemo(() => {
    const out: Edge[] = [];
    const hOf = (id: string) => estHeight(thing(w, id).text);
    const lc = (id: string) => lifecycleOf(thing(w, id));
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
            opacity: lc(id) === "paused" ? 0.45 : lc(id) === "archived" ? 0.25 : 1,
          },
        });
      }
    }
    // free links: dotted, drawn only when both ends are on screen
    for (const l of links) {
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
  }, [positions, w, doc, links, viewRoot]);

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
      rf.setCenter(p.x + NODE_W / 2, p.y + estHeight(doc.nodes[selectedId] ? thing(w, selectedId).text : "") / 2, {
        zoom,
        duration: 200,
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, positions]);

  // ---- actions ----------------------------------------------------------
  const createAndEdit = useCallback(
    (fn: (d: World) => string) => {
      // a bubble just created and left empty is dropped before making the next one
      const prev = freshId.current;
      if (prev && editingRef.current === prev) {
        const pn = docRef.current.map.nodes[prev];
        if (pn && !thing(docRef.current, prev).text && !pn.children.length) {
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
      const n = docRef.current.map.nodes[id];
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
      if (text !== thing(docRef.current, id).text)
        update((d) => {
          th(d, id).text = text;
          touch(d, id);
        }, !fresh);
      if (then === "child") createAndEdit((d) => addChild(d, id));
      if (then === "sibling" && id !== viewRoot) createAndEdit((d) => addSibling(d, id));
    },
    cancelEdit: (id) => {
      setEditingId(null);
      if (freshId.current === id) {
        freshId.current = null;
        const n = docRef.current.map.nodes[id];
        if (n && !thing(docRef.current, id).text && !n.children.length) {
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
        const nn = th(d, id);
        nn.done = !nn.done;
        if (nn.done) nn.checkbox = true;
        touch(d, id);
      }),
    toggleCollapse: (id) =>
      update((d) => void (d.map.nodes[id].collapsed = !d.map.nodes[id].collapsed)),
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

  /** Does this thing also sit on another map? (Then removing it here keeps it.) */
  const elsewhere = (thingId: string) => (places[thingId] ?? []).some((m) => m !== doc.id);

  const deleteNode = (id: string) => {
    const n = docRef.current.map.nodes[id];
    if (!n.parentId || id === viewRoot) return;
    const sibs = docRef.current.map.nodes[n.parentId].children;
    const i = sibs.indexOf(id);
    const nextSel = sibs[i + 1] ?? sibs[i - 1] ?? n.parentId;
    update((d) => remove(d, id, elsewhere));
    setSelectedId(nextSel);
  };

  /** Change fields of the thing behind one bubble and mark it as touched. */
  const setField = (id: string, patch: Partial<Thing>) =>
    update((d) => {
      const t = th(d, id) as Record<string, unknown>;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete t[k];
        else t[k] = v;
      }
      touch(d, id);
    });

  /** Also show the selected thing on another map. */
  const showIn = async (mapId: string) => {
    const tid = docRef.current.map.nodes[selectedRef.current]?.thingId;
    if (!tid) return;
    try {
      await flush(); // the thing must be saved before another map can point at it
      await api.placeOn(mapId, tid);
      await refreshPlaces();
    } catch {
      setSaveState("error");
    }
  };

  const startLink = (id: string) => {
    setLinkFrom(id);
  };
  const finishLink = (to: string) => {
    const from = linkFrom;
    setLinkFrom(null);
    if (from && from !== to && docRef.current.map.nodes[from]) update((d) => toggleLink(d, from, to));
  };

  /** Make a bubble visible (clear focus/filters, expand its ancestors) and select it. */
  const reveal = (id: string) => {
    const dw = docRef.current;
    const d = dw.map;
    if (!d.nodes[id]) return;
    setFocusId(null);
    setActiveTags([]);
    if (thing(dw, id).done) setHideDone(false);
    if (lifecycleOf(thing(dw, id)) === "archived") setHideArchived(false);
    let needsExpand = false;
    for (let c = d.nodes[id].parentId; c; c = d.nodes[c].parentId) {
      if (d.nodes[c].collapsed) needsExpand = true;
      if (lifecycleOf(thing(dw, c)) === "archived") setHideArchived(false);
    }
    if (needsExpand)
      update((dd) => {
        for (let c = dd.map.nodes[id].parentId; c; c = dd.map.nodes[c].parentId) dd.map.nodes[c].collapsed = false;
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
      const dw = docRef.current;
      const d = dw.map;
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
          if (showActions && sel !== d.rootId) ui.toggleDone(sel);
          break;
        case "l":
          if (linkFrom) setLinkFrom(null);
          else if (sel !== d.rootId) startLink(sel);
          break;
        case "i":
          setCaptureOpen(true);
          break;
        case "p":
          if (sel !== d.rootId)
            setField(sel, { lifecycle: lifecycleOf(thing(dw, sel)) === "paused" ? undefined : "paused" });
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
          if (e.altKey) update((dd) => reorder(dd.map, sel, dir));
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
      if (isWithin(docRef.current.map, nd.id, skip)) continue;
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
      if (nd.id !== node.id && isWithin(docRef.current.map, nd.id, node.id)) kids.set(nd.id, { ...nd.position });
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
      if (docRef.current.map.nodes[node.id].parentId !== t) {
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
          d.map.nodes[node.id].x = x;
          d.map.nodes[node.id].y = y;
          shiftDescendants(d.map, node.id, dx, dy);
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
      d.map.nodes[id].x = Math.round(pt.x - NODE_W / 2);
      d.map.nodes[id].y = Math.round(pt.y - 19);
      return id;
    });
  };
  const addBubble = () => {
    const d = docRef.current.map;
    createAndEdit((dd) => addChild(dd, d.nodes[selectedRef.current] ? selectedRef.current : viewRoot));
  };
  const hasFreePositions = useMemo(() => [...positions.keys()].some((id) => doc.nodes[id].x != null), [positions, doc]);

  // ---- render -----------------------------------------------------------
  const crumbs: { id: string; text: string }[] = [];
  for (let c: string | null = viewRoot; c; c = doc.nodes[c].parentId) crumbs.unshift({ id: c, text: thing(w, c).text });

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
            onClick={() => update((d) => clearPositions(d.map, viewRoot))}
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
          <label className="chkbox" title="Checkboxes and done items. Off: they're hidden everywhere (nothing is lost).">
            <input type="checkbox" checked={showActions} onChange={(e) => setShowActions(e.target.checked)} />
            Show actions
          </label>
          {showActions && (
            <label className="chkbox">
              <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
              Hide done
            </label>
          )}
          <label className="chkbox">
            <input type="checkbox" checked={hideArchived} onChange={(e) => setHideArchived(e.target.checked)} />
            Hide archived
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
          Click another bubble to link it with <b>{thing(w, linkFrom).text || "(empty)"}</b> (clicking an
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
            update((d) => void (d.lib.links = d.lib.links.filter((x) => x.id !== id)));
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
          w={w}
          id={selectedId}
          isRoot={selectedId === doc.rootId}
          links={links}
          showActions={showActions}
          maps={maps}
          placedOn={places[doc.nodes[selectedId].thingId] ?? []}
          onShowIn={showIn}
          onOpenMap={async (mapId) => {
            await flush();
            openMap(mapId);
          }}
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
          targetText={(doc.nodes[selectedId] && thing(w, selectedId).text) || "(empty)"}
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
              addChild(d, inbox, text, undefined, { lifecycle: "unsorted" });
            })
          }
        />
      )}
      {forgotOpen && (
        <Forgot
          w={w}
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
    ["X", "Done / not done (only when “Show actions” is on)"],
    ["P", "Pause / resume"],
    ["L, then click a bubble", "Link / unlink two bubbles (dotted line)"],
    ["I", "Quick capture into the Inbox"],
    ["F", "Focus on node (F again on the focused node goes up)"],
    ["Esc", "Leave focus / clear tag filter"],
    ["B", "Brain dump under the selected node"],
    ["⌘Z / ⇧⌘Z", "Undo / redo"],
    ["Side panel", "Type, where I left off, details, lifecycle, notes, looks, links, other maps"],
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

/** A text box that saves when you leave it (or switch bubbles), not on every key. */
function SavedText({
  value,
  onSave,
  placeholder,
  multiline,
  className,
}: {
  value: string;
  onSave: (v: string | undefined) => void;
  placeholder?: string;
  multiline?: boolean;
  className?: string;
}) {
  const [val, setVal] = useState(value);
  const valRef = useRef(val);
  valRef.current = val;
  const saved = useRef(value);
  const save = () => {
    const v = valRef.current.trim() ? valRef.current : "";
    if (v === (saved.current ?? "")) return;
    saved.current = v;
    onSave(v || undefined);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => saveRef.current(), []);
  const props = {
    className,
    value: val,
    placeholder,
    onBlur: save,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setVal(e.target.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === "Escape" || (!multiline && e.key === "Enter")) (e.target as HTMLElement).blur();
    },
  };
  return multiline ? <textarea {...props} /> : <input type="text" {...props} />;
}

function Panel({
  w,
  id,
  isRoot,
  links: allLinks,
  showActions,
  setField,
  onTouch,
  onLink,
  onUnlink,
  onGo,
  maps,
  placedOn,
  onShowIn,
  onOpenMap,
}: {
  w: World;
  id: string;
  isRoot: boolean;
  links: { a: string; b: string }[];
  showActions: boolean;
  setField: (id: string, patch: Partial<Thing>) => void;
  onTouch: () => void;
  onLink: () => void;
  onUnlink: (other: string) => void;
  onGo: (id: string) => void;
  maps: api.MapMeta[];
  /** ids of the maps this thing is saved on (from the server; may lag a moment) */
  placedOn: string[];
  onShowIn: (mapId: string) => void;
  onOpenMap: (mapId: string) => void;
}) {
  const doc = w.map;
  const n = doc.nodes[id];
  const t = thing(w, id);
  const ti = typeInfo(t.type);
  const isInbox = n.kind === "inbox";
  const special = isRoot || isInbox; // map titles and inboxes aren't real things

  const links = allLinks
    .filter((l) => l.a === id || l.b === id)
    .map((l) => (l.a === id ? l.b : l.a))
    .filter((o) => doc.nodes[o]);

  const otherMaps = maps.filter((m) => m.id !== doc.id);
  const onMaps = otherMaps.filter((m) => placedOn.includes(m.id));
  const notOnMaps = otherMaps.filter((m) => !placedOn.includes(m.id));

  return (
    <aside className="panel">
      <div className="panel-title">{t.text || "(empty)"}</div>
      {!special && (
        <>
          <div className="row-label">Type</div>
          <div className="seg">
            {TYPES.map((ty) => (
              <button
                key={ty.key}
                className={ti.key === ty.key ? "on" : ""}
                onClick={() => setField(id, { type: ty.key === "generic" ? undefined : ty.key })}
              >
                {ty.label}
              </button>
            ))}
          </div>

          <div className="row-label">Where I left off</div>
          <SavedText
            multiline
            className="notes leftoff"
            value={t.leftOff ?? ""}
            placeholder="So future you can pick it up again…"
            onSave={(v) => setField(id, { leftOff: v })}
          />

          {ti.fields.map((f) => (
            <label key={f.key} className="field">
              <span className="row-label">{f.label}</span>
              <SavedText
                value={t.fields?.[f.key] ?? ""}
                onSave={(v) => {
                  const fields = { ...(t.fields ?? {}) };
                  if (v) fields[f.key] = v;
                  else delete fields[f.key];
                  setField(id, { fields: Object.keys(fields).length ? fields : undefined });
                }}
              />
            </label>
          ))}

          <div className="row-label">Lifecycle</div>
          <div className="seg">
            {LIFECYCLES.map((lc) => (
              <button
                key={lc.key}
                title={lc.hint}
                className={lifecycleOf(t) === lc.key ? "on" : ""}
                onClick={() => setField(id, { lifecycle: lc.key === "ongoing" ? undefined : lc.key })}
              >
                {lc.label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="row-label">Notes</div>
      <SavedText
        multiline
        className="notes"
        value={t.notes ?? ""}
        placeholder="A few lines about this…"
        onSave={(v) => setField(id, { notes: v })}
      />

      {!isRoot && (
        <>
          {showActions && (
            <label className="chkbox">
              <input
                type="checkbox"
                checked={!!t.checkbox}
                onChange={(e) => setField(id, { checkbox: e.target.checked || undefined, done: e.target.checked ? t.done : undefined })}
              />
              Show checkbox
            </label>
          )}

          <div className="row-label">Color</div>
          <div className="swatches">
            <button
              className={"sw" + (!t.color ? " on" : "")}
              style={{ background: "#fff" }}
              title="none"
              onClick={() => setField(id, { color: undefined })}
            />
            {Object.entries(COLORS).map(([k, c]) => (
              <button
                key={k}
                className={"sw" + (t.color === k ? " on" : "")}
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
                className={(t.shape ?? "rounded") === sh ? "on" : ""}
                onClick={() => setField(id, { shape: sh === "rounded" ? undefined : sh })}
              >
                {sh}
              </button>
            ))}
          </div>

          <div className="row-label">Links</div>
          {links.length === 0 && <div className="muted">No links yet.</div>}
          <ul className="links">
            {links.map((o) => (
              <li key={o}>
                <span className="go" onClick={() => onGo(o)}>
                  {thing(w, o).text || "(empty)"}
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

      {!special && (
        <>
          <div className="row-label">Appears on</div>
          <ul className="links">
            <li>
              <span className="muted">This map</span>
            </li>
            {onMaps.map((m) => (
              <li key={m.id}>
                <span className="go" title="Open that map" onClick={() => onOpenMap(m.id)}>
                  {m.title || "Untitled"}
                </span>
              </li>
            ))}
          </ul>
          {notOnMaps.length > 0 && (
            <select
              className="show-in"
              value=""
              onChange={(e) => e.target.value && onShowIn(e.target.value)}
              title="Put this same thing on another map too. Editing it anywhere changes it everywhere."
            >
              <option value="">Also show in…</option>
              {notOnMaps.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title || "Untitled"}
                </option>
              ))}
            </select>
          )}
          {onMaps.length > 0 && (
            <div className="muted small">
              Delete removes it from this map only. It stays on the other maps.
            </div>
          )}
        </>
      )}

      <div className="row-label">Last touched</div>
      <div className="muted">
        {ago(t.touchedAt)} <button onClick={onTouch}>Still on my mind</button>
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
  w,
  onClose,
  onGo,
  setField,
  onTouch,
}: {
  w: World;
  onClose: () => void;
  onGo: (id: string) => void;
  setField: (id: string, patch: Partial<Thing>) => void;
  onTouch: (id: string) => void;
}) {
  const [weeks, setWeeks] = useState(3);
  const doc = w.map;
  const list = forgotten(w, weeks * 7);
  const path = (id: string) => {
    const out: string[] = [];
    for (let c = doc.nodes[id].parentId; c && c !== doc.rootId; c = doc.nodes[c].parentId)
      out.unshift(thing(w, c).text || "(empty)");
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
          (counting everything inside them). Archived and done bubbles are left out.
        </p>
        {list.length === 0 ? (
          <p className="muted">Nothing forgotten. Nice.</p>
        ) : (
          <ul className="forgot">
            {list.map(({ id, last }) => {
              const n = thing(w, id);
              const paused = lifecycleOf(n) === "paused";
              return (
                <li key={id}>
                  <div className="f-main" onClick={() => onGo(id)}>
                    <b>{n.text || "(empty)"}</b>
                    <small>
                      {path(id) && <>{path(id)} · </>}
                      {Math.floor((Date.now() - last) / DAY)} days{paused ? " · paused" : ""}
                    </small>
                  </div>
                  <button title="Mark as touched today" onClick={() => onTouch(id)}>
                    Still on my mind
                  </button>
                  {!paused && <button onClick={() => setField(id, { lifecycle: "paused" })}>Pause</button>}
                  <button onClick={() => setField(id, { lifecycle: "archived" })}>Archive</button>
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
