// Data model and pure operations for MindMap.
//
// Since format v4 the information about a bubble lives in a shared library of
// *things* (one per book, game, idea…), and each map only stores *placements*:
// where a thing sits on that map. The same thing can sit on several maps, and
// editing it on one map changes it everywhere.

/** System states kept outside the Status module: captured-not-placed, and put away. */
export type Lifecycle = "unsorted" | "archived";
export type Size = "s" | "m" | "l";

export type ModuleKind = "progress" | "percent" | "counter" | "field" | "status" | "note" | "image" | "checklist" | "link" | "rating";
export type StatusValue = "want" | "doing" | "paused" | "done" | "dropped";
export type CheckItem = { id: string; text: string; done?: boolean };

/**
 * One block of information on a bubble. Every bubble can hold any module;
 * which fields a module uses depends on its kind:
 *  progress: title, current, total, unit   field: key, value
 *  status: status                          note: title, text
 *  image: file, caption                    checklist: title, items
 *  link: url, label                        rating: rating (1-5)
 *  percent: title, current (0-100)        counter: title, current, unit
 */
export type Module = {
  id: string;
  kind: ModuleKind;
  title?: string;
  current?: number;
  total?: number;
  unit?: string;
  key?: string;
  value?: string;
  status?: StatusValue;
  text?: string;
  file?: string;
  caption?: string;
  items?: CheckItem[];
  url?: string;
  label?: string;
  rating?: number;
};

/** A user-made kind of thing ("Book", "Anime"…): a name, a color and the modules a new one starts with. */
export type Template = { id: string; name: string; color?: string; modules: Module[] };

/** What a thing is: stored once, in the library. */
export type Thing = {
  id: string;
  text: string;
  templateId?: string;
  modules?: Module[];
  /** id of the module shown in miniature on the collapsed bubble (default: picked automatically) */
  pinned?: string;
  size?: Size; // unset = m
  lifecycle?: Lifecycle; // unset = normal
  /** only map titles use this now; real things keep notes in Note modules */
  notes?: string;
  color?: string; // key of COLORS
  /** ISO time this thing was last created/edited/moved/touched */
  touchedAt?: string;
  createdAt?: string;
  /** map titles (and old inboxes) are things too, but not "real" ones */
  kind?: "map" | "inbox";
  /** Rediscover: "less" = show less often, "hidden" = never suggest */
  rediscover?: "less" | "hidden";
  /** last time "Still interested" was pressed on a Rediscover card */
  interestedAt?: string;
  /** last time Rediscover showed it (so it doesn't repeat right away) */
  shownAt?: string;
};

/** A life area on the Atlas, holding maps (spaces). */
export type Area = { id: string; name: string; mapIds: string[] };

/** A free link between two things, shown on every map where both appear. */
export type Link = { id: string; a: string; b: string };

export type Library = {
  version: 2;
  things: Record<string, Thing>;
  links: Link[];
  templates?: Template[];
  /** captured things not placed on any map yet, newest first */
  unsorted?: string[];
  /** Atlas areas; unset until the Atlas is first opened */
  areas?: Area[];
};

/** Where a thing sits on one map. */
export type MNode = {
  id: string;
  thingId: string;
  parentId: string | null;
  children: string[];
  collapsed?: boolean;
  kind?: "inbox";
  /** for a child of the map's main bubble: which side of it the bubble grows from */
  side?: Side;
  /** on the map's main bubble: sides whose bubbles are folded away */
  hiddenSides?: Side[];
  /** legacy (before v0.9): where the user dropped this bubble. Ignored: the layout is automatic. */
  x?: number;
  y?: number;
};

export type MapDoc = {
  version: 4;
  id: string;
  rootId: string;
  nodes: Record<string, MNode>;
  inboxId?: string;
  updatedAt?: string;
};

/** One map plus the shared library: everything the editor works on. */
export type World = { map: MapDoc; lib: Library };

/**
 * Bubble tones (keys are stored in the data). The real colors live in
 * styles/tokens.css as --c-<key> (card), --c-<key>-on (text), --c-<key>-v (accent)
 * and --c-<key>-line (connecting line), per light/dark theme.
 */
export const COLOR_KEYS = [
  "blue", "sky", "cyan", "teal", "green", "lime", "yellow", "orange", "coral", "red",
  "pink", "fuchsia", "purple", "indigo", "brown", "slate", "gray",
] as const;
export const DEFAULT_TONE = "blue";
export const COLORS: Record<string, { bg: string; border: string }> = Object.fromEntries(
  COLOR_KEYS.map((k) => [k, { bg: `var(--c-${k})`, border: `var(--c-${k}-v)` }]),
);
/** CSS variables that paint a bubble (or anything else) in one tone. */
export const toneVars = (key?: string): Record<string, string> => {
  const k = key && COLORS[key] ? key : DEFAULT_TONE;
  return { "--bg": `var(--c-${k})`, "--on": `var(--c-${k}-on)`, "--v": `var(--c-${k}-v)`, "--line": `var(--c-${k}-line)` };
};

