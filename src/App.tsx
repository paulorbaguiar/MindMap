import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DUR, navTransition, reducedMotion, revealFrom, spring, usePresence } from "./motion";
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
  bubbleBox,
  colorOf,
  toneVars,
  countDescendants,
  dropTag,
  areaOfMap,
  capture,
  deleteThing,
  ensureAreas,
  nodeOfThing,
  nowIso,
  pickRediscover,
  placeThing,
  isArchived,
  mapLinks,
  normalize,
  pinnedModule,
  setStatus,
  statusOf,
  templateOf,
  th,
  thing,
  toggleLink,
  touch,
  isWithin,
  place,
  freeSides,
  hasRoom,
  rootSides,
  SIDE_NAMES,
  type Side,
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
import { ColorPicker, SavedText, starterModule, TemplateManager, ThingEditor, type EditThing } from "./modules";
import { shapeFor } from "./shapes";
import { Logo } from "./Logo";
import { Splash, useSplash } from "./Splash";
import { MindNode, UICtx, type MindFlowNode, type UIState } from "./MindNode";
import { Atlas, CaptureBox, Rediscover, rediscoverPatch, SearchBox, ThingCard, type RediscoverAction } from "./Views";

const nodeTypes = { mind: MindNode };
const LAST_KEY = "mindmap:lastMap";
const HIDE_TAGS_KEY = "mindmap:hideTags";
const THEME_KEY = "mindmap:theme";
export type ThemePref = "system" | "light" | "dark";
/** Light / dark / follow the Mac, remembered on this Mac. */
function useTheme(): [ThemePref, "light" | "dark", (p: ThemePref, from?: { x: number; y: number }) => void] {
  const [pref, setPref] = useState<ThemePref>(() => {
    try {
      const v = localStorage.getItem(THEME_KEY);
      return v === "light" || v === "dark" ? v : "system";
    } catch {
      return "system";
    }
  });
  const mq = useMemo(() => window.matchMedia("(prefers-color-scheme: dark)"), []);
  const [sysDark, setSysDark] = useState(mq.matches);
  useEffect(() => {
    const on = () => setSysDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [mq]);
  const resolved = pref === "system" ? (sysDark ? "dark" : "light") : pref;
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
  }, [resolved]);
  const set = (p: ThemePref, from?: { x: number; y: number }) => {
    const apply = () => {
      flushSync(() => setPref(p));
      document.documentElement.dataset.theme = p === "system" ? (mq.matches ? "dark" : "light") : p;
    };
    const next = p === "system" ? (mq.matches ? "dark" : "light") : p;
    if (from && next !== resolved) revealFrom(from.x, from.y, apply);
    else setPref(p);
    try {
      localStorage.setItem(THEME_KEY, p);
    } catch {}
  };
  return [pref, resolved, set];
}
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
type Box = { w: number; h: number };
/** Which sides of two bubbles a connecting line should leave from / arrive at. */
function sides(a: Pt, ab: Box, b: Pt, bb: Box): [string, string] {
  const ah = ab.h;
  const bh = bb.h;
  const dx = b.x + bb.w / 2 - (a.x + ab.w / 2);
  const dy = b.y + bh / 2 - (a.y + ah / 2);
  const hGap = Math.abs(dx) - (ab.w + bb.w) / 2; // empty space between them side by side
  const vGap = Math.abs(dy) - (ah + bh) / 2; // and stacked
  if (hGap >= 40 || hGap > vGap) return dx > 0 ? ["s-r", "t-l"] : ["s-l", "t-r"];
  return dy > 0 ? ["s-b", "t-t"] : ["s-t", "t-b"];
}

// ---------------------------------------------------------------- App shell

export type EditorApi = {
  update: (fn: (w: World) => void) => void;
  world: () => World;
  flush: () => Promise<void>;
  /** select (and reveal) the bubble showing this thing, if it's on this map */
  selectThing: (thingId: string) => boolean;
};
type View = "atlas" | "rediscover" | "map";

/** Set fields on a thing; undefined removes a field. */
function applyPatch(t: Thing, patch: Partial<Thing>) {
  const rec = t as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete rec[k];
    else rec[k] = v;
  }
}

