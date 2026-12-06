import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { animate, type AnimationPlaybackControls } from "motion";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { dur, exit, fade, navigating, navTransition, reducedMotion, revealFrom, spring } from "./lib/motion";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/utils";
import { Brain, ChevronRight, Compass, Ellipsis, Layers, Monitor, Moon, PenLine, Plus, Search, Sparkles, Sun, X } from "lucide-react";
import { TreeEdge } from "./MapEdge";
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
const edgeTypes = { tree: TreeEdge };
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
  useEffect(() => applyTheme(resolved), [resolved]);
  const set = (p: ThemePref, from?: { x: number; y: number }) => {
    const apply = () => {
      flushSync(() => setPref(p));
      applyTheme(p === "system" ? (mq.matches ? "dark" : "light") : p);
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
/** Light or dark on <html>: the `dark` class is what the tokens (and shadcn) look for. */
function applyTheme(t: "light" | "dark") {
  const html = document.documentElement;
  html.classList.toggle("dark", t === "dark");
  html.dataset.theme = t;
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

  const screenIn = navigating() || splash.phase !== "gone" ? false : { opacity: 0, y: 14 };
  const navItem = (on: boolean) =>
    cn(
      "h-10 w-full justify-start gap-3 rounded-lg px-3 text-[14px] font-medium text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
      on && "bg-sidebar-accent font-semibold text-sidebar-foreground",
    );

  return (
    <MotionConfig reducedMotion="user">
    <AnimatePresence>{splash.phase !== "gone" && <Splash key="splash" phase={splash.phase} onSkip={splash.skip} />}</AnimatePresence>
    <motion.div
      className="app flex h-full bg-[var(--frame)]"
      initial={splash.phase === "show" ? { opacity: 0, scale: 0.94, filter: "blur(8px)" } : false}
      animate={
        splash.phase === "show"
          ? { opacity: 0, scale: 0.94, filter: "blur(8px)" }
          : { opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }
      }
      transition={{ ...spring.gentle, opacity: fade(dur.slow), filter: fade(dur.slow) }}
    >
      <aside className="z-[2] m-2.5 flex w-64 shrink-0 flex-col gap-1 overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar px-3 pt-4 pb-3 text-sidebar-foreground shadow-md">
        <div className="flex cursor-default items-center gap-2.5 px-2 pt-1 pb-4 font-display text-xl font-bold tracking-tight">
          <Logo size={30} interactive gap="var(--sidebar)" />
          MindMap
        </div>
        <Button
          data-ripple
          className="mx-1 mb-3 h-11 justify-start gap-2.5 rounded-xl px-4 text-[14px] shadow-sm"
          onClick={() => setCaptureOpen(true)}
          title="Quick capture into Unsorted"
        >
          <PenLine /> Capture <Kbd className="ml-auto bg-primary-foreground/15 text-primary-foreground">⌘N</Kbd>
        </Button>
        <nav className="flex flex-col gap-0.5">
          <Button data-ripple variant="ghost" className={navItem(view === "atlas")} onClick={() => goView("atlas")}>
            <Compass /> Atlas <Kbd className="ml-auto">⌘1</Kbd>
          </Button>
          <Button data-ripple variant="ghost" className={navItem(view === "rediscover")} onClick={() => goView("rediscover")}>
            <Sparkles /> Rediscover <Kbd className="ml-auto">⌘2</Kbd>
          </Button>
          <Button data-ripple variant="ghost" className={navItem(false)} onClick={() => (editorApi.current?.flush().then(refreshPlaces), setSearchOpen(true))}>
            <Search /> Search <Kbd className="ml-auto">⌘K</Kbd>
          </Button>
          <Button data-ripple variant="ghost" className={navItem(false)} onClick={() => setTemplatesOpen(true)}>
            <Layers /> Categories
          </Button>
        </nav>
        <div className="mt-1.5 min-h-[60px] flex-1 overflow-auto">
          {mapGroups.map((g) => (
            <section key={g.id}>
              <div className="mx-3 mt-4 mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{g.name}</div>
              <ul className="m-0 list-none p-0">
                {g.maps.map((m) => {
                  const active = view === "map" && m.id === world?.map.id;
                  return (
                    <li key={m.id} className="group relative flex items-center rounded-lg pr-1.5">
                      {active && <motion.div layoutId="side-active" className="absolute inset-0 rounded-lg bg-sidebar-accent" transition={spring.snappy} />}
                      <span
                        className={cn(
                          "relative flex flex-1 cursor-pointer items-center gap-2.5 truncate rounded-lg px-3 py-2 text-[14px] text-sidebar-foreground/75 transition-colors group-hover:text-sidebar-foreground",
                          !active && "group-hover:bg-sidebar-accent/60",
                          active && "font-semibold text-sidebar-foreground",
                        )}
                        data-morph
                        onClick={() => (view !== "map" || m.id !== world?.map.id) && open(m.id)}
                      >
                        <svg className="size-4 shrink-0 fill-muted-foreground" viewBox="0 0 100 100" aria-hidden>
                          <path d={shapeFor(m.id)} />
                        </svg>
                        <span className="truncate">{m.title || "Untitled"}</span>
                      </span>
                      <button
                        className="invisible relative px-1.5 text-muted-foreground group-hover:visible hover:text-foreground"
                        title="Delete map"
                        onClick={() => del(m)}
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <Button variant="ghost" size="sm" className="mx-1 mt-1.5 text-muted-foreground" onClick={() => createMap()}>
            <Plus /> New map
          </Button>
        </div>
        <div className="flex max-h-[34%] flex-col gap-1.5 rounded-xl border bg-card p-3" id="unsorted">
          <div className="flex items-center justify-between text-[14px] font-semibold">
            Unsorted
            <motion.span
              key={unsorted.length}
              className="rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground"
              initial={{ scale: 0.6 }}
              animate={{ scale: 1 }}
              transition={spring.snappy}
            >
              {unsorted.length}
            </motion.span>
          </div>
          {unsorted.length === 0 ? (
            <p className="m-0 text-[13px] leading-snug text-muted-foreground">Everything you capture with ⌘N lands here. Drag it onto a map later.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 overflow-auto p-0">
              <AnimatePresence initial={false}>
                {unsorted.map((t) => (
                  <motion.li
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: -6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9, transition: exit() }}
                    transition={spring.default}
                    className="cursor-grab rounded-md bg-muted px-3 py-2 text-[13px] font-medium transition-colors hover:bg-accent"
                    draggable
                    title={view === "map" ? "Drag onto the map (or onto a bubble) to place it" : "Click to open"}
                    onDragStart={(e) => {
                      const ev = e as unknown as React.DragEvent;
                      ev.dataTransfer.setData(THING_MIME, t.id);
                      ev.dataTransfer.effectAllowed = "copyMove";
                    }}
                    onClick={() => setCardId(t.id)}
                  >
                    {t.text || "(empty)"}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>
        <div className="relative mt-2.5 flex gap-0.5 rounded-lg bg-muted p-1" role="group" aria-label="Theme">
          {(
            [
              ["light", Sun, "Light"],
              ["system", Monitor, "Follow the Mac"],
              ["dark", Moon, "Dark"],
            ] as const
          ).map(([k, Icon, label]) => (
            <button
              key={k}
              className={cn(
                "relative flex h-7 flex-1 items-center justify-center rounded-md text-muted-foreground transition-colors",
                themePref === k && "text-foreground",
              )}
              title={label}
              onClick={(e) => setThemePref(k, { x: e.clientX, y: e.clientY })}
            >
              {themePref === k && <motion.span layoutId="theme-on" className="absolute inset-0 rounded-md bg-background shadow-xs" transition={spring.snappy} />}
              <Icon className="relative size-4" />
            </button>
          ))}
        </div>
      </aside>
      <main className="main relative my-2.5 mr-2.5 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-md">
        {error && <div className="bg-destructive/10 px-4 py-2.5 font-medium text-destructive">{error}</div>}
        {view === "map" && world && (
          <motion.div className="screen relative flex min-h-0 flex-1 flex-col" key={"map:" + world.map.id} initial={screenIn} animate={{ opacity: 1, y: 0 }} transition={spring.default}>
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
          </motion.div>
        )}
        {view === "atlas" && lib && rediscoverProps && (
          <motion.div className="screen relative flex min-h-0 flex-1 flex-col" key="atlas" initial={screenIn} animate={{ opacity: 1, y: 0 }} transition={spring.default}>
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
          </motion.div>
        )}
        {view === "rediscover" && rediscoverProps && (
          <motion.div className="screen relative flex min-h-0 flex-1 flex-col" key="rediscover" initial={screenIn} animate={{ opacity: 1, y: 0 }} transition={spring.default}>
            <Rediscover {...rediscoverProps} />
          </motion.div>
        )}
      </main>
      <AnimatePresence>
        {captureOpen && <CaptureBox key="capture" onAdd={doCapture} onClose={() => setCaptureOpen(false)} />}
        {searchOpen && lib && (
          <SearchBox key="search" lib={lib} maps={maps} whereIs={whereIs} onPick={openThing} onClose={() => setSearchOpen(false)} />
        )}
        {templatesOpen && lib && <TemplateManager key="templates" lib={lib} mutate={mutateLib} onClose={() => setTemplatesOpen(false)} />}
        {card && lib && (
        <ThingCard
          key={"card:" + card.id}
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
      </AnimatePresence>
    </motion.div>
    </MotionConfig>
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
  const tweenRef = useRef<AnimationPlaybackControls | null>(null);
  const lastViewRoot = useRef<string | null>(null);
  const [leavingEdges, setLeavingEdges] = useState<Edge[]>([]);
  useEffect(() => () => tweenRef.current?.stop(), []);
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
        nd.data.enterDelay = Math.min(ring * 90 + (k % 6) * 14, 520);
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
          data: { ...nd.data, expanded: false, leaving: into ? "folding" : "popping" },
        });
        if (into) from.set(nd.id, nd.position);
        moves = true;
      }
    tweenRef.current?.stop();
    if (!moves) {
      setNodes(out);
      return;
    }
    if (ghosts.length) {
      const gone = new Set(ghosts.map((g) => g.id));
      setLeavingEdges(
        rf
          .getEdges()
          .filter((e) => gone.has(e.target) && e.type === "tree")
          .map((e) => ({ ...e, data: { leaving: true } })),
      );
      window.setTimeout(() => setLeavingEdges([]), dur.base * 1000 + 40);
    }
    // one spring drives every bubble from where it was to where it goes
    const all = [...out, ...ghosts].sort(byPrev);
    const at = (e: number) =>
      all.map((nd) => {
        const f = from.get(nd.id);
        if (!f) return nd;
        return { ...nd, position: { x: f.x + (nd.position.x - f.x) * e, y: f.y + (nd.position.y - f.y) * e } };
      });
    setNodes(at(0));
    tweenRef.current = animate(0, 1, {
      ...spring.default,
      restDelta: 0.001,
      onUpdate: (e) => setNodes(at(e)),
      onComplete: () => setNodes(out), // the ghosts have played their exit by now
    });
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
          type: "tree",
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
        labelStyle: { fill: "var(--muted-foreground)", fontWeight: 600, fontSize: 14, cursor: "pointer" },
        labelBgStyle: { fill: "var(--muted)" },
        labelBgPadding: [6, 2],
        labelBgBorderRadius: 10,
        style: { stroke: "var(--muted-foreground)", strokeWidth: 3, strokeDasharray: "0.5 9", strokeLinecap: "round", cursor: "pointer" },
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
    rf.setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: dur.slow * 1000 });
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

  const floating = "rounded-xl border bg-card/90 text-card-foreground shadow-md backdrop-blur-md";
  const toolBtn = (on?: boolean) =>
    cn("h-10 rounded-lg px-3.5 text-[14px] font-medium", on && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground");

  return (
    <UICtx.Provider value={ui}>
      <div className="work relative min-h-0 flex-1 overflow-hidden">
        <header className="pointer-events-none absolute top-4 right-5 left-5 z-[6] flex items-center gap-3 [&>*]:pointer-events-auto">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {crumbs.map((c, i) => (
              <span key={c.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-4 text-muted-foreground" />}
                <button
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground",
                    c.id === viewRoot && "font-display text-[28px] font-bold tracking-tight text-foreground",
                  )}
                  onClick={() => setFocusId(c.id === doc.rootId ? null : c.id)}
                >
                  {c.text || "(empty)"}
                </button>
              </span>
            ))}
            {areaName && !focusId && (
              <span className="ml-1.5 rounded-full border bg-card px-3 py-1 text-[13px] font-medium text-muted-foreground">{areaName}</span>
            )}
            {focusId && (
              <Button variant="secondary" size="sm" onClick={() => setFocusId(null)}>
                Exit focus (Esc)
              </Button>
            )}
          </div>
          <button
            className={cn(floating, "ml-auto flex h-11 w-80 items-center gap-2.5 px-4 text-[14px] text-muted-foreground transition-colors hover:text-foreground")}
            onClick={onSearch}
          >
            <Search className="size-4" /> Search & commands <Kbd className="ml-auto">⌘K</Kbd>
          </button>
          <motion.span
            key={saveState === "saved" ? "saved" : saveState === "error" ? "error" : "busy"}
            className={cn(
              floating,
              "grid size-11 shrink-0 place-items-center text-base font-bold",
              saveState === "saved" && "text-success",
              saveState === "error" && "border-destructive/40 bg-destructive/10 text-destructive",
              (saveState === "saving" || saveState === "unsaved") && "text-muted-foreground",
            )}
            title={saveLabel}
            initial={{ scale: 0.8 }}
            animate={{ scale: 1 }}
            transition={spring.snappy}
          >
            {saveState === "error" ? "!" : saveState === "saved" ? "✓" : "…"}
          </motion.span>
        </header>
        {allTags.length > 0 && (
          <div className="pointer-events-none absolute top-[76px] right-5 left-5 z-[5] flex flex-wrap gap-1.5 [&>*]:pointer-events-auto">
            {allTags.map(([t, c]) => (
              <span
                key={t}
                className={cn(
                  "inline-flex items-center gap-0.5 rounded-md border bg-card py-0.5 pr-1 pl-3 text-[13px] font-medium text-muted-foreground transition-colors",
                  activeTags.includes(t) && "border-transparent bg-primary text-primary-foreground",
                )}
              >
                <span className="cursor-pointer" onClick={() => ui.toggleTag(t)}>
                  #{t} <small className="opacity-65">{c}</small>
                </span>
                <button
                  className="px-1.5 opacity-50 hover:opacity-100"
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
              <Button variant="secondary" size="xs" className="h-7" onClick={() => setActiveTags([])}>
                Clear
              </Button>
            )}
          </div>
        )}
        <AnimatePresence>
          {notice && (
            <Snackbar key={"notice:" + notice} bottom>
              {notice}
            </Snackbar>
          )}
          {linkFrom && doc.nodes[linkFrom] && (
            <Snackbar key="linking">
              <span>
                Click another bubble to link it with <b>{thing(w, linkFrom).text || "(empty)"}</b>. Clicking a linked one unlinks it.
              </span>
              <Button variant="ghost" size="sm" className="text-background hover:bg-background/15 hover:text-background" onClick={() => setLinkFrom(null)}>
                Cancel
              </Button>
            </Snackbar>
          )}
        </AnimatePresence>
      <div
        className={"canvas absolute inset-0" + (expanded.size ? " carding" : "")}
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
          edgeTypes={edgeTypes}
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
        <AnimatePresence>
          {menu && (
            <ContextMenu
              key={"menu:" + menu.x + ":" + menu.y}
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
        </AnimatePresence>
        {linkDrag && (
          <svg className="link-drag">
            <line x1={linkDrag.from.x} y1={linkDrag.from.y} x2={linkDrag.to.x} y2={linkDrag.to.y} />
          </svg>
        )}
      </div>
        <motion.div
          className="absolute bottom-5 left-1/2 z-[6] flex items-center gap-3"
          style={{ x: "-50%" }}
          initial={navigating() ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...spring.gentle, delay: 0.06 }}
        >
          <div className={cn(floating, "flex items-center gap-1 p-1.5 shadow-lg")}>
            <Button
              data-ripple
              variant="ghost"
              className={toolBtn(!!focusId)}
              disabled={selectedId === viewRoot && !focusId}
              onClick={() => (selectedId !== viewRoot ? setFocusId(selectedId) : setFocusId(null))}
              title="Show only the selected bubble and what hangs under it"
            >
              {selectedId !== viewRoot || !focusId ? "Focus" : "Unfocus"} <Kbd className="bg-transparent">F</Kbd>
            </Button>
            <Button data-ripple variant="ghost" className={toolBtn()} onClick={() => setDumpOpen(true)} title="Many thoughts at once, one per line">
              <Brain /> Brain dump <Kbd className="bg-transparent">B</Kbd>
            </Button>
            <Button
              data-ripple
              variant="ghost"
              className={toolBtn(detailsOpen)}
              onClick={() => setDetailsOpen((o) => !o)}
              title="Category, size, color, links and other maps of the selected bubble"
            >
              Details <Kbd className="bg-transparent">D</Kbd>
            </Button>
            <Separator orientation="vertical" className="mx-0.5 !h-6" />
            <Button
              data-ripple
              variant="ghost"
              size="icon"
              className="size-10 rounded-lg"
              title="More"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setMoreOpen(moreOpen ? null : { x: r.left, y: r.top });
              }}
            >
              <Ellipsis />
            </Button>
          </div>
          <motion.button
            data-ripple
            className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg"
            onClick={addBubble}
            title="New bubble under the selected one (Tab)"
            whileHover={{ scale: 1.05, borderRadius: 28 }}
            whileTap={{ scale: 0.92, borderRadius: 14 }}
            transition={spring.snappy}
          >
            <Plus className="size-6" />
          </motion.button>
        </motion.div>
        <AnimatePresence>
          {moreOpen && (
            <ContextMenu
              key="more"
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
        </AnimatePresence>
        <AnimatePresence>
          {detailsOpen && doc.nodes[selectedId] && (
            <motion.div
              key="details"
              className="absolute top-20 right-5 bottom-24 z-[8] w-80"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1, transition: { ...spring.default, opacity: fade() } }}
              exit={{ x: 40, opacity: 0, transition: exit() }}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={selectedId}
                  className="absolute inset-0"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={fade()}
                >
                  <Panel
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
                </motion.div>
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {dumpOpen && (
          <BrainDump
            key="dump"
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
        {helpOpen && <Help key="help" onClose={() => setHelpOpen(false)} />}
      </AnimatePresence>
    </UICtx.Provider>
  );
}

/** A short message floating over the map. */
function Snackbar({ children, bottom }: { children: React.ReactNode; bottom?: boolean }) {
  return (
    <motion.div
      className={cn(
        "absolute left-1/2 z-[7] flex max-w-[640px] items-center gap-3.5 rounded-lg bg-foreground py-2.5 pr-2.5 pl-4 text-sm text-background shadow-lg",
        bottom ? "bottom-[100px]" : "top-20",
      )}
      style={{ x: "-50%" }}
      initial={{ opacity: 0, y: bottom ? 12 : -12, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { ...spring.default, opacity: fade() } }}
      exit={{ opacity: 0, scale: 0.96, transition: exit() }}
    >
      {children}
    </motion.div>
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
    <Modal
      title="Brain dump"
      onClose={onClose}
      hint={
        <>
          One thought per line. Indent a line (Tab or spaces) to nest it under the line above. Add #tags anywhere. Everything lands under{" "}
          <b className="text-foreground">{targetText}</b>.
        </>
      }
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onAdd(val)}>Add to map (⌘Enter)</Button>
        </>
      }
    >
      <textarea
        className="text-field h-64 w-full resize-none p-3 font-mono text-sm leading-relaxed"
        autoFocus
        value={val}
        onChange={(e) => setVal(e.target.value)}
        placeholder={"call dentist #health\nfinish report #work\n  slides\n  numbers\nbuy milk"}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onAdd(val);
          if (e.key === "Tab") {
            e.preventDefault();
            const el = e.currentTarget;
            const st = el.selectionStart;
            const next = val.slice(0, st) + "  " + val.slice(el.selectionEnd);
            setVal(next);
            requestAnimationFrame(() => el.setSelectionRange(st + 2, st + 2));
          }
        }}
      />
    </Modal>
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
    <Modal
      title="Keyboard"
      onClose={onClose}
      className="max-h-[88vh] max-w-[640px] grid-rows-[auto_minmax(0,1fr)_auto]"
      actions={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="min-h-0 overflow-auto">
        <table className="border-separate border-spacing-y-1 text-sm">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className="py-0.5 pr-3 align-top">
                  <Kbd className="h-auto py-0.5 whitespace-nowrap">{k}</Kbd>
                </td>
                <td className="py-0.5">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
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

  const label = "row-label";
  const linkRow = "flex items-center gap-1 rounded-md bg-muted py-1.5 pr-1.5 pl-3";
  return (
    <aside
      className="panel absolute inset-0 flex flex-col gap-2 overflow-auto rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="flex items-start gap-2">
        <div className="flex-1 pt-1 font-display text-xl leading-tight font-bold tracking-tight break-words">{t.text || "(empty)"}</div>
        <Button variant="ghost" size="icon-sm" title="Close (D or Esc)" onClick={onClose}>
          <X />
        </Button>
      </div>
      {special ? (
        <>
          {isRoot && !isInbox && (
            <>
              <div className={label}>Color</div>
              <ColorPicker strong value={t.color} onPick={(c) => setField(id, { color: c })} />
            </>
          )}
          <div className={label}>Notes</div>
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
          <div className="text-xs text-muted-foreground">Modules live in the bubble's own card: press M or the ⌄ on the bubble.</div>
          <label className="mt-2.5 flex cursor-pointer items-center gap-2 font-medium select-none" title="Archived bubbles fade, and “Hide archived” hides them">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={isArchived(t)}
              onChange={(e) => setField(id, { lifecycle: e.target.checked ? "archived" : undefined })}
            />
            Archived
          </label>
        </>
      )}

      {!isRoot && (
        <>
          <div className={label}>Links</div>
          {links.length === 0 && <div className="text-sm text-muted-foreground">No links yet.</div>}
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {links.map((o) => (
              <li key={o} className={linkRow}>
                <span className="flex-1 cursor-pointer truncate font-medium hover:underline" onClick={() => onGo(o)}>
                  {thing(w, o).text || "(empty)"}
                </span>
                <button className="px-1.5 text-muted-foreground hover:text-foreground" title="Unlink" onClick={() => onUnlink(o)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
          <Button variant="secondary" onClick={onLink}>
            Link to another bubble (L)
          </Button>
        </>
      )}

      {!special && (
        <>
          <div className={label}>Appears on</div>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            <li className={linkRow}>
              <span className="text-sm text-muted-foreground">This map</span>
            </li>
            {onMaps.map((m) => (
              <li key={m.id} className={linkRow}>
                <span className="flex-1 cursor-pointer truncate font-medium hover:underline" title="Open that map" onClick={() => onOpenMap(m.id)}>
                  {m.title || "Untitled"}
                </span>
              </li>
            ))}
          </ul>
          {notOnMaps.length > 0 && (
            <select
              className="text-field mt-1"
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
          {onMaps.length > 0 && <div className="text-xs text-muted-foreground">Delete removes it from this map only. It stays on the other maps.</div>}
        </>
      )}

      <div className={label}>Last touched</div>
      <div className="text-sm text-muted-foreground">{ago(t.touchedAt)}</div>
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
    <motion.ul
      className="ctx-menu fixed z-[60] m-0 min-w-[220px] list-none rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
      style={{ ...(above ? { left: x, bottom: window.innerHeight - y + 8 } : { left: x, top: y }), transformOrigin: above ? "0 100%" : "0 0" }}
      initial={{ opacity: 0, scale: 0.92, y: above ? 4 : -4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { ...spring.snappy, opacity: fade() } }}
      exit={{ opacity: 0, scale: 0.96, transition: exit() }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((it) => (
        <li key={it.label}>
          <button
            className={cn(
              "block w-full rounded-md px-3 py-2 text-left text-sm whitespace-pre transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40",
              it.danger && "text-destructive",
            )}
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
    </motion.ul>
  );
}