export const SIZES: { key: Size; label: string; w: number; font: number; chars: number }[] = [
  { key: "s", label: "S", w: 170, font: 14, chars: 16 },
  { key: "m", label: "M", w: 230, font: 17, chars: 19 },
  { key: "l", label: "L", w: 310, font: 21, chars: 22 },
];
export const sizeInfo = (s?: Size) => SIZES.find((x) => x.key === (s ?? "m")) ?? SIZES[1];

export const MODULE_KINDS: { kind: ModuleKind; label: string; hint: string }[] = [
  { kind: "progress", label: "Progress", hint: "How far along: pages, episodes, %…" },
  { kind: "percent", label: "Percentage", hint: "Just a % out of 100, like a course 40% done" },
  { kind: "counter", label: "Counter", hint: "A plain number to count up or down, no total" },
  { kind: "status", label: "Status", hint: "Want / In progress / Paused / Done / Dropped" },
  { kind: "note", label: "Note", hint: "Free text, like where you left off" },
  { kind: "field", label: "Field", hint: "A name and a value, like Author: Tolkien" },
  { kind: "checklist", label: "Checklist", hint: "Items to tick off" },
  { kind: "rating", label: "Rating", hint: "1 to 5 stars" },
  { kind: "link", label: "Link", hint: "A web address" },
  { kind: "image", label: "Image", hint: "A cover or picture, kept on this Mac" },
];
export const kindLabel = (k: ModuleKind) => MODULE_KINDS.find((x) => x.kind === k)?.label ?? k;

export const STATUSES: { key: StatusValue; label: string }[] = [
  { key: "want", label: "Want" },
  { key: "doing", label: "In progress" },
  { key: "paused", label: "Paused" },
  { key: "done", label: "Done" },
  { key: "dropped", label: "Dropped" },
];
export const statusLabel = (s?: StatusValue) => STATUSES.find((x) => x.key === s)?.label ?? "";

export const nowIso = () => new Date().toISOString();
export const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

export const emptyLibrary = (): Library => ({ version: 2, things: {}, links: [], templates: [] });

// ---- modules & templates ------------------------------------------------

export const newModule = (kind: ModuleKind, extra: Partial<Module> = {}): Module => ({
  id: uid(),
  kind,
  ...(kind === "checklist" ? { items: [] } : {}),
  ...extra,
});

export const statusOf = (t: Thing): StatusValue | undefined => t.modules?.find((m) => m.kind === "status")?.status;
export const isArchived = (t: Thing) => t.lifecycle === "archived";

/** Set (or clear) the Status module's value, adding the module when needed. */
export function setStatus(t: Thing, s?: StatusValue) {
  t.modules ??= [];
  let m = t.modules.find((x) => x.kind === "status");
  if (!m) {
    if (!s) return;
    m = newModule("status");
    t.modules.push(m);
  }
  if (s) m.status = s;
  else delete m.status;
}

export const templateOf = (lib: Library, t: Thing) =>
  t.templateId ? (lib.templates ?? []).find((x) => x.id === t.templateId) : undefined;
export const templateByName = (lib: Library, name: string) =>
  (lib.templates ?? []).find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
/** The bubble's color: its own, else its template's. */
export const colorOf = (lib: Library, t: Thing) => t.color ?? templateOf(lib, t)?.color;

const LEFT_OFF_RE = /left off|parei/i;
/** The text of a "Where I left off" note, if it has one. */
export const leftOffOf = (t: Thing) =>
  t.modules?.find((m) => m.kind === "note" && m.text?.trim() && LEFT_OFF_RE.test(m.title ?? ""))?.text;
export const firstNoteOf = (t: Thing) => t.modules?.find((m) => m.kind === "note" && m.text?.trim())?.text;

/** The module shown in miniature on the collapsed bubble. */
export function pinnedModule(t: Thing): Module | undefined {
  const ms = t.modules ?? [];
  if (!ms.length) return undefined;
  const p = t.pinned && ms.find((m) => m.id === t.pinned);
  if (p) return p;
  for (const k of ["progress", "percent", "counter", "status", "rating", "checklist"] as ModuleKind[]) {
    const m = ms.find((x) => x.kind === k);
    if (m) return m;
  }
  return ms[0];
}

