// Screens around the map editor: Atlas, Rediscover, Search, Quick Capture and
// the card that shows a thing that isn't open on a map.
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { MapMeta, Places } from "./api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/utils";
import { dur, ease, exit, fade, navigating, spring } from "./lib/motion";
import {
  firstNoteOf,
  isArchived,
  leftOffOf,
  nowIso,
  search,
  statusLabel,
  statusOf,
  templateOf,
  colorOf,
  toneVars,
  type Area,
  type Library,
  type Thing,
} from "./model";
import { ThingEditor, type EditThing } from "./modules";
import { shapeFor } from "./shapes";
import { Deck, type DeckCard } from "./Deck";

const ago = (iso?: string) => {
  if (!iso) return "";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};
const firstLine = (s?: string) => (s ?? "").split("\n").find((l) => l.trim()) ?? "";

/** Where a thing is, in words, from the ids of the maps it sits on. */
export function whereText(lib: Library, maps: MapMeta[], mapIds: string[], thingId: string) {
  if (mapIds.length) return mapIds.map((id) => maps.find((m) => m.id === id)?.title || "Untitled").join(", ");
  return (lib.unsorted ?? []).includes(thingId) ? "Unsorted" : "Not on any map";
}

function Meta({ t, lib }: { t: Thing; lib: Library }) {
  const tpl = templateOf(lib, t);
  const st = statusOf(t);
  return (
    <span className="inline-flex gap-1">
      {tpl && <Badge variant="secondary">{tpl.name}</Badge>}
      {st && <Badge variant="outline">{statusLabel(st)}</Badge>}
      {isArchived(t) && <Badge variant="outline">Archived</Badge>}
    </span>
  );
}

// ---------------------------------------------------------------- Quick Capture

