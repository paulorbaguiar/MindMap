// Data model and pure operations for MindMap.
//
// Since format v4 the information about a bubble lives in a shared library of
// *things* (one per book, game, idea…), and each map only stores *placements*:
// where a thing sits on that map. The same thing can sit on several maps, and
// editing it on one map changes it everywhere.

export type Lifecycle = "unsorted" | "ongoing" | "paused" | "explored" | "archived";
export type ThingType = "generic" | "book" | "game" | "series" | "idea";
export type Shape =
  | "rounded"
  | "pill"
  | "square"
  | "dashed"
  | "dotted"
  | "double"
  | "wavy"
  | "spiky"
  | "cloud";

/** What a thing is: stored once, in the library. */
export type Thing = {
  id: string;
  text: string;
  type?: ThingType; // unset = generic
  /** the "Where I left off" note */
  leftOff?: string;
  /** type-specific fields, e.g. { author: "…", page: "142" } */
  fields?: Record<string, string>;
  lifecycle?: Lifecycle; // unset = ongoing
  notes?: string;
  color?: string; // key of COLORS
  shape?: Shape;
  /** show a checkbox on this bubble (only when "Show actions" is on) */
  checkbox?: boolean;
  done?: boolean;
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
  version: 1;
  things: Record<string, Thing>;
  links: Link[];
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
  /** where the user dropped this bubble (map coordinates); unset = automatic layout */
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

export const COLORS: Record<string, { bg: string; border: string }> = {
  yellow: { bg: "#fff6c9", border: "#e3c84a" },
  green: { bg: "#ddf5df", border: "#6cbf74" },
  blue: { bg: "#dde9ff", border: "#6f95e8" },
  purple: { bg: "#ece0fb", border: "#a07cd8" },
  pink: { bg: "#fde0ec", border: "#e07aa5" },
  orange: { bg: "#ffe5cf", border: "#e89a55" },
  gray: { bg: "#ececec", border: "#a8a8a8" },
};
export const SHAPES: Shape[] = ["rounded", "pill", "square", "dashed", "dotted", "double", "wavy", "spiky", "cloud"];
/** shapes drawn as an SVG outline instead of a CSS border */
export const SVG_SHAPES: Shape[] = ["wavy", "spiky", "cloud"];

export const LIFECYCLES: { key: Lifecycle; label: string; hint: string }[] = [
  { key: "unsorted", label: "Unsorted", hint: "Captured, not sorted yet" },
  { key: "ongoing", label: "Ongoing", hint: "Part of my life right now" },
  { key: "paused", label: "Paused", hint: "Set aside for now" },
  { key: "explored", label: "Explored", hint: "Done with it, worth remembering" },
  { key: "archived", label: "Archived", hint: "Hidden when “Hide archived” is on" },
];

export const TYPES: { key: ThingType; label: string; fields: { key: string; label: string }[] }[] = [
  { key: "generic", label: "Generic", fields: [] },
  {
    key: "book",
    label: "Book",
    fields: [
      { key: "author", label: "Author" },
      { key: "page", label: "Page or chapter" },
    ],
  },
  {
    key: "game",
    label: "Game",
    fields: [
      { key: "platform", label: "Platform" },
      { key: "progress", label: "Progress" },
    ],
  },
  {
    key: "series",
    label: "Series",
    fields: [
      { key: "season", label: "Season" },
      { key: "episode", label: "Episode" },
    ],
  },
  { key: "idea", label: "Idea", fields: [] },
];
export const typeInfo = (t?: ThingType) => TYPES.find((x) => x.key === (t ?? "generic")) ?? TYPES[0];

export const nowIso = () => new Date().toISOString();
export const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

export const emptyLibrary = (): Library => ({ version: 1, things: {}, links: [] });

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

export const lifecycleOf = (t: Thing): Lifecycle => t.lifecycle ?? "ongoing";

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

/** Plain-text search over every real thing: title, Where I left off, notes, type fields. */
export function search(lib: Library, query: string, limit = 40): Thing[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { t: Thing; score: number }[] = [];
  for (const t of Object.values(lib.things)) {
    if (!isReal(t)) continue;
    const title = t.text.toLowerCase();
    const rest = [t.leftOff, t.notes, ...Object.values(t.fields ?? {}), typeInfo(t.type).label]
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
    if (all) scored.push({ t, score: score + (lifecycleOf(t) === "archived" ? -1 : 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score || (b.t.touchedAt ?? "").localeCompare(a.t.touchedAt ?? ""))
    .slice(0, limit)
    .map((x) => x.t);
}

const DAY_MS = 86400000;
/**
 * Rediscover: pick up to `n` things worth returning to. Favors Ongoing and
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
    if (!isReal(t) || exclude.has(t.id) || t.rediscover === "hidden" || t.done || !t.text.trim()) continue;
    const lc = lifecycleOf(t);
    if (lc === "archived") continue;
    const idle = t.touchedAt ? (now - Date.parse(t.touchedAt)) / DAY_MS : 30;
    if (idle < 3) continue; // you just saw it
    let score = Math.min(idle, 120) + 10;
    if (lc === "ongoing" || lc === "paused") score *= 1.5;
    if (lc === "explored") score *= 0.5;
    if (t.leftOff) score *= 1.3; // easy to pick back up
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
export function addChild(w: World, parentId: string, text = "", index?: number, extra: Partial<Thing> = {}): string {
  const thingId = uid();
  w.lib.things[thingId] = { id: thingId, text, touchedAt: nowIso(), createdAt: nowIso(), ...extra };
  return placeThing(w, thingId, parentId, index);
}

/** Put an existing thing on this map under `parentId`. Returns the placement id. */
export function placeThing(w: World, thingId: string, parentId: string, index?: number): string {
  const id = uid();
  const parent = w.map.nodes[parentId];
  w.map.nodes[id] = { id, thingId, parentId, children: [] };
  unUnsort(w.lib, thingId);
  touch(w, parentId);
  if (index === undefined) parent.children.push(id);
  else parent.children.splice(index, 0, id);
  parent.collapsed = false;
  return id;
}

export function addSibling(w: World, id: string, text = ""): string {
  const n = w.map.nodes[id];
  if (!n.parentId) return addChild(w, id, text);
  const parent = w.map.nodes[n.parentId];
  return addChild(w, parent.id, text, parent.children.indexOf(id) + 1);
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

export function move(w: World, id: string, newParentId: string, index?: number): boolean {
  const { map } = w;
  const n = map.nodes[id];
  if (!n.parentId || isWithin(map, newParentId, id)) return false;
  const oldParent = map.nodes[n.parentId];
  oldParent.children = oldParent.children.filter((c) => c !== id);
  const np = map.nodes[newParentId];
  if (index === undefined) np.children.push(id);
  else np.children.splice(index, 0, id);
  np.collapsed = false;
  n.parentId = newParentId;
  clearPositions(map, id); // let it settle next to its new parent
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
export function brainDump(w: World, parentId: string, raw: string): number {
  const stack: { indent: number; id: string }[] = [{ indent: -1, id: parentId }];
  let count = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const indent = line.replace(/\t/g, "  ").match(/^ */)![0].length;
    const text = line.trim().replace(/^([-*•]|\d+[.)])\s+/, "");
    if (!text) continue;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const id = addChild(w, stack[stack.length - 1].id, text);
    stack.push({ indent, id });
    count++;
  }
  return count;
}

// ---- Layout -------------------------------------------------------------

export const NODE_W = 220;
const COL_GAP = 70;
const ROW_GAP = 14;
export const estHeight = (text: string) =>
  38 + (Math.max(1, Math.ceil((text.length || 1) / 26)) - 1) * 19;

/** Left-to-right tidy tree layout of the visible part of the map. */
export function layout(
  w: World,
  rootId: string,
  visible: (id: string) => boolean,
): Map<string, { x: number; y: number; depth: number }> {
  const pos = new Map<string, { x: number; y: number; depth: number }>();
  let cursor = 0;
  const place = (id: string, depth: number): number => {
    const n = w.map.nodes[id];
    const h = estHeight(thing(w, id).text);
    const x = depth * (NODE_W + COL_GAP);
    const kids = n.collapsed ? [] : n.children.filter(visible);
    if (!kids.length) {
      const y = cursor;
      cursor += h + ROW_GAP;
      pos.set(id, { x, y, depth });
      return y + h / 2;
    }
    const centers = kids.map((k) => place(k, depth + 1));
    const c = (centers[0] + centers[centers.length - 1]) / 2;
    pos.set(id, { x, y: c - h / 2, depth });
    return c;
  };
  place(rootId, 0);
  return pos;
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

/**
 * Final positions: a bubble the user dropped somewhere stays there; any other
 * bubble keeps its automatic place relative to its parent, so it follows the
 * parent wherever the parent was moved.
 */
export function place(
  w: World,
  rootId: string,
  visible: (id: string) => boolean,
): Map<string, { x: number; y: number; depth: number }> {
  const tidy = layout(w, rootId, visible);
  const out = new Map<string, { x: number; y: number; depth: number }>();
  const walk = (id: string, pf?: { x: number; y: number }, pt?: { x: number; y: number }) => {
    const t = tidy.get(id);
    if (!t) return;
    const n = w.map.nodes[id];
    const p =
      n.x != null && n.y != null
        ? { x: n.x, y: n.y }
        : pf && pt
          ? { x: pf.x + t.x - pt.x, y: pf.y + t.y - pt.y }
          : { x: t.x, y: t.y };
    out.set(id, { ...p, depth: t.depth });
    for (const c of n.children) walk(c, p, t);
  };
  walk(rootId);
  return out;
}