const norm = (s?: string) => (s ?? "").trim().toLowerCase();
/** Two modules fill the same slot (so a template doesn't add a second "Author"). */
const sameSlot = (a: Module, b: Module) =>
  a.kind === b.kind && (a.kind === "status" || a.kind === "rating" || norm(a.title ?? a.key) === norm(b.title ?? b.key));

/** A module's shape without its values: what a template stores. */
export function blueprint(m: Module): Module {
  const out: Module = { id: uid(), kind: m.kind };
  for (const k of ["title", "key", "unit", "total", "label"] as const) if (m[k] !== undefined && m[k] !== "") (out as Record<string, unknown>)[k] = m[k];
  if (m.kind === "checklist") out.items = (m.items ?? []).map((i) => ({ id: uid(), text: i.text }));
  return out;
}
const fromBlueprint = (m: Module): Module => ({ ...blueprint(m), ...(startsAtZero(m.kind) ? { current: 0 } : {}) });
/** Kinds whose number starts at 0 (shown as 0, not empty). */
export const startsAtZero = (k: ModuleKind) => k === "progress" || k === "percent" || k === "counter";
/** A percentage kept within 0–100. */
export const clampPct = (n?: number) => Math.max(0, Math.min(100, Math.round(n ?? 0)));

/** A module nobody has filled in yet. */
export function isEmptyModule(m: Module): boolean {
  switch (m.kind) {
    case "progress":
    case "percent":
    case "counter":
      return !m.current;
    case "field":
      return !m.value?.trim();
    case "status":
      return !m.status;
    case "note":
      return !m.text?.trim();
    case "checklist":
      return !(m.items ?? []).some((i) => i.done);
    case "link":
      return !m.url;
    case "rating":
      return !m.rating;
    case "image":
      return !m.file;
  }
}

/**
 * Give a thing this template, adding the template's modules it doesn't have
 * yet. When it switches from another template, that template's modules that
 * were never filled in (and the new one doesn't use) are dropped.
 */
export function applyTemplate(t: Thing, tpl: Template, previous?: Template) {
  t.templateId = tpl.id;
  t.modules ??= [];
  if (previous && previous.id !== tpl.id)
    t.modules = t.modules.filter(
      (m) => !(isEmptyModule(m) && previous.modules.some((b) => sameSlot(b, m)) && !tpl.modules.some((b) => sameSlot(b, m))),
    );
  for (const m of tpl.modules) if (!t.modules.some((x) => sameSlot(x, m))) t.modules.push(fromBlueprint(m));
}

/** Every thing using `fromId` moves to `intoId`; `fromId` disappears. */
export function mergeTemplates(lib: Library, fromId: string, intoId: string) {
  for (const t of Object.values(lib.things)) if (t.templateId === fromId) t.templateId = intoId;
  lib.templates = (lib.templates ?? []).filter((x) => x.id !== fromId);
}
export function deleteTemplate(lib: Library, id: string) {
  for (const t of Object.values(lib.things)) if (t.templateId === id) delete t.templateId;
  lib.templates = (lib.templates ?? []).filter((x) => x.id !== id);
}

/** All the words in a module, for search. */
export const moduleText = (m: Module) =>
  [m.title, m.key, m.value, m.text, m.unit, m.caption, m.label, m.url, statusLabel(m.status), ...(m.items ?? []).map((i) => i.text)]
    .filter(Boolean)
    .join(" ");

/** Short one-line summary of a module (titles, Rediscover…). */
export function moduleSummary(m: Module): string {
  switch (m.kind) {
    case "progress":
      return `${m.title ? m.title + ": " : ""}${m.current ?? 0}${m.total ? " / " + m.total : ""}${m.unit ? " " + m.unit : ""}`;
    case "percent":
      return `${m.title ? m.title + ": " : ""}${clampPct(m.current)}%`;
    case "counter":
      return `${m.title ? m.title + ": " : ""}${m.current ?? 0}${m.unit ? " " + m.unit : ""}`;
    case "field":
      return `${m.key || "Field"}: ${m.value ?? ""}`;
    case "status":
      return statusLabel(m.status) || "No status";
    case "note":
      return (m.text ?? "").split("\n").find((l) => l.trim()) ?? m.title ?? "";
    case "checklist": {
      const items = m.items ?? [];
      return `${m.title ? m.title + ": " : ""}${items.filter((i) => i.done).length} / ${items.length}`;
    }
    case "link":
      return m.label || m.url || "Link";
    case "rating":
      return m.rating ? "★".repeat(m.rating) + "☆".repeat(5 - m.rating) : "Not rated";
    case "image":
      return m.caption || "Image";
  }
}