export function CaptureBox({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  const [val, setVal] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  return (
    <Modal
      title="Quick capture"
      onClose={onClose}
      hint={
        <>
          Type a thought and press Enter. It goes to <b>Unsorted</b> (left side). Drag it onto a map whenever you like, or never.
        </>
      }
      actions={
        <Button variant="secondary" onClick={onClose}>
          Done (Esc)
        </Button>
      }
    >
      <Input
        className="h-12 text-base"
        autoFocus
        value={val}
        placeholder="I want to get back into reading science fiction…"
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && val.trim()) {
            onAdd(val.trim());
            setAdded((a) => [...a, val.trim()]);
            setVal("");
          }
        }}
      />
      {added.length > 0 && (
        <ul className="m-0 max-h-40 list-none overflow-auto p-0 text-sm font-medium text-success">
          <AnimatePresence initial={false}>
            {added.map((t, i) => (
              <motion.li key={i} initial={{ opacity: 0, y: -6, height: 0 }} animate={{ opacity: 1, y: 0, height: "auto" }} transition={spring.default}>
                ✓ {t}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- Search

export function SearchBox({
  lib,
  maps,
  whereIs,
  onPick,
  onClose,
}: {
  lib: Library;
  maps: MapMeta[];
  whereIs: (thingId: string) => string[];
  onPick: (thingId: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const results = useMemo(() => search(lib, q), [lib, q]);
  useEffect(() => setSel(0), [q]);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.children[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  return (
    <Modal title="Search" hideTitle onClose={onClose} className="max-w-[600px] gap-2 p-3">
      <Input
        className="h-12 border-0 text-base shadow-none focus-visible:ring-0"
        autoFocus
        value={q}
        placeholder="Search everything: titles, notes, where I left off…"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(results.length - 1, s + 1)));
          if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
          if (e.key === "Enter" && results[sel]) onPick(results[sel].id);
        }}
      />
      {q.trim() && results.length === 0 && <p className="px-3 text-sm text-muted-foreground">Nothing found for “{q}”.</p>}
      <ul className="m-0 max-h-[52vh] list-none overflow-auto p-0" ref={listRef}>
        {results.map((t, i) => (
          <li
            key={t.id}
            className="relative cursor-pointer rounded-lg px-3.5 py-2.5"
            onMouseEnter={() => setSel(i)}
            onClick={() => onPick(t.id)}
          >
            {i === sel && <motion.div layoutId="search-sel" className="absolute inset-0 rounded-lg bg-accent" transition={spring.snappy} />}
            <div className="relative flex items-center gap-2 text-[15px] font-semibold">
              {t.text || "(empty)"} <Meta t={t} lib={lib} />
            </div>
            <div className="relative truncate text-xs text-muted-foreground">
              {whereText(lib, maps, whereIs(t.id), t.id)}
              {leftOffOf(t) && <> · {firstLine(leftOffOf(t))}</>}
            </div>
          </li>
        ))}
      </ul>
      <p className="px-2 pt-1 text-xs text-muted-foreground">↑ ↓ to choose, Enter to open, Esc to close.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- Thing card (a thing not open on a map)

export function ThingCard({
  thing: t,
  lib,
  maps,
  mapIds,
  edit,
  onManageTemplates,
  onOpenOn,
  onPutOn,
  onDelete,
  onClose,
}: {
  thing: Thing;
  lib: Library;
  maps: MapMeta[];
  /** maps it sits on */
  mapIds: string[];
  edit: EditThing;
  onManageTemplates: () => void;
  onOpenOn: (mapId: string) => void;
  onPutOn: (mapId: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(t.text);
  const save = () => {
    if (text.trim() && text.trim() !== t.text) edit((tt) => void (tt.text = text.trim()));
  };
  const close = () => {
    save();
    onClose();
  };
  return (
    <Modal
      title={t.text || "(empty)"}
      hideTitle
      onClose={close}
      className="thing-card max-h-[90vh] max-w-[540px] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-2"
      actions={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap gap-1.5">
            {mapIds.map((id) => (
              <Button key={id} variant="secondary" size="sm" onClick={() => (save(), onOpenOn(id))}>
                Open on {maps.find((m) => m.id === id)?.title || "Untitled"}
              </Button>
            ))}
            {mapIds.length === 0 && maps.length > 0 && (
              <select className="text-field h-8 py-0 text-sm" value="" onChange={(e) => e.target.value && (save(), onPutOn(e.target.value))}>
                <option value="">Put on a map…</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title || "Untitled"}
                  </option>
                ))}
              </select>
            )}
          </span>
          <span className="flex gap-1.5">
            {mapIds.length === 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  if (confirm(`Delete “${t.text || "(empty)"}” for good?`)) onDelete();
                }}
              >
                Delete
              </Button>
            )}
            <Button size="sm" onClick={close}>
              Done
            </Button>
          </span>
        </div>
      }
    >
      <Input
        className="h-12 border-0 px-1 font-display text-2xl font-bold shadow-none focus-visible:ring-0"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLElement).blur();
        }}
      />
      <div className="px-1 text-xs text-muted-foreground">{whereText(lib, maps, mapIds, t.id)}</div>
      <div className="min-h-0 overflow-auto pr-1">
        <ThingEditor t={t} lib={lib} edit={edit} onManageTemplates={onManageTemplates} />
        <label className="mt-3 flex cursor-pointer items-center gap-2 font-medium select-none">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={isArchived(t)}
            onChange={(e) => edit((tt) => void (e.target.checked ? (tt.lifecycle = "archived") : tt.lifecycle === "archived" && delete tt.lifecycle))}
          />
          Archived
        </label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Atlas

const AREA_TONES = ["purple", "green", "orange", "blue", "pink", "yellow", "gray"];
const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

type RediscoverProps = {
  lib: Library;
  maps: MapMeta[];
  whereIs: (thingId: string) => string[];
  pick: (n: number, exclude: Set<string>) => Thing[];
  onAction: (thingId: string, a: RediscoverAction) => void;
  markShown: (ids: string[]) => void;
};