export default function App() {
  const splash = useSplash();
  const [maps, setMaps] = useState<api.MapMeta[]>([]);
  const [view, setView] = useState<View>("atlas");
  const [world, setWorld] = useState<World | null>(null);
  const [action, setAction] = useState<{ select?: string; place?: string }>({});
  const [places, setPlaces] = useState<api.Places>({});
  const [error, setError] = useState<string | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cardId, setCardId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [themePref, , setThemePref] = useTheme();
  const [, setTick] = useState(0);
  // The library of things is shared by every map. The open editor keeps this
  // ref current (and saves it); without an open map the App saves it itself.
  const libRef = useRef<Library | null>(null);
  const editorApi = useRef<EditorApi | null>(null);
  const lastMap = useRef<string | null>(null);
  const getLib = useCallback(() => libRef.current!, []);
  const onLib = useCallback((lib: Library) => {
    libRef.current = lib;
    setTick((x) => x + 1);
  }, []);
  const refreshPlaces = useCallback(async () => setPlaces(await api.loadPlaces()), []);
  const lib = libRef.current;

  /** Change the library: through the open map's editor (so ⌘Z works), else directly. */
  const mutateLib = useCallback((fn: (lib: Library) => void) => {
    if (editorApi.current) return editorApi.current.update((w) => fn(w.lib));
    const next = structuredClone(libRef.current!);
    fn(next);
    libRef.current = next;
    setTick((x) => x + 1);
    api.saveLibrary(next).catch((e) => setError("Saving failed: " + String(e)));
  }, []);

  /** Ids of the maps a thing sits on (the open map counts as it is right now). */
  const whereIs = (thingId: string) => {
    let ids = places[thingId] ?? [];
    const ed = editorApi.current;
    if (ed) {
      const w = ed.world();
      const here = nodeOfThing(w.map, thingId) !== undefined;
      ids = ids.filter((m) => m !== w.map.id);
      if (here) ids = [w.map.id, ...ids];
    }
    return ids;
  };

  const open = useCallback(async (id: string, act: { select?: string; place?: string } = {}) => {
    try {
      libRef.current ??= await api.loadLibrary();
      if (editorApi.current) await editorApi.current.flush();
      editorApi.current = null;
      const map = await api.loadMap(id);
      const w: World = { map, lib: structuredClone(libRef.current) };
      normalize(w);
      libRef.current = w.lib;
      setPlaces(await api.loadPlaces());
      navTransition(() =>
        flushSync(() => {
          setAction(act);
          setWorld(w);
          setView("map");
        }),
      );
      lastMap.current = id;
      localStorage.setItem(LAST_KEY, id);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const goView = useCallback(
    async (v: "atlas" | "rediscover") => {
      if (editorApi.current) await editorApi.current.flush();
      editorApi.current = null;
      navTransition(() =>
        flushSync(() => {
          setWorld(null);
          setView(v);
        }),
      );
      refreshPlaces();
    },
    [refreshPlaces],
  );

  const createMap = useCallback(
    async (title = "New map", areaId?: string) => {
      libRef.current ??= await api.loadLibrary();
      if (editorApi.current) await editorApi.current.flush();
      const next = structuredClone(libRef.current);
      const m = newMap(next, title);
      if (areaId) next.areas?.find((a) => a.id === areaId)?.mapIds.push(m.id);
      libRef.current = next;
      await api.save(m, next);
      setMaps(await api.listMaps());
      await open(m.id);
    },
    [open],
  );

  useEffect(() => {
    (async () => {
      try {
        libRef.current = await api.loadLibrary();
        libRef.current.unsorted ??= [];
        const list = await api.listMaps();
        if (!list.length) return createMap("My mind");
        setMaps(list);
        lastMap.current = localStorage.getItem(LAST_KEY);
        if (!libRef.current.areas) mutateLib((l) => void ensureAreas(l));
        else setTick((x) => x + 1);
        refreshPlaces();
      } catch (e) {
        setError("Can't reach the MindMap server. Is it running? " + String(e));
      }
    })();
  }, [createMap, mutateLib, refreshPlaces]);

  const onTitle = useCallback((id: string, title: string) => {
    setMaps((ms) => ms.map((m) => (m.id === id ? { ...m, title } : m)));
  }, []);

  const del = async (m: api.MapMeta) => {
    if (!confirm(`Delete "${m.title}"? (It moves to data/trash, so it can be recovered.)`)) return;
    const wasOpen = world?.map.id === m.id;
    if (wasOpen) await goView("atlas");
    mutateLib((l) => l.areas?.forEach((a) => (a.mapIds = a.mapIds.filter((x) => x !== m.id))));
    await api.deleteMap(m.id);
    setMaps(await api.listMaps());
    refreshPlaces();
  };

  /** Show a thing: on its map if it sits on one, else on its card. */
  const openThing = (thingId: string) => {
    setSearchOpen(false);
    const where = whereIs(thingId);
    const ed = editorApi.current;
    if (ed && where[0] === ed.world().map.id) ed.selectThing(thingId);
    else if (where.length) open(where[0], { select: thingId });
    else setCardId(thingId);
  };

  const doCapture = (text: string) =>
    mutateLib((l) => {
      capture(l, text);
    });

  // app-wide shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "n" && !e.shiftKey) (e.preventDefault(), setCaptureOpen(true));
      else if (k === "k") (e.preventDefault(), editorApi.current?.flush().then(refreshPlaces), setSearchOpen(true));
      else if (k === "1") (e.preventDefault(), goView("atlas"));
      else if (k === "2") (e.preventDefault(), goView("rediscover"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goView, refreshPlaces]);

  const areaOf = (thingId: string) => {
    const m = (places[thingId] ?? [])[0];
    if (!m) return "unsorted";
    return (lib && areaOfMap(lib, m)?.id) ?? m;
  };

  const unsorted = (lib?.unsorted ?? []).map((id) => lib!.things[id]).filter(Boolean);
  // maps in the sidebar, grouped by Atlas area
  const mapGroups = useMemo(() => {
    const groups: { id: string; name: string; maps: api.MapMeta[] }[] = [];
    const filed = new Set<string>();
    for (const a of lib?.areas ?? []) {
      const ms = a.mapIds.map((id) => maps.find((m) => m.id === id)).filter((m): m is api.MapMeta => !!m);
      ms.forEach((m) => filed.add(m.id));
      if (ms.length) groups.push({ id: a.id, name: a.name, maps: ms });
    }
    const rest = maps.filter((m) => !filed.has(m.id));
    if (rest.length) groups.push({ id: "-", name: lib?.areas?.length ? "Not in an area" : "Maps", maps: rest });
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maps, lib, lib?.areas]);
  const card = cardId && lib?.things[cardId];
  const rediscoverProps = lib && {
    lib,
    maps,
    whereIs,
    pick: (n: number, exclude: Set<string>) => pickRediscover(libRef.current!, areaOf, n, exclude),
    markShown: (ids: string[]) =>
      mutateLib((l) => {
        const now = nowIso();
        for (const id of ids) if (l.things[id]) l.things[id].shownAt = now;
      }),
    onAction: (id: string, a: RediscoverAction) => {
      if (a === "open") return openThing(id);
      const patch = rediscoverPatch(a);
      if (patch) mutateLib((l) => l.things[id] && applyPatch(l.things[id], patch));
    },
  };

  return (
    <>
    {splash.phase !== "gone" && <Splash phase={splash.phase} onSkip={splash.skip} />}
    <div className={"app" + (splash.phase === "leaving" ? " app-enter" : splash.phase === "show" ? " app-waiting" : "")}>
      <aside className="sidebar">
        <div className="brand">
          <Logo size={34} gap="var(--surface-1)" />
          MindMap
        </div>
        <button className="fab-extended" onClick={() => setCaptureOpen(true)} title="Quick capture into Unsorted">
          <span className="ic">✎</span> Capture <kbd>⌘N</kbd>
        </button>
        <nav className="side-nav">
          <button className={view === "atlas" ? "on" : ""} onClick={() => goView("atlas")}>
            <span className="ic">◉</span> Atlas <kbd>⌘1</kbd>
          </button>
          <button className={view === "rediscover" ? "on" : ""} onClick={() => goView("rediscover")}>
            <span className="ic">✺</span> Rediscover <kbd>⌘2</kbd>
          </button>
          <button onClick={() => (editorApi.current?.flush().then(refreshPlaces), setSearchOpen(true))}>
            <span className="ic">⌕</span> Search <kbd>⌘K</kbd>
          </button>
          <button onClick={() => setTemplatesOpen(true)}>
            <span className="ic">◈</span> Categories
          </button>
        </nav>
        <div className="side-maps">
          {mapGroups.map((g) => (
            <section key={g.id}>
              <div className="side-sec">{g.name}</div>
              <ul>
                {g.maps.map((m) => (
                  <li key={m.id} className={view === "map" && m.id === world?.map.id ? "active" : ""}>
                    <span className="map-title" data-morph onClick={() => (view !== "map" || m.id !== world?.map.id) && open(m.id)}>
                      <svg className="map-shape" viewBox="0 0 100 100" aria-hidden>
                        <path d={shapeFor(m.id)} />
                      </svg>
                      {m.title || "Untitled"}
                    </span>
                    <button className="del" title="Delete map" onClick={() => del(m)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <button className="text-btn new-map" onClick={() => createMap()}>
            + New map
          </button>
        </div>
        <div className="unsorted-box" id="unsorted">
          <div className="unsorted-head">
            Unsorted <span className="count" key={unsorted.length}>{unsorted.length}</span>
          </div>
          {unsorted.length === 0 ? (
            <p className="side-hint">Everything you capture with ⌘N lands here. Drag it onto a map later.</p>
          ) : (
            <ul className="unsorted">
              {unsorted.map((t) => (
                <li
                  key={t.id}
                  draggable
                  title={view === "map" ? "Drag onto the map (or onto a bubble) to place it" : "Click to open"}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(THING_MIME, t.id);
                    e.dataTransfer.effectAllowed = "copyMove";
                  }}
                  onClick={() => setCardId(t.id)}
                >
                  {t.text || "(empty)"}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="theme-switch" role="group" aria-label="Theme">
          {(
            [
              ["light", "☀︎", "Light"],
              ["system", "◐", "Follow the Mac"],
              ["dark", "☾", "Dark"],
            ] as const
          ).map(([k, icon, label]) => (
            <button key={k} className={themePref === k ? "on" : ""} title={label} onClick={(e) => setThemePref(k, { x: e.clientX, y: e.clientY })}>
              {icon}
            </button>
          ))}
        </div>
      </aside>
      <main className="main">
        {error && <div className="error">{error}</div>}
        {view === "map" && world && (
          <div className="screen" key={"map:" + world.map.id}>
          <ReactFlowProvider>
            <Editor
              initial={world}
              action={action}
              apiRef={editorApi}
              onTitle={onTitle}
              getLib={getLib}
              onLib={onLib}
              maps={maps}
              places={places}
              refreshPlaces={refreshPlaces}
              openMap={(id) => open(id)}
              onCapture={() => setCaptureOpen(true)}
              onSearch={() => (editorApi.current?.flush().then(refreshPlaces), setSearchOpen(true))}
              onManageTemplates={() => setTemplatesOpen(true)}
              areaName={(lib && areaOfMap(lib, world.map.id)?.name) || ""}
            />
          </ReactFlowProvider>
          </div>
        )}
        {view === "atlas" && lib && rediscoverProps && (
          <div className="screen" key="atlas">
          <Atlas
            areas={lib.areas ?? []}
            maps={maps}
            lib={lib}
            places={places}
            rediscover={rediscoverProps}
            unsortedCount={unsorted.length}
            onOpenMap={(id) => open(id)}
            onNewMap={(areaId) => createMap("New map", areaId)}
            setAreas={(fn) => mutateLib((l) => fn(ensureAreas(l)))}
            onShowUnsorted={() => document.getElementById("unsorted")?.scrollIntoView({ behavior: "smooth" })}
          />
          </div>
        )}
        {view === "rediscover" && rediscoverProps && (
          <div className="screen" key="rediscover">
            <Rediscover {...rediscoverProps} />
          </div>
        )}
      </main>
      {captureOpen && <CaptureBox onAdd={doCapture} onClose={() => setCaptureOpen(false)} />}
      {searchOpen && lib && (
        <SearchBox lib={lib} maps={maps} whereIs={whereIs} onPick={openThing} onClose={() => setSearchOpen(false)} />
      )}
      {templatesOpen && lib && <TemplateManager lib={lib} mutate={mutateLib} onClose={() => setTemplatesOpen(false)} />}
      {card && lib && (
        <ThingCard
          key={card.id}
          thing={card}
          lib={lib}
          maps={maps}
          mapIds={whereIs(card.id)}
          edit={(fn) =>
            mutateLib((l) => {
              const t = l.things[card.id];
              if (!t) return;
              fn(t, l);
              t.touchedAt = nowIso();
            })
          }
          onManageTemplates={() => setTemplatesOpen(true)}
          onOpenOn={(mapId) => {
            setCardId(null);
            open(mapId, { select: card.id });
          }}
          onPutOn={(mapId) => {
            setCardId(null);
            open(mapId, { place: card.id });
          }}
          onDelete={() => {
            setCardId(null);
            mutateLib((l) => deleteThing(l, card.id));
          }}
          onClose={() => setCardId(null)}
        />
      )}
    </div>
    </>
  );
}

const THING_MIME = "application/x-mindmap-thing";

// ---------------------------------------------------------------- Editor

function Editor({
  initial,
  action,
  apiRef,
  onCapture,
  onTitle,
  getLib,
  onLib,
  maps,
  places,
  refreshPlaces,
  openMap,
  onManageTemplates,
  onSearch,
  areaName,
}: {
  initial: World;
  /** on opening: select this thing, or place this thing on the map first */
  action: { select?: string; place?: string };
  apiRef: React.MutableRefObject<EditorApi | null>;
  onCapture: () => void;
  onTitle: (id: string, t: string) => void;
  getLib: () => Library;
  onLib: (lib: Library) => void;
  maps: api.MapMeta[];
  places: api.Places;
  refreshPlaces: () => Promise<void>;
  openMap: (id: string) => void;
  onManageTemplates: () => void;
  onSearch: () => void;
  /** Atlas area this map is filed under ("" if none) */
  areaName: string;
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
  const [hideArchived, setHideArchived] = useState(false);
  const [hideTags, setHideTagsState] = useState(() => readFlag(HIDE_TAGS_KEY));
  const setHideTags = (v: boolean) => {
    setHideTagsState(v);
    writeFlag(HIDE_TAGS_KEY, v);
  };
  /** bubbles whose module stack is open (not saved: every map opens with them closed) */
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  /** a link line being dragged out of a bubble's link handle (canvas coordinates) */
  const [linkDrag, setLinkDrag] = useState<{ id: string; from: Pt; to: Pt } | null>(null);
  /** right-click menu: on a bubble (id) or on empty space (at) */
  const [menu, setMenu] = useState<{ x: number; y: number; id?: string; at?: Pt } | null>(null);
  const [dumpOpen, setDumpOpen] = useState(false);
  /** the Details sheet (template, size, color, links, other maps) */
  const [detailsOpen, setDetailsOpen] = useState(false);
  const details = usePresence(detailsOpen, DUR.exit);
  const [moreOpen, setMoreOpen] = useState<{ x: number; y: number } | null>(null);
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
      ((!hideArchived || !isArchived(thing(w, id))) && (!matchSet || matchSet.has(id))),
    [w, viewRoot, hideArchived, matchSet],
  );

  const positions = useMemo(() => place(w, viewRoot, visible), [w, viewRoot, visible]);
  const links = useMemo(() => mapLinks(w), [w]);

  const [nodes, setNodes, onNodesChange] = useNodesState<MindFlowNode>([]);
  const [syncTick, setSyncTick] = useState(0);
  const tweenRef = useRef(0);
  const lastViewRoot = useRef<string | null>(null);
  const [leavingEdges, setLeavingEdges] = useState<Edge[]>([]);
  useEffect(() => () => cancelAnimationFrame(tweenRef.current), []);
  useEffect(() => {
    const out: MindFlowNode[] = [];
    const linkCounts = new Map<string, number>();
    for (const l of links)
      for (const e of [l.a, l.b]) linkCounts.set(e, (linkCounts.get(e) || 0) + 1);
    const now = Date.now();
    for (const [id, p] of positions) {
      const n = doc.nodes[id];
      const t = thing(w, id);
      const tpl = templateOf(w.lib, t);
      const isRoot = id === viewRoot;
      const mods = t.kind ? [] : t.modules ?? [];
      const open = expanded.has(id) && !t.kind;
      const hidden = n.children.filter((c) => !positions.has(c));
      const sideInfo: Partial<Record<Side, { count: number; hidden: boolean }>> = {};
      if (id === doc.rootId && isRoot) {
        const rs = rootSides(doc, id);
        for (const [k, sd] of rs) {
          const e = (sideInfo[sd] ??= { count: 0, hidden: !!n.hiddenSides?.includes(sd) });
          e.count += 1 + countDescendants(doc, k);
        }
      }
      const room: Side[] = isRoot
        ? id === doc.rootId
          ? freeSides(doc, id)
          : hasRoom(doc, id) ? ["r"] : []
        : hasRoom(doc, id) ? [p.dir] : [];
      out.push({
        id,
        type: "mind",
        position: { x: p.x, y: p.y },
        draggable: id !== viewRoot,
        dragHandle: undefined,
        zIndex: open ? 1000 : undefined,
        className: open ? "is-open" : undefined,
        data: {
          text: t.text,
          collapsed: !!n.collapsed,
          hasKids: n.children.length > 0,
          hiddenCount: n.collapsed
            ? countDescendants(doc, id)
            : hidden.reduce((a, c) => a + 1 + countDescendants(doc, c), 0),
          isRoot,
          color: colorOf(w.lib, t),
          size: t.size,
          archived: isArchived(t),
          status: statusOf(t),
          typeLabel: tpl?.name ?? "",
          modules: mods,
          pinned: t.kind ? undefined : pinnedModule(t),
          expanded: open,
          notes: t.notes ?? "",
          isTopic: n.children.length > 0 || n.parentId === doc.rootId,
          isInbox: n.kind === "inbox",
          ageDays: t.touchedAt ? Math.floor((now - Date.parse(t.touchedAt)) / DAY) : 0,
          linkCount: linkCounts.get(id) || 0,
          dir: p.dir,
          room,
          sideInfo,
        },
      });
    }
    // glide bubbles from where they are now to their new place; new ones grow out of their parent
    const prevNodes = rf.getNodes() as MindFlowNode[];
    const before = new Map(prevNodes.map((nd) => [nd.id, nd.position]));
    const from = new Map<string, { x: number; y: number }>();
    let moves = false;
    // keep each bubble's measured size, or React Flow forgets where its handles are
    // and hides every line until it measures again (lines blinking out mid-motion)
    // keep the order bubbles were drawn in: moving a bubble in the page restarts its animations
    const prevIdx = new Map(prevNodes.map((nd, i) => [nd.id, i]));
    const byPrev = (a: MindFlowNode, b: MindFlowNode) => (prevIdx.get(a.id) ?? 1e9) - (prevIdx.get(b.id) ?? 1e9);
    out.sort(byPrev);
    const measured = new Map(prevNodes.map((nd) => [nd.id, nd.measured]));
    for (const nd of out) if (measured.get(nd.id)) nd.measured = measured.get(nd.id);
    const sameView = lastViewRoot.current === viewRoot;
    lastViewRoot.current = viewRoot;
    const motion = !reducedMotion();
    if (before.size && motion) {
      for (const nd of out) {
        let p = before.get(nd.id);
        if (!p) {
          for (let c = doc.nodes[nd.id]?.parentId; c && !p; c = doc.nodes[c]?.parentId) p = before.get(c);
        }
        if (p && (Math.abs(p.x - nd.position.x) > 1 || Math.abs(p.y - nd.position.y) > 1)) {
          from.set(nd.id, p);
          moves = true;
        }
      }
    }
    // new bubbles bloom one after another (a whole map on open, a branch when unfolded)
    if (motion) {
      const fresh = out.filter((nd) => !before.has(nd.id) || prevNodes.find((x) => x.id === nd.id)?.className?.includes("is-leaving"));
      const d0 = Math.min(...fresh.map((nd) => positions.get(nd.id)?.depth ?? 0));
      // ring by ring outward from where the branch starts, a touch apart within a ring
      fresh.forEach((nd, k) => {
        const ring = (positions.get(nd.id)?.depth ?? 0) - d0;
        nd.style = { "--d": Math.min(ring * 90 + (k % 6) * 14, 520) + "ms" } as React.CSSProperties;
      });
    }
    // bubbles that went away stay a moment to leave: folded ones slide back into
    // the bubble that hides them, deleted ones pop where they were
    const outIds = new Set(out.map((nd) => nd.id));
    const ghosts: MindFlowNode[] = [];
    if (motion && sameView)
      for (const nd of prevNodes) {
        if (outIds.has(nd.id) || nd.className?.includes("is-leaving")) continue;
        let into: { x: number; y: number } | undefined;
        if (doc.nodes[nd.id])
          for (let c = doc.nodes[nd.id].parentId; c && !into; c = doc.nodes[c]?.parentId) into = out.find((o) => o.id === c)?.position;
        ghosts.push({
          ...nd,
          className: "is-leaving " + (into ? "folding" : "popping"),
          draggable: false,
          selectable: false,
          zIndex: -1,
          position: into ?? nd.position,
          data: { ...nd.data, expanded: false },
        });
        if (into) from.set(nd.id, nd.position);
        moves = true;
      }
    cancelAnimationFrame(tweenRef.current);
    if (!moves) {
      setNodes(out);
      return;
    }
    if (ghosts.length) {
      const gone = new Set(ghosts.map((g) => g.id));
      setLeavingEdges(
        rf
          .getEdges()
          .filter((e) => gone.has(e.target) && String(e.className ?? "").includes("tree-edge"))
          .map((e) => ({ ...e, className: "tree-edge edge-leaving" })),
      );
      window.setTimeout(() => setLeavingEdges([]), DUR.default);
    }
    const all = [...out, ...ghosts].sort(byPrev);
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / DUR.default);
      const e = spring(k);
      setNodes(
        k >= 1
          ? out
          : all.map((nd) => {
              const f = from.get(nd.id);
              if (!f) return nd;
              return { ...nd, position: { x: f.x + (nd.position.x - f.x) * e, y: f.y + (nd.position.y - f.y) * e } };
            }),
      );
      if (k < 1) tweenRef.current = requestAnimationFrame(step);
    };
    tweenRef.current = requestAnimationFrame(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, w, doc, links, viewRoot, setNodes, syncTick, expanded]);

  const edges: Edge[] = useMemo(() => {
    const out: Edge[] = [];
    const hOf = (id: string) => bubbleBox(thing(w, id));
    const faded = (id: string) => {
      const t = thing(w, id);
      return isArchived(t) ? 0.25 : statusOf(t) === "paused" || statusOf(t) === "dropped" ? 0.45 : 1;
    };
    for (const id of positions.keys()) {
      const pid = doc.nodes[id].parentId;
      if (id !== viewRoot && pid && positions.has(pid)) {
        const dir = positions.get(id)!.dir;
        const [sh, th] = ({ r: ["s-r", "t-l"], l: ["s-l", "t-r"], b: ["s-b", "t-t"], t: ["s-t", "t-b"] } as const)[dir];
        out.push({
          id: `${pid}-${id}`,
          source: pid,
          sourceHandle: sh,
          target: id,
          targetHandle: th,
          type: "default",
          className: "tree-edge",
          selectable: false,
          style: {
            stroke: toneVars(colorOf(w.lib, thing(w, id)))["--line"],
            strokeWidth: pid === viewRoot ? 4.5 : doc.nodes[id].children.length ? 3.5 : 3,
            strokeLinecap: "round",
            // a line leaving from under an open card would run along it: fade it
            opacity: expanded.has(pid) ? Math.min(0.25, faded(id)) : faded(id),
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
        labelStyle: { fill: "var(--on-surface-v)", fontWeight: 700, fontSize: 15, cursor: "pointer" },
        labelBgStyle: { fill: "var(--surface-3)" },
        labelBgPadding: [6, 2],
        labelBgBorderRadius: 10,
        style: { stroke: "var(--outline)", strokeWidth: 3, strokeDasharray: "0.5 9", strokeLinecap: "round", cursor: "pointer" },
      });
    }
    // lines of bubbles on their way out fade with them
    for (const e of leavingEdges) if (!out.some((o) => o.id === e.id)) out.push(e);
    return out;
  }, [positions, w, doc, links, viewRoot, expanded, leavingEdges]);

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
    const bb = doc.nodes[selectedId] ? bubbleBox(thing(w, selectedId)) : { w: NODE_W, h: 40 };
    const cx = sx + (bb.w / 2) * zoom;
    const cy = sy + 20 * zoom;
    if (cx < 0 || cy < 0 || cx > box.width || cy > box.height)
      rf.setCenter(p.x + bb.w / 2, p.y + bb.h / 2, {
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

  // ---- adding, within the flower's limits ----------------------------------
  const [notice, setNotice] = useState<string | null>(null);
  const noticeT = useRef<number | undefined>(undefined);
  const say = (msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeT.current);
    noticeT.current = window.setTimeout(() => setNotice(null), 3200);
  };
  const fullMsg = (pid: string, side?: Side) => {
    const map = docRef.current.map;
    if (!map.nodes[pid].parentId)
      return side && freeSides(map, pid).length
        ? `The ${SIDE_NAMES[side]} side is full (2 bubbles). Try another side.`
        : "The main bubble is full: 2 bubbles on each side.";
    return `“${thing(docRef.current, pid).text || "(empty)"}” already has 2 bubbles. Add under one of them.`;
  };
  /** A new child of `pid` (on `side` of the main bubble), if there's room. */
  const addUnder = (pid: string, side?: Side) => {
    if (!hasRoom(docRef.current.map, pid, side)) return say(fullMsg(pid, side));
    createAndEdit((d) => addChild(d, pid, "", undefined, {}, side));
  };
  /** A new bubble next to `id` (same parent), if the parent has room. */
  const addNext = (id: string) => {
    const pid = docRef.current.map.nodes[id]?.parentId;
    if (!pid) return addUnder(id);
    if (!hasRoom(docRef.current.map, pid)) return say(fullMsg(pid));
    createAndEdit((d) => addSibling(d, id));
  };
  /** The side of the main bubble that a point on the canvas lies towards. */
  const sideToward = (pt: { x: number; y: number }): Side => {
    const rp = positions.get(viewRoot);
    const rb = bubbleBox(thing(docRef.current, viewRoot));
    const cx = (rp?.x ?? 0) + rb.w / 2;
    const cy = (rp?.y ?? 0) + rb.h / 2;
    const dx = pt.x - cx;
    const dy = (pt.y - cy) * 2; // bubbles are wide: favour left/right
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "r" : "l") : dy > 0 ? "b" : "t";
  };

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
      if (then === "child") addUnder(id);
      if (then === "sibling" && id !== viewRoot) addNext(id);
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
    toggleExpand: (id) => {
      setSelectedId(id);
      const opening = !expanded.has(id);
      setExpanded((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      });
      if (opening) window.setTimeout(() => revealCard(id), 60);
    },
    editThing: (id) => editThing(id),
    lib: () => docRef.current.lib,
    thingOf: (id) => {
      const n = docRef.current.map.nodes[id];
      return n ? docRef.current.lib.things[n.thingId] : undefined;
    },
    addModule: (id, kind) =>
      update((d) => {
        const t = th(d, id);
        t.modules = [...(t.modules ?? []), starterModule(t, kind)];
        touch(d, id);
      }),
    addChildOf: (id, side) => addUnder(id, side),
    toggleCollapse: (id, side) =>
      update((d) => {
        const n = d.map.nodes[id];
        if (n.parentId) return void (n.collapsed = !n.collapsed);
        // the main bubble folds each side on its own; with no side given, all of them
        n.collapsed = false;
        const used = [...new Set(rootSides(d.map, id).values())];
        const hidden = new Set(n.hiddenSides ?? []);
        const which = side ? [side] : used;
        const fold = side ? !hidden.has(side) : !used.every((x) => hidden.has(x));
        for (const x of which) fold ? hidden.add(x) : hidden.delete(x);
        n.hiddenSides = [...hidden];
        if (!n.hiddenSides.length) delete n.hiddenSides;
      }),
    toggleTag: (t) =>
      setActiveTags((a) => (a.includes(t) ? a.filter((x) => x !== t) : [...a, t])),
    beginLinkDrag: (id, el, clientX, clientY) => {
      const box = wrapRef.current?.getBoundingClientRect();
      if (!box) return;
      const dot = el.getBoundingClientRect();
      const from = { x: dot.left + dot.width / 2 - box.left, y: dot.top + dot.height / 2 - box.top };
      setLinkDrag({ id, from, to: { x: clientX - box.left, y: clientY - box.top } });
      setSelectedId(id);
    },
  };

  /** The bubble the pointer is close to shows its + (and collapse) controls. */
  const nearRef = useRef<Element | null>(null);
  const showNear = (cx: number, cy: number) => {
    let best: Element | null = null;
    let bestD = 64; // px around a bubble that count as "near"
    for (const el of wrapRef.current?.querySelectorAll(".react-flow__node") ?? []) {
      const r = el.getBoundingClientRect();
      const dx = Math.max(r.left - cx, 0, cx - r.right);
      const dy = Math.max(r.top - cy, 0, cy - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = el;
      }
    }
    if (best === nearRef.current) {
      if (best && !best.classList.contains("near")) best.classList.add("near");
      return;
    }
    nearRef.current?.classList.remove("near");
    best?.classList.add("near");
    nearRef.current = best;
  };

  /** Pan just enough that a bubble's open card is on screen (clear of the bottom toolbar). */
  const revealCard = (id: string) => {
    const box = wrapRef.current?.getBoundingClientRect();
    const el = wrapRef.current?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    if (!box || !el) return;
    const r = el.getBoundingClientRect();
    // the card is still growing in, so work out its final box from its layout size
    const se = el.querySelector(".module-stack") as HTMLElement | null;
    const z = rf.getViewport().zoom;
    const onLeft = !!el.querySelector(".mind-node.dir-l");
    const stack = se
      ? (() => {
          const w = se.offsetWidth * z;
          const left = onLeft ? r.left - 16 * z - w : r.right + 16 * z;
          return { left, right: left + w, bottom: r.top + (se.offsetHeight - 8) * z };
        })()
      : undefined;
    const bottom = Math.max(r.bottom, stack?.bottom ?? 0);
    const right = Math.max(r.right, stack?.right ?? 0);
    const margin = 110; // the floating toolbar
    let dy = 0;
    let dx = 0;
    if (bottom > box.bottom - margin) dy = Math.max(box.bottom - margin - bottom, box.top + 90 - r.top);
    const left = Math.min(r.left, stack?.left ?? r.left);
    if (right > box.right - 24) dx = Math.max(box.right - 24 - right, box.left + 24 - left);
    else if (left < box.left + 24) dx = box.left + 24 - left;
    if (!dx && !dy) return;
    const v = rf.getViewport();
    rf.setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: DUR.slow });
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
      applyPatch(th(d, id), patch);
      touch(d, id);
    });
  /** Change the thing behind one bubble (and maybe the library), with undo. */
  const editThing = (id: string): EditThing => (fn) =>
    update((d) => {
      fn(th(d, id), d.lib);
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
    if (isArchived(thing(dw, id))) setHideArchived(false);
    let needsExpand = false;
    for (let c = d.nodes[id].parentId; c; c = d.nodes[c].parentId) {
      if (d.nodes[c].collapsed) needsExpand = true;
      if (isArchived(thing(dw, c))) setHideArchived(false);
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
      if (editingId || dumpOpen || document.querySelector(".modal") || tgt.closest("input, textarea, select, [contenteditable]"))
        return;
      if (menu) {
        if (e.key === "Escape") setMenu(null);
        return;
      }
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
          addUnder(sel);
          break;
        case "Enter":
          if (sel === viewRoot) addUnder(sel);
          else addNext(sel);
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
        case "m":
          if (sel !== d.rootId) ui.toggleExpand(sel);
          break;
        case "d":
          setDetailsOpen((o) => !o);
          break;
        case "l":
          if (linkFrom) setLinkFrom(null);
          else if (sel !== d.rootId) startLink(sel);
          break;
        case "i":
          onCapture();
          break;
        case "p":
          if (sel !== d.rootId)
            update((dd) => {
              const t = th(dd, sel);
              setStatus(t, statusOf(t) === "paused" ? "doing" : "paused");
              touch(dd, sel);
            });
          break;
        case "f":
          if (sel !== viewRoot) setFocusId(sel);
          else if (focusId) setFocusId(d.nodes[focusId].parentId === d.rootId ? null : d.nodes[focusId].parentId);
          break;
        case "Escape":
          if (helpOpen) setHelpOpen(false);
          else if (detailsOpen) setDetailsOpen(false);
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

  // ---- the App shell talks to the open map through this ------------------
  useEffect(() => {
    apiRef.current = {
      update: (fn) => void update(fn),
      world: () => docRef.current,
      flush: () => (saveTimer.current !== undefined ? flush() : Promise.resolve()),
      selectThing: (tid) => {
        const nid = nodeOfThing(docRef.current.map, tid);
        if (nid) reveal(nid);
        return !!nid;
      },
    };
  });
  useEffect(() => () => void (apiRef.current = null), [apiRef]);
  useEffect(() => {
    if (action.place) {
      const tid = action.place;
      const have = nodeOfThing(docRef.current.map, tid);
      if (!have && !hasRoom(docRef.current.map, docRef.current.map.rootId)) {
        say("The main bubble is full, so it stays in Unsorted. Drag it onto a bubble with room.");
        return;
      }
      const nid = have ?? update((d) => placeThing(d, tid, d.map.rootId));
      setSelectedId(nid);
    } else if (action.select) {
      const nid = nodeOfThing(docRef.current.map, action.select);
      if (nid) reveal(nid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A thing dragged in from the Unsorted list: onto a bubble = under it, else where dropped. */
  const onDropThing = (e: React.DragEvent) => {
    const tid = e.dataTransfer.getData(THING_MIME);
    if (!tid) return;
    e.preventDefault();
    if (!docRef.current.lib.things[tid]) return;
    const have = nodeOfThing(docRef.current.map, tid);
    if (have) return reveal(have);
    const target = targetAt(e.clientX, e.clientY, "\u0000");
    const pt = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const pid = target ?? viewRoot;
    const side = !target && pid === docRef.current.map.rootId ? sideToward(pt) : undefined;
    if (!hasRoom(docRef.current.map, pid, side) && !(side && hasRoom(docRef.current.map, pid))) return say(fullMsg(pid, side));
    const nid = update((d) => placeThing(d, tid, pid, undefined, side));
    setSelectedId(nid);
  };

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
    const map = docRef.current.map;
    if (t) {
      // dropped on a bubble: it moves under that bubble, if there's room there
      if (map.nodes[node.id].parentId !== t) {
        if (hasRoom(map, t)) {
          update((d) => move(d, node.id, t));
          setSelectedId(node.id);
          return;
        }
        say(fullMsg(t));
      }
    } else if (st && st.id === node.id && map.nodes[node.id].parentId === map.rootId && viewRoot === map.rootId) {
      // a main branch dropped on empty canvas: it switches to the side it was dropped towards
      const b = bubbleBox(thing(docRef.current, node.id));
      const sd = sideToward({ x: node.position.x + b.w / 2, y: node.position.y + b.h / 2 });
      if (sd !== rootSides(map, map.rootId).get(node.id)) {
        if (hasRoom(map, map.rootId, sd)) {
          update((d) => {
            for (const [k, s2] of rootSides(d.map, d.map.rootId)) d.map.nodes[k].side = s2;
            d.map.nodes[node.id].side = sd;
            touch(d, node.id);
          });
          setSelectedId(node.id);
          return;
        }
        say(fullMsg(map.rootId, sd));
      }
    }
    setSyncTick((x) => x + 1); // everything glides back into its place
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
  /** Double-click on empty canvas: a new bubble on the main bubble's side nearest the click. */
  const addAt = (clientX: number, clientY: number) => {
    const pt = rf.screenToFlowPosition({ x: clientX, y: clientY });
    addUnder(viewRoot, viewRoot === docRef.current.map.rootId ? sideToward(pt) : undefined);
  };
  const addBubble = () => {
    const d = docRef.current.map;
    addUnder(d.nodes[selectedRef.current] ? selectedRef.current : viewRoot);
  };

  // ---- render -----------------------------------------------------------
  const crumbs: { id: string; text: string }[] = [];
  for (let c: string | null = viewRoot; c; c = doc.nodes[c].parentId) crumbs.unshift({ id: c, text: thing(w, c).text });
  const saveLabel = { saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes", error: "Save failed!" }[saveState];

  return (
    <UICtx.Provider value={ui}>
      <div className="work">
        <header className="topbar">
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <span key={c.id} className="crumb-wrap">
                {i > 0 && <span className="sep">›</span>}
                <button
                  className={"crumb" + (c.id === viewRoot ? " current" : "")}
                  onClick={() => setFocusId(c.id === doc.rootId ? null : c.id)}
                >
                  {c.text || "(empty)"}
                </button>
              </span>
            ))}
            {areaName && !focusId && <span className="area-chip">{areaName}</span>}
            {focusId && (
              <button className="chip-btn" onClick={() => setFocusId(null)}>
                Exit focus (Esc)
              </button>
            )}
          </div>
          <button className="search-pill" onClick={onSearch}>
            <span>⌕</span> Search & commands <kbd>⌘K</kbd>
          </button>
          <span className={"save-badge " + saveState} title={saveLabel}>
            {saveState === "error" ? "!" : saveState === "saved" ? "✓" : "…"}
          </span>
        </header>
        {allTags.length > 0 && (
          <div className="tagbar">
            {allTags.map(([t, c]) => (
              <span key={t} className={"filter-chip" + (activeTags.includes(t) ? " on" : "")}>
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
              <button className="chip-btn" onClick={() => setActiveTags([])}>
                Clear
              </button>
            )}
          </div>
        )}
        {notice && (
          <div className="snackbar notice" key={notice}>
            {notice}
          </div>
        )}
        {linkFrom && doc.nodes[linkFrom] && (
          <div className="snackbar">
            Click another bubble to link it with <b>{thing(w, linkFrom).text || "(empty)"}</b>. Clicking a linked one unlinks it.
            <button onClick={() => setLinkFrom(null)}>Cancel</button>
          </div>
        )}
      <div
        className={"canvas" + (expanded.size ? " carding" : "")}
        ref={wrapRef}
        onMouseMove={(e) => showNear(e.clientX, e.clientY)}
        onMouseLeave={() => showNear(-1e6, -1e6)}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).classList.contains("react-flow__pane")) addAt(e.clientX, e.clientY);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(THING_MIME)) e.preventDefault();
        }}
        onDrop={onDropThing}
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
            setSelectedId(n.id);
            setMenu({ x: e.clientX, y: e.clientY, id: n.id });
          }}
          onPaneContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, at: { x: e.clientX, y: e.clientY } });
          }}
          onPaneClick={() => {
            setMenu(null);
            if (expanded.size) setExpanded(new Set()); // clicking the blurred map closes the card
          }}
          onMoveStart={() => setMenu(null)}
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
          <Background gap={26} size={1.6} color="var(--dot)" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            items={
              menu.id && doc.nodes[menu.id]
                ? [
                    { label: "Create bubble under it", run: () => addUnder(menu.id!), disabled: !hasRoom(doc, menu.id) },
                    ...(menu.id !== doc.rootId
                      ? [{ label: expanded.has(menu.id) ? "Close card" : "Open card", run: () => ui.toggleExpand(menu.id!) }]
                      : []),
                    { label: "Details…", run: () => (setSelectedId(menu.id!), setDetailsOpen(true)) },
                    ...(menu.id !== viewRoot
                      ? [
                          { label: "Create bubble next to it", run: () => addNext(menu.id!) },
                          {
                            label: doc.nodes[menu.id].children.length
                              ? `Delete bubble (and the ${countDescendants(doc, menu.id)} under it)`
                              : "Delete bubble",
                            danger: true,
                            run: () => deleteNode(menu.id!),
                          },
                        ]
                      : []),
                  ]
                : [{ label: "Create bubble here", run: () => menu.at && addAt(menu.at.x, menu.at.y) }]
            }
          />
        )}
        {linkDrag && (
          <svg className="link-drag">
            <line x1={linkDrag.from.x} y1={linkDrag.from.y} x2={linkDrag.to.x} y2={linkDrag.to.y} />
          </svg>
        )}
      </div>
        <div className="dock">
          <div className="toolbar-float">
            <button
              className={focusId ? "on" : ""}
              disabled={selectedId === viewRoot && !focusId}
              onClick={() => (selectedId !== viewRoot ? setFocusId(selectedId) : setFocusId(null))}
              title="Show only the selected bubble and what hangs under it"
            >
              {selectedId !== viewRoot || !focusId ? "Focus" : "Unfocus"} <kbd>F</kbd>
            </button>
            <button onClick={() => setDumpOpen(true)} title="Many thoughts at once, one per line">
              Brain dump <kbd>B</kbd>
            </button>
            <button
              className={detailsOpen ? "on" : ""}
              onClick={() => setDetailsOpen((o) => !o)}
              title="Category, size, color, links and other maps of the selected bubble"
            >
              Details <kbd>D</kbd>
            </button>
            <button
              title="More"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setMoreOpen(moreOpen ? null : { x: r.left, y: r.top });
              }}
            >
              ⋯
            </button>
          </div>
          <button className="fab" onClick={addBubble} title="New bubble under the selected one (Tab)">
            +
          </button>
        </div>
        {moreOpen && (
          <ContextMenu
            x={moreOpen.x}
            y={moreOpen.y}
            above
            onClose={() => setMoreOpen(null)}
            items={[
              { label: "Undo  ⌘Z", run: undo, disabled: !past.current.length },
              { label: "Redo  ⇧⌘Z", run: redo, disabled: !future.current.length },
              { label: "Close every open card", run: () => setExpanded(new Set()), disabled: !expanded.size },
              { label: (hideArchived ? "✓ " : "") + "Hide archived", run: () => setHideArchived(!hideArchived) },
              ...(allTags.length ? [{ label: (hideTags ? "✓ " : "") + "Hide #tags on bubbles", run: () => setHideTags(!hideTags) }] : []),
              { label: "Keyboard shortcuts  ?", run: () => setHelpOpen(true) },
            ]}
          />
        )}
        {details.mounted && doc.nodes[selectedId] && (
          <div className={"sheet-host" + (details.leaving ? " leaving" : "")}>
          <Panel
            key={selectedId}
            w={w}
            id={selectedId}
            isRoot={selectedId === doc.rootId}
            links={links}
            edit={editThing(selectedId)}
            onManageTemplates={onManageTemplates}
            maps={maps}
            placedOn={places[doc.nodes[selectedId].thingId] ?? []}
            onShowIn={showIn}
            onOpenMap={async (mapId) => {
              await flush();
              openMap(mapId);
            }}
            setField={setField}
            onLink={() => startLink(selectedId)}
            onUnlink={(other) => update((d) => toggleLink(d, selectedId, other))}
            onGo={reveal}
            onClose={() => setDetailsOpen(false)}
          />
          </div>
        )}
      </div>
      {dumpOpen && (
        <BrainDump
          targetText={(doc.nodes[selectedId] && thing(w, selectedId).text) || "(empty)"}
          onClose={() => setDumpOpen(false)}
          onAdd={(raw) => {
            const target = doc.nodes[selectedId] ? selectedId : viewRoot;
            let spilled = 0;
            update((d) => void (spilled = brainDump(d, target, raw).unsorted));
            if (spilled)
              say(`No room for ${spilled} of them on the map (2 bubbles per bubble), so they went to Unsorted.`);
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
    ["+ button (bottom right) / Tab", "New bubble under the selected one"],
    ["Click the + beside a bubble", "New bubble under that one"],
    ["Drag the + beside a bubble onto another", "Link / unlink them (dotted line)"],
    ["Right-click a bubble", "Menu: create a bubble under / next to it, or delete it"],
    ["Double-click empty space (or right-click it)", "New bubble right there"],
    ["Drag a bubble to empty space", "It stays where you drop it (what hangs under it comes along)"],
    ["Drag a bubble onto another", "Move it under that bubble"],
    ["Drag from Unsorted (left) onto the map", "Place a captured thing on this map"],
    ["Click the × on a dotted line", "Unlink"],
    ["⋯ → Tidy up", "Put everything back in the automatic layout"],
    ["Tab", "New child"],
    ["Enter", "New sibling"],
    ["E or F2 / double-click", "Edit text"],
    ["While editing: Enter / Tab / Esc", "Save / save + new child / cancel"],
    ["Delete / Backspace", "Delete node (and its children)"],
    ["Arrow keys", "Move around"],
    ["Alt + ↑ / ↓", "Reorder among siblings"],
    ["Space", "Collapse / expand"],
    ["M or the ⌄ on a bubble", "Open / close its card: edit its modules right there"],
    ["D", "Details: category, size, color, links, other maps"],
    ["P", "Status: Paused / In progress"],
    ["L, then click a bubble", "Link / unlink two bubbles (dotted line)"],
    ["⌘N (or I)", "Quick capture into Unsorted"],
    ["⌘K", "Search everything"],
    ["⌘1 / ⌘2", "Atlas / Rediscover"],
    ["F", "Focus on node (F again on the focused node goes up)"],
    ["Esc", "Leave focus / clear tag filter"],
    ["B", "Brain dump under the selected node"],
    ["⌘Z / ⇧⌘Z", "Undo / redo"],
    ["★ on a module", "Show it on the closed bubble"],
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
  w,
  id,
  isRoot,
  links: allLinks,
  edit,
  onManageTemplates,
  setField,
  onLink,
  onUnlink,
  onGo,
  maps,
  placedOn,
  onShowIn,
  onOpenMap,
  onClose,
}: {
  w: World;
  id: string;
  isRoot: boolean;
  links: { a: string; b: string }[];
  edit: EditThing;
  onManageTemplates: () => void;
  setField: (id: string, patch: Partial<Thing>) => void;
  onLink: () => void;
  onUnlink: (other: string) => void;
  onGo: (id: string) => void;
  maps: api.MapMeta[];
  /** ids of the maps this thing is saved on (from the server; may lag a moment) */
  placedOn: string[];
  onShowIn: (mapId: string) => void;
  onOpenMap: (mapId: string) => void;
  onClose: () => void;
}) {
  const doc = w.map;
  const n = doc.nodes[id];
  const t = thing(w, id);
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
    <aside className="panel sheet" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="sheet-head">
        <div className="panel-title">{t.text || "(empty)"}</div>
        <button className="icon-btn" title="Close (D or Esc)" onClick={onClose}>
          ×
        </button>
      </div>
      {special ? (
        <>
          {isRoot && !isInbox && (
            <>
              <div className="row-label">Color</div>
              <ColorPicker strong value={t.color} onPick={(c) => setField(id, { color: c })} />
            </>
          )}
          <div className="row-label">Notes</div>
          <SavedText
            multiline
            className="notes"
            value={t.notes ?? ""}
            placeholder="A few lines about this map…"
            onSave={(v) => setField(id, { notes: v })}
          />
        </>
      ) : (
        <>
          <ThingEditor t={t} lib={w.lib} edit={edit} onManageTemplates={onManageTemplates} showModules={false} />
          <div className="muted small">Modules live in the bubble's own card: press M or the ⌄ on the bubble.</div>
          <label className="chkbox archive-box" title="Archived bubbles fade, and “Hide archived” hides them">
            <input
              type="checkbox"
              checked={isArchived(t)}
              onChange={(e) => setField(id, { lifecycle: e.target.checked ? "archived" : undefined })}
            />
            Archived
          </label>
        </>
      )}

      {!isRoot && (
        <>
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
          <button className="tonal" onClick={onLink}>
            Link to another bubble (L)
          </button>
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
        {ago(t.touchedAt)}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- right-click menu

function ContextMenu({
  x,
  y,
  items,
  onClose,
  above,
}: {
  x: number;
  y: number;
  items: { label: string; run: () => void; danger?: boolean; disabled?: boolean }[];
  onClose: () => void;
  /** open upwards from (x, y), for menus at the bottom of the window */
  above?: boolean;
}) {
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".ctx-menu")) onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  return (
    <ul
      className="ctx-menu"
      style={above ? { left: x, bottom: window.innerHeight - y + 8 } : { left: x, top: y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it) => (
        <li key={it.label}>
          <button
            className={it.danger ? "danger" : ""}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.run();
            }}
          >
            {it.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