/** The thing shown by a bubble. A missing thing (should never happen) gets a placeholder. */
export function th(w: World, nodeId: string): Thing {
  const n = w.map.nodes[nodeId];
  let t = w.lib.things[n.thingId];
  if (!t) {
    t = { id: n.thingId, text: "(missing)", touchedAt: nowIso() };
    w.lib.things[n.thingId] = t;
  }
  return t;
}
/** Read-only variant for render code: never writes the placeholder. */
export const thing = (w: World, nodeId: string): Thing =>
  w.lib.things[w.map.nodes[nodeId]?.thingId] ?? { id: "", text: "(missing)" };

export const touch = (w: World, id: string) => {
  if (w.map.nodes[id]) th(w, id).touchedAt = nowIso();
};

/** Placement id of a thing on this map (each thing appears at most once per map). */
export function nodeOfThing(map: MapDoc, thingId: string): string | undefined {
  for (const n of Object.values(map.nodes)) if (n.thingId === thingId) return n.id;
  return undefined;
}

/** Make sure the map and its things are consistent (fills gaps, never removes content). */
export function normalize(w: World) {
  w.lib.links ??= [];
  w.lib.unsorted ??= [];
  w.lib.templates ??= [];
  for (const id of Object.keys(w.map.nodes)) th(w, id);
  th(w, w.map.rootId).kind = "map";
}

/** A "real" thing (not a map title or an old inbox). */
export const isReal = (t?: Thing) => !!t && !t.kind;

/** Quick capture: a new thing in the shared Unsorted list. Returns its id. */
export function capture(lib: Library, text: string): string {
  const id = uid();
  lib.things[id] = { id, text, lifecycle: "unsorted", touchedAt: nowIso(), createdAt: nowIso() };
  lib.unsorted = [id, ...(lib.unsorted ?? [])];
  return id;
}

/** Take a thing out of Unsorted (it now sits on a map). */
export function unUnsort(lib: Library, thingId: string) {
  lib.unsorted = (lib.unsorted ?? []).filter((x) => x !== thingId);
  const t = lib.things[thingId];
  if (t?.lifecycle === "unsorted") delete t.lifecycle;
}

/** Delete a thing everywhere it isn't placed (only for unplaced things). */
export function deleteThing(lib: Library, thingId: string) {
  delete lib.things[thingId];
  lib.unsorted = (lib.unsorted ?? []).filter((x) => x !== thingId);
  lib.links = lib.links.filter((l) => l.a !== thingId && l.b !== thingId);
}

export const SUGGESTED_AREAS = ["My life", "Entertainment", "Learning", "Home", "Career"];
export function ensureAreas(lib: Library): Area[] {
  lib.areas ??= SUGGESTED_AREAS.map((name) => ({ id: uid(), name, mapIds: [] }));
  return lib.areas;
}
export const areaOfMap = (lib: Library, mapId: string) => (lib.areas ?? []).find((a) => a.mapIds.includes(mapId));