export function Atlas({
  areas,
  maps,
  lib,
  places,
  rediscover,
  unsortedCount,
  onOpenMap,
  onNewMap,
  setAreas,
  onShowUnsorted,
}: {
  areas: Area[];
  maps: MapMeta[];
  lib: Library;
  places: Places;
  rediscover: RediscoverProps;
  unsortedCount: number;
  onOpenMap: (id: string) => void;
  onNewMap: (areaId?: string) => void;
  setAreas: (fn: (areas: Area[]) => void) => void;
  onShowUnsorted: () => void;
}) {
  const filed = new Set(areas.flatMap((a) => a.mapIds));
  const unfiled = maps.filter((m) => !filed.has(m.id));
  const title = (id: string) => maps.find((m) => m.id === id)?.title || "Untitled";
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const [tid, ms] of Object.entries(places)) {
      const t = lib.things[tid];
      if (!t || t.kind) continue;
      for (const m of ms) c.set(m, (c.get(m) ?? 0) + 1);
    }
    return c;
  }, [places, lib]);
  const thingCount = Object.values(lib.things).filter((t) => !t.kind).length;

  const moveMap = (mapId: string, toArea: string) =>
    setAreas((as) => {
      for (const a of as) a.mapIds = a.mapIds.filter((x) => x !== mapId);
      as.find((a) => a.id === toArea)?.mapIds.push(mapId);
    });

  const MapChip = ({ id }: { id: string }) => (
    <li className="map-chip">
      <span className="go" data-morph onClick={() => onOpenMap(id)} title="Open this map">
        <svg className="map-shape" viewBox="0 0 100 100" aria-hidden>
          <path d={shapeFor(id)} />
        </svg>
        <span className="map-name">{title(id)}</span>
        <small>{counts.get(id) ?? 0}</small>
      </span>
      <select
        value=""
        title="Move to another area"
        onChange={(e) => e.target.value && moveMap(id, e.target.value === "-" ? "" : e.target.value)}
      >
        <option value="">⋯</option>
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            Move to {a.name}
          </option>
        ))}
        <option value="-">Take out of areas</option>
      </select>
    </li>
  );

  const deckCards: DeckCard[] = [
    ...areas.map((a, i) => ({
      id: a.id,
      label: a.name,
      tone: AREA_TONES[i % AREA_TONES.length],
      node: (
          <section className="area-card" style={toneVars(AREA_TONES[i % AREA_TONES.length]) as React.CSSProperties}>
            <header>
              <strong
                onDoubleClick={() => {
                  const n = prompt("Rename area", a.name);
                  if (n?.trim()) setAreas((as) => void (as[i].name = n.trim()));
                }}
                title="Double-click to rename"
              >
                {a.name}
              </strong>
              <span className="area-tools">
                <button title="Earlier in the deck" disabled={i === 0} onClick={() => setAreas((as) => void as.splice(i - 1, 0, as.splice(i, 1)[0]))}>
                  ←
                </button>
                <button
                  title="Later in the deck"
                  disabled={i === areas.length - 1}
                  onClick={() => setAreas((as) => void as.splice(i + 1, 0, as.splice(i, 1)[0]))}
                >
                  →
                </button>
                <button
                  title="Rename"
                  onClick={() => {
                    const n = prompt("Rename area", a.name);
                    if (n?.trim()) setAreas((as) => void (as[i].name = n.trim()));
                  }}
                >
                  ✎
                </button>
                <button
                  title="Remove this area (its maps are kept)"
                  onClick={() => {
                    if (confirm(`Remove the area “${a.name}”? Its maps are kept.`)) setAreas((as) => void as.splice(i, 1));
                  }}
                >
                  ×
                </button>
              </span>
            </header>
            <ul>
              {a.mapIds.filter((id) => maps.some((m) => m.id === id)).map((id) => (
                <MapChip key={id} id={id} />
              ))}
            </ul>
            <button className="add" onClick={() => onNewMap(a.id)}>
              + New map
            </button>
          </section>
      ),
    })),
    ...(unfiled.length
      ? [
          {
            id: "__unfiled",
            label: "Not in an area",
            tone: "gray",
            node: (
          <section className="area-card unfiled">
            <header>
              <strong>Not in an area</strong>
            </header>
            <ul>
              {unfiled.map((m) => (
                <MapChip key={m.id} id={m.id} />
              ))}
            </ul>
            <p className="m-0 text-xs text-muted-foreground">Use ⋯ to move a map into an area.</p>
          </section>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="view-dots flex-1 overflow-auto px-12 pt-10 pb-16">
      <div className="mb-6">
        <motion.h1
          className="m-0 font-display text-5xl leading-none font-bold tracking-tight"
          initial={navigating() ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring.gentle}
        >
          {greeting()}
        </motion.h1>
        <p className="mt-2.5 text-base text-muted-foreground">
          {areas.length} area{areas.length === 1 ? "" : "s"} · {maps.length} map{maps.length === 1 ? "" : "s"} · {thingCount} thing
          {thingCount === 1 ? "" : "s"}
          {unsortedCount > 0 && (
            <>
              {" · "}
              <Button variant="link" className="h-auto p-0 text-base" onClick={onShowUnsorted}>
                {unsortedCount} unsorted
              </Button>
            </>
          )}
        </p>
      </div>
      <Rediscover {...rediscover} compact />
      <h2 className="mt-9 mb-0 font-display text-xl font-semibold tracking-tight">Areas</h2>
      <Deck
        cards={deckCards}
        footer={
          <Button
            variant="outline"
            size="sm"
            className="rounded-full border-dashed text-muted-foreground"
            onClick={() => {
              const n = prompt("Name of the new area", "");
              if (n?.trim()) setAreas((as) => void as.push({ id: Math.random().toString(36).slice(2, 10), name: n.trim(), mapIds: [] }));
            }}
          >
            + Add area
          </Button>
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------- Rediscover

export type RediscoverAction = "open" | "interested" | "skip" | "less" | "hide" | "archive";

/**
 * Things worth coming back to. Full screen on ⌘2; `compact` is the strip on
 * the Atlas: one big card and a couple of small ones.
 */
export function Rediscover({ lib, maps, whereIs, pick, onAction, markShown, compact }: RediscoverProps & { compact?: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const seen = useRef(new Set<string>());
  const n = 3;
  const fill = (keep: string[], k: number) => {
    const fresh = pick(k, new Set([...seen.current, ...keep])).map((t) => t.id);
    fresh.forEach((id) => seen.current.add(id));
    if (fresh.length) markShown(fresh);
    setIds([...keep, ...fresh]);
  };
  useEffect(() => fill([], n), []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (id: string, a: RediscoverAction) => {
    onAction(id, a);
    if (a !== "open") fill(ids.filter((x) => x !== id), 1);
  };
  const cards = ids.map((id) => lib.things[id]).filter(Boolean);
  const enter = (i: number) => ({
    initial: navigating() ? false : { opacity: 0, y: 14, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, scale: 0.96, transition: exit() },
    transition: { ...spring.default, delay: i * 0.04, opacity: { ...fade(), delay: i * 0.04 } },
  });

  const actions = (t: Thing) => (
    <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
      <Button data-ripple onClick={() => act(t.id, "open")}>
        Open
      </Button>
      <Button data-ripple variant="secondary" onClick={() => act(t.id, "interested")} title="Keep it around, and ask again later">
        Still want it
      </Button>
      <Button data-ripple variant="ghost" onClick={() => act(t.id, "skip")} title="Show me something else for now">
        Not now
      </Button>
      <select
        className="text-field ml-auto h-9 w-12 px-2 py-0 text-center"
        value=""
        title="More"
        onChange={(e) => e.target.value && act(t.id, e.target.value as RediscoverAction)}
      >
        <option value="">⋯</option>
        <option value="less">Show less often</option>
        <option value="hide">Never suggest this</option>
        <option value="archive">Archive it</option>
      </select>
    </div>
  );
  const hero = (t: Thing, i: number) => (
    <motion.article
      key={t.id}
      layout="position"
      {...enter(i)}
      whileHover="hover"
      className="relative flex min-h-[250px] flex-col overflow-hidden rounded-2xl border bg-card p-6 text-card-foreground shadow-sm"
      style={toneVars(colorOf(lib, t)) as React.CSSProperties}
    >
      <motion.svg
        className="pointer-events-none absolute -top-16 -right-16 size-64 opacity-60"
        viewBox="0 0 100 100"
        aria-hidden
        variants={{ hover: { rotate: 20, scale: 1.04 } }}
        transition={spring.gentle}
      >
        <path d={shapeFor(t.id)} fill="var(--bg)" />
      </motion.svg>
      <div className="relative text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Rediscover{templateOf(lib, t) ? ` · ${templateOf(lib, t)!.name}` : ""}
        {t.touchedAt ? ` · untouched ${ago(t.touchedAt)}` : ""}
      </div>
      <h3
        className="relative mt-2.5 mb-1.5 max-w-[75%] cursor-pointer font-display text-4xl leading-[1.05] font-bold tracking-tight"
        onClick={() => act(t.id, "open")}
      >
        {t.text}
      </h3>
      {(leftOffOf(t) || firstNoteOf(t)) && (
        <p className="relative m-0 text-base whitespace-pre-wrap text-foreground/85">
          {leftOffOf(t) ? "Left off: " + firstLine(leftOffOf(t)) : firstLine(firstNoteOf(t))}
        </p>
      )}
      <p className="relative mt-1.5 mb-3 text-xs text-muted-foreground">{whereText(lib, maps, whereIs(t.id), t.id)}</p>
      <div className="relative mt-auto">
        {actions(t)}
      </div>
    </motion.article>
  );
  const small = (t: Thing, i: number) => (
    <motion.article
      key={t.id}
      layout="position"
      {...enter(i)}
      whileHover="hover"
      whileTap={{ scale: 0.98 }}
      className="flex flex-1 cursor-pointer items-center gap-3.5 rounded-2xl border p-4"
      style={{ ...(toneVars(colorOf(lib, t)) as React.CSSProperties), background: "var(--bg)", color: "var(--on)" }}
      onClick={() => act(t.id, "open")}
    >
      <motion.svg className="size-11 shrink-0" viewBox="0 0 100 100" aria-hidden variants={{ hover: { rotate: 30 } }} transition={spring.gentle}>
        <path d={shapeFor(t.id)} fill="var(--v)" />
      </motion.svg>
      <div className="min-w-0">
        <b className="block truncate text-base font-semibold">{t.text}</b>
        <span className="text-xs opacity-75">
          {[templateOf(lib, t)?.name, t.touchedAt && ago(t.touchedAt), leftOffOf(t) && firstLine(leftOffOf(t))].filter(Boolean).join(" · ")}
        </span>
      </div>
    </motion.article>
  );
  const empty = (msg: string) => <div className="rounded-2xl border border-dashed bg-card/60 px-6 py-5 text-[15px] text-muted-foreground">{msg}</div>;

  if (compact) {
    if (!cards.length) return empty("Nothing to rediscover yet. Things you haven't touched for a few days show up here.");
    return (
      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4">
        <AnimatePresence mode="popLayout" initial={!navigating()}>
          {hero(cards[0], 0)}
        </AnimatePresence>
        {cards.length > 1 && (
          <div className="flex flex-col gap-3">
            <AnimatePresence mode="popLayout">
              {cards.slice(1).map((t, i) => (
                small(t, i + 1)
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="view-dots flex-1 overflow-auto px-12 pt-10 pb-16">
      <div className="mb-6">
        <motion.h1
          className="m-0 font-display text-5xl leading-none font-bold tracking-tight"
          initial={navigating() ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring.gentle}
        >
          Rediscover
        </motion.h1>
        <p className="mt-2.5 text-base text-muted-foreground">Things from your life you might enjoy returning to. No pressure: ignore them if you like.</p>
      </div>
      {cards.length === 0 ? (
        empty("Nothing to suggest right now. Things you haven't touched for a few days show up here, so come back another time.")
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(380px,1fr))] gap-4">
          <AnimatePresence mode="popLayout">
            {cards.map((t, i) => (
              hero(t, i)
            ))}
          </AnimatePresence>
        </div>
      )}
      <div className="mt-5">
        <Button data-ripple variant="secondary" onClick={() => fill([], n)}>
          Show me others
        </Button>
      </div>
    </div>
  );
}

export const rediscoverPatch = (a: RediscoverAction): Partial<Thing> | null =>
  a === "interested"
    ? { interestedAt: nowIso(), rediscover: undefined }
    : a === "less"
      ? { rediscover: "less" }
      : a === "hide"
        ? { rediscover: "hidden" }
        : a === "archive"
          ? { lifecycle: "archived" }
          : null;
