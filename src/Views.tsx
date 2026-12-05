// Screens around the map editor: Atlas, Rediscover, Search, Quick Capture and
// the card that shows a thing that isn't open on a map.
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapMeta, Places } from "./api";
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
    <span className="meta">
      {tpl && <span className="type-badge">{tpl.name}</span>}
      {st && <span>{statusLabel(st)}</span>}
      {isArchived(t) && <span>Archived</span>}
    </span>
  );
}

// ---------------------------------------------------------------- Quick Capture

export function CaptureBox({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  const [val, setVal] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  return (
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Quick capture</h3>
        <p className="hint">
          Type a thought and press Enter. It goes to <b>Unsorted</b> (left side). Drag it onto a map whenever you
          like, or never.
        </p>
        <input
          className="capture"
          autoFocus
          value={val}
          placeholder="I want to get back into reading science fiction…"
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
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal search" onMouseDown={(e) => e.stopPropagation()}>
        <input
          className="capture"
          autoFocus
          value={q}
          placeholder="Search everything: titles, notes, where I left off…"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(results.length - 1, s + 1)));
            if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
            if (e.key === "Enter" && results[sel]) onPick(results[sel].id);
          }}
        />
        {q.trim() && results.length === 0 && <p className="muted">Nothing found for “{q}”.</p>}
        <ul className="results" ref={listRef}>
          {results.map((t, i) => (
            <li key={t.id} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => onPick(t.id)}>
              <div className="r-title">
                {t.text || "(empty)"} <Meta t={t} lib={lib} />
              </div>
              <div className="r-sub">
                {whereText(lib, maps, whereIs(t.id), t.id)}
                {leftOffOf(t) && <> · {firstLine(leftOffOf(t))}</>}
              </div>
            </li>
          ))}
        </ul>
        <p className="hint">↑ ↓ to choose, Enter to open, Esc to close.</p>
      </div>
    </div>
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
    <div className="modal-bg" onMouseDown={close}>
      <div className="modal thing-card" onMouseDown={(e) => e.stopPropagation()}>
        <input
          className="capture title"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            if (e.key === "Enter") (e.target as HTMLElement).blur();
          }}
        />
        <div className="muted small">{whereText(lib, maps, mapIds, t.id)}</div>
        <div className="thing-card-body">
          <ThingEditor t={t} lib={lib} edit={edit} onManageTemplates={onManageTemplates} />
          <label className="chkbox archive-box">
            <input
              type="checkbox"
              checked={isArchived(t)}
              onChange={(e) => edit((tt) => void (e.target.checked ? (tt.lifecycle = "archived") : tt.lifecycle === "archived" && delete tt.lifecycle))}
            />
            Archived
          </label>
        </div>
        <div className="modal-actions spread">
          <span>
            {mapIds.map((id) => (
              <button key={id} onClick={() => (save(), onOpenOn(id))}>
                Open on {maps.find((m) => m.id === id)?.title || "Untitled"}
              </button>
            ))}
            {mapIds.length === 0 && maps.length > 0 && (
              <select value="" onChange={(e) => e.target.value && (save(), onPutOn(e.target.value))}>
                <option value="">Put on a map…</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title || "Untitled"}
                  </option>
                ))}
              </select>
            )}
          </span>
          <span>
            {mapIds.length === 0 && (
              <button
                className="danger"
                onClick={() => {
                  if (confirm(`Delete “${t.text || "(empty)"}” for good?`)) onDelete();
                }}
              >
                Delete
              </button>
            )}
            <button className="primary" onClick={close}>
              Done
            </button>
          </span>
        </div>
      </div>
    </div>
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
            <p className="hint small">Use ⋯ to move a map into an area.</p>
          </section>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="view atlas">
      <div className="view-head">
        <h1 className="display">{greeting()}</h1>
        <p className="sub">
          {areas.length} area{areas.length === 1 ? "" : "s"} · {maps.length} map{maps.length === 1 ? "" : "s"} · {thingCount} thing
          {thingCount === 1 ? "" : "s"}
          {unsortedCount > 0 && (
            <>
              {" · "}
              <button className="text-btn" onClick={onShowUnsorted}>
                {unsortedCount} unsorted
              </button>
            </>
          )}
        </p>
      </div>
      <Rediscover {...rediscover} compact />
      <h2 className="section-title">Areas</h2>
      <Deck
        cards={deckCards}
        footer={
          <button
            className="deck-add"
            onClick={() => {
              const n = prompt("Name of the new area", "");
              if (n?.trim()) setAreas((as) => void as.push({ id: Math.random().toString(36).slice(2, 10), name: n.trim(), mapIds: [] }));
            }}
          >
            + Add area
          </button>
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

  const Actions = ({ t }: { t: Thing }) => (
    <div className="rd-actions">
      <button className="primary" onClick={() => act(t.id, "open")}>
        Open
      </button>
      <button onClick={() => act(t.id, "interested")} title="Keep it around, and ask again later">
        Still want it
      </button>
      <button onClick={() => act(t.id, "skip")} title="Show me something else for now">
        Not now
      </button>
      <select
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
  const Hero = ({ t }: { t: Thing }) => (
    <article className="rd-hero">
      <svg className="sun" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="48" />
        <path d={shapeFor(t.id)} transform="translate(18 18) scale(.64)" />
      </svg>
      <div className="rd-kicker">
        ✺ Rediscover{templateOf(lib, t) ? ` · ${templateOf(lib, t)!.name}` : ""}
        {t.touchedAt ? ` · untouched ${ago(t.touchedAt)}` : ""}
      </div>
      <h3 onClick={() => act(t.id, "open")}>{t.text}</h3>
      {(leftOffOf(t) || firstNoteOf(t)) && <p className="rd-left">{leftOffOf(t) ? "Left off: " + firstLine(leftOffOf(t)) : firstLine(firstNoteOf(t))}</p>}
      <p className="rd-where">{whereText(lib, maps, whereIs(t.id), t.id)}</p>
      <Actions t={t} />
    </article>
  );
  const Small = ({ t }: { t: Thing }) => (
    <article className="rd-small" style={toneVars(colorOf(lib, t)) as React.CSSProperties} onClick={() => act(t.id, "open")}>
      <svg className="rd-shape" viewBox="0 0 100 100" aria-hidden>
        <path d={shapeFor(t.id)} />
      </svg>
      <div>
        <b>{t.text}</b>
        <span>
          {[templateOf(lib, t)?.name, t.touchedAt && ago(t.touchedAt), leftOffOf(t) && firstLine(leftOffOf(t))].filter(Boolean).join(" · ")}
        </span>
      </div>
    </article>
  );

  if (compact) {
    if (!cards.length)
      return (
        <div className="rd-empty">
          ✺ Nothing to rediscover yet. Things you haven't touched for a few days show up here.
        </div>
      );
    return (
      <div className="rd-strip">
        <Hero t={cards[0]} />
        {cards.length > 1 && (
          <div className="rd-side">
            {cards.slice(1).map((t) => (
              <Small key={t.id} t={t} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="view rediscover">
      <div className="view-head">
        <h1 className="display">Rediscover</h1>
        <p className="sub">Things from your life you might enjoy returning to. No pressure: ignore them if you like.</p>
      </div>
      {cards.length === 0 ? (
        <div className="rd-empty">
          Nothing to suggest right now. Things you haven't touched for a few days show up here, so come back another time.
        </div>
      ) : (
        <div className="rd-grid">
          {cards.map((t) => (
            <Hero key={t.id} t={t} />
          ))}
        </div>
      )}
      <div className="rd-more">
        <button className="tonal" onClick={() => fill([], n)}>
          Show me others
        </button>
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