/** Plain-text search over every real thing: title, every module, template name. */
export function search(lib: Library, query: string, limit = 40): Thing[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { t: Thing; score: number }[] = [];
  for (const t of Object.values(lib.things)) {
    if (!isReal(t)) continue;
    const title = t.text.toLowerCase();
    const rest = [t.notes, ...(t.modules ?? []).map(moduleText), templateOf(lib, t)?.name]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    let score = 0;
    let all = true;
    for (const w of words) {
      if (title.includes(w)) score += title.startsWith(w) ? 4 : 3;
      else if (rest.includes(w)) score += 1;
      else all = false;
    }
    if (all) scored.push({ t, score: score + (isArchived(t) ? -1 : 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score || (b.t.touchedAt ?? "").localeCompare(a.t.touchedAt ?? ""))
    .slice(0, limit)
    .map((x) => x.t);
}

const DAY_MS = 86400000;
/**
 * Rediscover: pick up to `n` things worth returning to. Favors In progress and
 * Paused things not touched lately, spreads picks across areas, skips what
 * was just shown, and adds a little randomness. Never looks at deadlines.
 */
export function pickRediscover(
  lib: Library,
  areaOf: (thingId: string) => string,
  n = 3,
  exclude: Set<string> = new Set(),
  rand: () => number = Math.random,
): Thing[] {
  const now = Date.now();
  const cands: { t: Thing; score: number; area: string }[] = [];
  for (const t of Object.values(lib.things)) {
    if (!isReal(t) || exclude.has(t.id) || t.rediscover === "hidden" || !t.text.trim()) continue;
    if (isArchived(t)) continue;
    const st = statusOf(t);
    const idle = t.touchedAt ? (now - Date.parse(t.touchedAt)) / DAY_MS : 30;
    if (idle < 3) continue; // you just saw it
    let score = Math.min(idle, 120) + 10;
    if (st === "doing" || st === "paused") score *= 1.5;
    if (st === "want") score *= 1.2;
    if (st === "done") score *= 0.5;
    if (st === "dropped") score *= 0.3;
    if (leftOffOf(t)) score *= 1.3; // easy to pick back up
    if (t.interestedAt && now - Date.parse(t.interestedAt) > 14 * DAY_MS) score *= 1.3;
    if (t.rediscover === "less") score *= 0.25;
    if (t.shownAt && now - Date.parse(t.shownAt) < 2 * DAY_MS) score *= 0.2;
    score *= 0.5 + rand();
    cands.push({ t, score, area: areaOf(t.id) });
  }
  cands.sort((a, b) => b.score - a.score);
  const out: typeof cands = [];
  const usedAreas = new Set<string>();
  for (const c of cands) {
    if (out.length >= n) break;
    if (usedAreas.has(c.area)) continue;
    out.push(c);
    usedAreas.add(c.area);
  }
  for (const c of cands) if (out.length < n && !out.includes(c)) out.push(c); // fewer areas than cards
  return out.map((c) => c.t);
}

/** Links touching things on this map, translated to placement ids (both ends must be on the map). */
export function mapLinks(w: World): { id: string; a: string; b: string }[] {
  const byThing = new Map<string, string>();
  for (const n of Object.values(w.map.nodes)) byThing.set(n.thingId, n.id);
  const out: { id: string; a: string; b: string }[] = [];
  for (const l of w.lib.links) {
    const a = byThing.get(l.a);
    const b = byThing.get(l.b);
    if (a && b) out.push({ id: l.id, a, b });
  }
  return out;
}

/** Link or unlink the things behind two bubbles. */
export function toggleLink(w: World, a: string, b: string) {
  if (a === b) return;
  const ta = w.map.nodes[a].thingId;
  const tb = w.map.nodes[b].thingId;
  if (ta === tb) return;
  const i = w.lib.links.findIndex((l) => (l.a === ta && l.b === tb) || (l.a === tb && l.b === ta));
  if (i >= 0) w.lib.links.splice(i, 1);
  else w.lib.links.push({ id: uid(), a: ta, b: tb });
  touch(w, a);
  touch(w, b);
}

/** Remove `#tag` from the text of every thing on this map. */
export function dropTag(w: World, tag: string) {
  const re = new RegExp(`\\s*#${tag}(?![\\p{L}\\p{N}_-])`, "giu");
  for (const id of Object.keys(w.map.nodes)) {
    const t = th(w, id);
    const s = t.text.replace(re, "").trim();
    if (s !== t.text) t.text = s;
  }
}

export const stripTags = (text: string) => text.replace(TAG_RE, "").replace(/\s{2,}/g, " ").trim();

/** A brand-new map, with its title thing added to `lib`. */
export function newMap(lib: Library, title = "New map"): MapDoc {
  const rootId = uid();
  const thingId = uid();
  lib.things[thingId] = { id: thingId, text: title, kind: "map", touchedAt: nowIso(), createdAt: nowIso() };
  const map: MapDoc = {
    version: 4,
    id: uid(),
    rootId,
    nodes: { [rootId]: { id: rootId, thingId, parentId: null, children: [] } },
  };
  return map;
}

const TAG_RE = /#([\p{L}\p{N}_-]+)/gu;
export const tagsOf = (text: string) =>
  [...text.matchAll(TAG_RE)].map((m) => m[1].toLowerCase());

/** Split text into plain parts and tag parts, for rendering tags as chips. */
export function splitTags(text: string): { text: string; tag?: string }[] {
  const out: { text: string; tag?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG_RE)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], tag: m[1].toLowerCase() });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const clone = (w: World): World => structuredClone(w);

/** New thing placed as a child of `parentId`. Returns the new bubble's (placement) id. */
export function addChild(w: World, parentId: string, text = "", index?: number, extra: Partial<Thing> = {}, side?: Side): string {
  const thingId = uid();
  w.lib.things[thingId] = { id: thingId, text, touchedAt: nowIso(), createdAt: nowIso(), ...extra };
  return placeThing(w, thingId, parentId, index, side);
}

/** Put an existing thing on this map under `parentId`. Returns the placement id. */
export function placeThing(w: World, thingId: string, parentId: string, index?: number, side?: Side): string {
  const id = uid();
  const parent = w.map.nodes[parentId];
  w.map.nodes[id] = { id, thingId, parentId, children: [] };
  unUnsort(w.lib, thingId);
  touch(w, parentId);
  if (index === undefined) parent.children.push(id);
  else parent.children.splice(index, 0, id);
  parent.collapsed = false;
  settleSide(w.map, parentId, id, side);
  return id;
}

export function addSibling(w: World, id: string, text = ""): string {
  const n = w.map.nodes[id];
  if (!n.parentId) return addChild(w, id, text);
  const parent = w.map.nodes[n.parentId];
  return addChild(w, parent.id, text, parent.children.indexOf(id) + 1, {}, n.side);
}

/**
 * Remove a bubble and everything under it from this map. A thing that no
 * longer appears on any map (`elsewhere` says whether it sits on another map)
 * is removed from the library too, together with its links.
 */
export function remove(w: World, id: string, elsewhere: (thingId: string) => boolean) {
  const { map, lib } = w;
  const n = map.nodes[id];
  if (!n || !n.parentId) return;
  const parent = map.nodes[n.parentId];
  parent.children = parent.children.filter((c) => c !== id);
  const gone: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    stack.push(...map.nodes[cur].children);
    gone.push(map.nodes[cur].thingId);
    delete map.nodes[cur];
  }
  for (const tid of gone) {
    if (elsewhere(tid)) continue;
    delete lib.things[tid];
    lib.links = lib.links.filter((l) => l.a !== tid && l.b !== tid);
  }
}

/** True if `id` is `ancestorId` or lies somewhere below it. */
export function isWithin(map: MapDoc, id: string, ancestorId: string): boolean {
  let cur: string | null = id;
  while (cur) {
    if (cur === ancestorId) return true;
    cur = map.nodes[cur]?.parentId ?? null;
  }
  return false;
}

export function move(w: World, id: string, newParentId: string, index?: number, side?: Side): boolean {
  const { map } = w;
  const n = map.nodes[id];
  if (!n.parentId || isWithin(map, newParentId, id)) return false;
  if (n.parentId !== newParentId && !hasRoom(map, newParentId, side)) return false;
  const oldParent = map.nodes[n.parentId];
  oldParent.children = oldParent.children.filter((c) => c !== id);
  const np = map.nodes[newParentId];
  if (index === undefined) np.children.push(id);
  else np.children.splice(index, 0, id);
  np.collapsed = false;
  n.parentId = newParentId;
  clearPositions(map, id);
  settleSide(map, newParentId, id, side);
  touch(w, id);
  return true;
}

export function reorder(map: MapDoc, id: string, delta: number) {
  const n = map.nodes[id];
  if (!n.parentId) return;
  const sibs = map.nodes[n.parentId].children;
  const i = sibs.indexOf(id);
  const j = Math.max(0, Math.min(sibs.length - 1, i + delta));
  if (i === j) return;
  sibs.splice(i, 1);
  sibs.splice(j, 0, id);
}

export function countDescendants(map: MapDoc, id: string): number {
  let c = 0;
  for (const k of map.nodes[id].children) c += 1 + countDescendants(map, k);
  return c;
}

/**
 * Parse an indented brain-dump into nested children of `parentId`.
 * Each non-empty line becomes a node; indentation (tab or 2+ spaces) nests it
 * under the line above. Leading bullets ("-", "*", "•", "1.") are stripped.
 */
export function brainDump(w: World, parentId: string, raw: string): { placed: number; unsorted: number } {
  const stack: { indent: number; id: string }[] = [{ indent: -1, id: parentId }];
  let count = 0;
  let spill = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const indent = line.replace(/\t/g, "  ").match(/^ */)![0].length;
    const text = line.trim().replace(/^([-*•]|\d+[.)])\s+/, "");
    if (!text) continue;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1].id;
    if (!parent || !hasRoom(w.map, parent)) {
      // no room left on the map for it: it waits in Unsorted instead
      capture(w.lib, text);
      spill++;
      stack.push({ indent, id: "" });
      continue;
    }
    const id = addChild(w, parent, text);
    stack.push({ indent, id });
    count++;
  }
  return { placed: count, unsorted: spill };
}

// ---- Layout -------------------------------------------------------------

export const NODE_W = 230;
const COL_GAP = 96;
const ROW_GAP = 20;
/** Width and (estimated) height of a bubble: its size, its text and its miniature module. */
export function bubbleBox(t: Thing): { w: number; h: number } {
  const len = t.text.length || 1;
  if (t.kind) {
    // map title: a big card in the primary color
    const lines = Math.max(1, Math.ceil(len / 15));
    return { w: Math.min(320, Math.max(180, len * 14 + 64)), h: 58 + lines * 30 };
  }
  const si = sizeInfo(t.size);
  const lines = Math.max(1, Math.ceil(len / si.chars));
  const line = Math.round(si.font * 1.25);
  const label = t.templateId ? 20 : 0;
  return { w: si.w, h: 30 + label + line * lines };
}

// ---- Flower layout (v0.9) ------------------------------------------------
// The main bubble sits in the middle; its children grow out of its four sides,
// at most two per side. Every other bubble holds at most two children, which
// keep growing outward in the direction of their branch.

export type Side = "r" | "l" | "b" | "t";
export const SIDE_ORDER: Side[] = ["r", "l", "b", "t"];
export const SIDE_NAMES: Record<Side, string> = { r: "right", l: "left", b: "bottom", t: "top" };
/** children per side of the main bubble, and per any other bubble */
export const MAX_PER_SIDE = 2;
export const MAX_KIDS = 2;
const V_GAP = 64;
const H_GAP = 28;

/** Which side each child of `rootId` sits on: its saved side, else the first side with room. */
export function rootSides(map: MapDoc, rootId: string): Map<string, Side> {
  const out = new Map<string, Side>();
  const count: Record<Side, number> = { r: 0, l: 0, b: 0, t: 0 };
  const kids = map.nodes[rootId]?.children ?? [];
  for (const k of kids) {
    const sd = map.nodes[k]?.side;
    if (sd) {
      out.set(k, sd);
      count[sd]++;
    }
  }
  let rr = 0;
  for (const k of kids) {
    if (out.has(k)) continue;
    let sd = SIDE_ORDER.find((x) => count[x] < MAX_PER_SIDE);
    if (!sd) sd = SIDE_ORDER[rr++ % 4]; // an old map with more than 8: spread the extra ones
    out.set(k, sd);
    count[sd]++;
  }
  return out;
}

/** Sides of the main bubble that still have room, in fill order. */
export function freeSides(map: MapDoc, rootId: string): Side[] {
  const count: Record<Side, number> = { r: 0, l: 0, b: 0, t: 0 };
  for (const sd of rootSides(map, rootId).values()) count[sd]++;
  return SIDE_ORDER.filter((x) => count[x] < MAX_PER_SIDE);
}

/** Can `parentId` take one more child (on `side`, for the main bubble)? */
export function hasRoom(map: MapDoc, parentId: string, side?: Side): boolean {
  const n = map.nodes[parentId];
  if (!n) return false;
  if (!n.parentId) {
    const free = freeSides(map, parentId);
    return side ? free.includes(side) : free.length > 0;
  }
  return n.children.length < MAX_KIDS;
}

/** Put a new child of the main bubble on `side` (or the first side with room). */
function settleSide(map: MapDoc, parentId: string, id: string, side?: Side) {
  const p = map.nodes[parentId];
  if (p.parentId) {
    delete map.nodes[id].side;
    return;
  }
  // freeze the sides of the others first, so adding one never shuffles them
  for (const [k, sd] of rootSides(map, parentId)) if (k !== id) map.nodes[k].side = sd;
  const free = SIDE_ORDER.filter((x) => {
    let c = 0;
    for (const k of p.children) if (k !== id && map.nodes[k].side === x) c++;
    return c < MAX_PER_SIDE;
  });
  map.nodes[id].side = side && free.includes(side) ? side : (free[0] ?? "r");
}

type Box = { x: number; y: number; w: number; h: number };
type Placed = Map<string, { x: number; y: number; depth: number; dir: Side }>;

/**
 * Lay out the branch hanging under `id` growing towards `dir`, with `id`'s
 * box at the origin. Returns the positions (relative) and the branch's bounds.
 */
function branch(
  w: World,
  ids: string[],
  dir: Side,
  depth: number,
  visible: (id: string) => boolean,
  out: Placed,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const horiz = dir === "r" || dir === "l";
  let cursor = 0;
  const place = (id: string, depth: number, main: number): number => {
    const n = w.map.nodes[id];
    const box = bubbleBox(thing(w, id));
    const kids = n.collapsed ? [] : n.children.filter(visible);
    const size = horiz ? box.h : box.w; // cross-axis size
    const next = horiz
      ? (k: string) => (dir === "r" ? main + box.w + COL_GAP : main - COL_GAP - bubbleBox(thing(w, k)).w)
      : (k: string) => (dir === "b" ? main + box.h + V_GAP : main - V_GAP - bubbleBox(thing(w, k)).h);
    let center: number;
    if (!kids.length) {
      center = cursor + size / 2;
      cursor += size + (horiz ? ROW_GAP : H_GAP);
    } else {
      const cs = kids.map((k) => place(k, depth + 1, next(k)));
      center = (cs[0] + cs[cs.length - 1]) / 2;
    }
    const cross = center - size / 2;
    out.set(id, horiz ? { x: main, y: cross, depth, dir } : { x: cross, y: main, depth, dir });
    return center;
  };
  for (const id of ids) {
    const box = bubbleBox(thing(w, id));
    place(id, depth, dir === "r" ? 0 : dir === "l" ? -box.w : dir === "b" ? 0 : -box.h);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const mine = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (!out.has(id)) continue;
    mine.add(id);
    const n = w.map.nodes[id];
    if (!n.collapsed) stack.push(...n.children);
  }
  for (const id of mine) {
    const p = out.get(id)!;
    const b = bubbleBox(thing(w, id));
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + b.w);
    maxY = Math.max(maxY, p.y + b.h);
  }
  return { minX, minY, maxX, maxY };
}

function shift(w: World, out: Placed, ids: string[], dx: number, dy: number) {
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    const p = out.get(id);
    if (!p) continue;
    p.x += dx;
    p.y += dy;
    stack.push(...w.map.nodes[id].children);
  }
}

/** Positions of every visible bubble: the flower around `rootId`. */
export function place(w: World, rootId: string, visible: (id: string) => boolean): Placed {
  const out: Placed = new Map();
  const root = w.map.nodes[rootId];
  const rb = bubbleBox(thing(w, rootId));
  const R: Box = { x: -rb.w / 2, y: -rb.h / 2, w: rb.w, h: rb.h };
  out.set(rootId, { x: R.x, y: R.y, depth: 0, dir: "r" });
  if (root.collapsed) return out;
  const kids = root.children.filter(visible);
  // the map's main bubble flowers out on four sides; a focused bubble grows to the right
  const sideOf = root.parentId ? new Map(kids.map((k) => [k, "r" as Side])) : rootSides(w.map, rootId);
  const hiddenSides = root.parentId ? [] : (root.hiddenSides ?? []);
  const group = (sd: Side) => (hiddenSides.includes(sd) ? [] : kids.filter((k) => sideOf.get(k) === sd));
  const boxes: Partial<Record<Side, Box>> = {};
  for (const sd of ["r", "l"] as Side[]) {
    const ids = group(sd);
    if (!ids.length) continue;
    const bb = branch(w, ids, sd, 1, visible, out);
    // centre the group on the main bubble, a column away from it
    const dx = sd === "r" ? R.x + R.w + COL_GAP : R.x - COL_GAP;
    const dy = -(bb.minY + bb.maxY) / 2;
    shift(w, out, ids, dx, dy);
    boxes[sd] = { x: bb.minX + dx, y: bb.minY + dy, w: bb.maxX - bb.minX, h: bb.maxY - bb.minY };
  }
  for (const sd of ["b", "t"] as Side[]) {
    const ids = group(sd);
    if (!ids.length) continue;
    const bb = branch(w, ids, sd, 1, visible, out);
    const dx = -(bb.minX + bb.maxX) / 2;
    let dy = sd === "b" ? R.y + R.h + V_GAP : R.y - V_GAP;
    // keep clear of the left and right groups where they overlap side by side
    const x0 = bb.minX + dx, x1 = bb.maxX + dx;
    for (const o of [boxes.r, boxes.l]) {
      if (!o || x1 <= o.x - H_GAP || x0 >= o.x + o.w + H_GAP) continue;
      if (sd === "b") dy = Math.max(dy, o.y + o.h + V_GAP - bb.minY);
      else dy = Math.min(dy, o.y - V_GAP - bb.maxY);
    }
    shift(w, out, ids, dx, dy);
  }
  return out;
}

/** Forget dropped positions of a bubble and everything under it (back to auto layout). */
export function clearPositions(map: MapDoc, id: string) {
  const stack = [id];
  while (stack.length) {
    const n = map.nodes[stack.pop()!];
    delete n.x;
    delete n.y;
    stack.push(...n.children);
  }
}

/** Shift the saved positions of every descendant of `id` that has one. */
export function shiftDescendants(map: MapDoc, id: string, dx: number, dy: number) {
  const stack = [...map.nodes[id].children];
  while (stack.length) {
    const n = map.nodes[stack.pop()!];
    if (n.x != null && n.y != null) {
      n.x += dx;
      n.y += dy;
    }
    stack.push(...n.children);
  }
}

