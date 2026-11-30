// Data model and pure tree operations for a mind map.

export type Status = "active" | "paused" | "dropped";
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

export type MNode = {
  id: string;
  text: string;
  parentId: string | null;
  children: string[];
  collapsed?: boolean;
  /** show a checkbox on this bubble (off by default) */
  checkbox?: boolean;
  done?: boolean;
  color?: string; // key of COLORS
  shape?: Shape;
  status?: Status;
  notes?: string;
  /** ISO time this bubble was last created/edited/moved/touched */
  touchedAt?: string;
  kind?: "inbox";
  /** where the user dropped this bubble (map coordinates); unset = automatic layout */
  x?: number;
  y?: number;
};

/** A free link between two bubbles, independent of the hierarchy. */
export type Link = { id: string; a: string; b: string };

export type MapDoc = {
  version: 3;
  id: string;
  rootId: string;
  nodes: Record<string, MNode>;
  links: Link[];
  inboxId?: string;
  updatedAt?: string;
};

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
export const STATUSES: Status[] = ["active", "paused", "dropped"];

export const nowIso = () => new Date().toISOString();
export const touch = (doc: MapDoc, id: string) => {
  if (doc.nodes[id]) doc.nodes[id].touchedAt = nowIso();
};

/** Bring a map saved by an older version up to the current format. */
export function migrate(raw: any): MapDoc {
  const doc = raw as MapDoc;
  if ((raw.version ?? 1) < 2) {
    const when = raw.updatedAt || nowIso();
    for (const n of Object.values(doc.nodes)) {
      // v1 showed a checkbox on every bubble; keep it only where it was used
      if (n.done) n.checkbox = true;
      n.touchedAt ??= when;
    }
    (doc as any).version = 2;
  }
  // v3 only adds optional fields (x, y, more shapes): nothing to convert
  (doc as any).version = 3;
  doc.links ??= [];
  doc.links = doc.links.filter((l) => doc.nodes[l.a] && doc.nodes[l.b]);
  ensureInbox(doc);
  return doc;
}

export function ensureInbox(doc: MapDoc): string {
  if (doc.inboxId && doc.nodes[doc.inboxId]) return doc.inboxId;
  const id = uid();
  doc.nodes[id] = {
    id,
    text: "Inbox",
    parentId: doc.rootId,
    children: [],
    kind: "inbox",
    touchedAt: nowIso(),
  };
  doc.nodes[doc.rootId].children.unshift(id);
  doc.inboxId = id;
  return id;
}

export function toggleLink(doc: MapDoc, a: string, b: string) {
  if (a === b) return;
  const i = doc.links.findIndex((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  if (i >= 0) doc.links.splice(i, 1);
  else doc.links.push({ id: uid(), a, b });
  touch(doc, a);
  touch(doc, b);
}

/** Remove `#tag` from every bubble's text. */
export function dropTag(doc: MapDoc, tag: string) {
  const re = new RegExp(`\\s*#${tag}(?![\\p{L}\\p{N}_-])`, "giu");
  for (const n of Object.values(doc.nodes)) {
    const t = n.text.replace(re, "").trim();
    if (t !== n.text) n.text = t;
  }
}

export const stripTags = (text: string) => text.replace(TAG_RE, "").replace(/\s{2,}/g, " ").trim();

/** Most recent touch anywhere in the subtree (a topic is alive if any part of it is). */
export function lastActivity(doc: MapDoc, id: string, memo = new Map<string, number>()): number {
  const hit = memo.get(id);
  if (hit !== undefined) return hit;
  const n = doc.nodes[id];
  let t = n.touchedAt ? Date.parse(n.touchedAt) : 0;
  for (const c of n.children) t = Math.max(t, lastActivity(doc, c, memo));
  memo.set(id, t);
  return t;
}

/**
 * Bubbles nobody has touched for `days` (counting their whole subtree),
 * skipping dropped/done ones. Only the highest forgotten bubble of a branch is listed.
 */
export function forgotten(doc: MapDoc, days: number): { id: string; last: number }[] {
  const cutoff = Date.now() - days * 86400000;
  const memo = new Map<string, number>();
  const out: { id: string; last: number }[] = [];
  const walk = (id: string) => {
    for (const c of doc.nodes[id].children) {
      const n = doc.nodes[c];
      if (n.status === "dropped" || n.done) continue;
      const last = lastActivity(doc, c, memo);
      if (last < cutoff && n.kind !== "inbox") out.push({ id: c, last });
      else walk(c);
    }
  };
  walk(doc.rootId);
  return out.sort((x, y) => x.last - y.last);
}

export const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

export function newMap(title = "New map"): MapDoc {
  const rootId = uid();
  const doc = {
    version: 3,
    id: uid(),
    rootId,
    nodes: { [rootId]: { id: rootId, text: title, parentId: null, children: [], touchedAt: nowIso() } },
    links: [],
  } as MapDoc;
  ensureInbox(doc);
  return doc;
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

export const clone = (doc: MapDoc): MapDoc => structuredClone(doc);

export function addChild(doc: MapDoc, parentId: string, text = "", index?: number): string {
  const id = uid();
  const parent = doc.nodes[parentId];
  doc.nodes[id] = { id, text, parentId, children: [], touchedAt: nowIso() };
  touch(doc, parentId);
  if (index === undefined) parent.children.push(id);
  else parent.children.splice(index, 0, id);
  parent.collapsed = false;
  return id;
}

export function addSibling(doc: MapDoc, id: string, text = ""): string {
  const n = doc.nodes[id];
  if (!n.parentId) return addChild(doc, id, text);
  const parent = doc.nodes[n.parentId];
  return addChild(doc, parent.id, text, parent.children.indexOf(id) + 1);
}

export function remove(doc: MapDoc, id: string) {
  const n = doc.nodes[id];
  if (!n || !n.parentId) return;
  const parent = doc.nodes[n.parentId];
  parent.children = parent.children.filter((c) => c !== id);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    stack.push(...doc.nodes[cur].children);
    delete doc.nodes[cur];
  }
  doc.links = doc.links.filter((l) => doc.nodes[l.a] && doc.nodes[l.b]);
}

/** True if `id` is `ancestorId` or lies somewhere below it. */
export function isWithin(doc: MapDoc, id: string, ancestorId: string): boolean {
  let cur: string | null = id;
  while (cur) {
    if (cur === ancestorId) return true;
    cur = doc.nodes[cur]?.parentId ?? null;
  }
  return false;
}

export function move(doc: MapDoc, id: string, newParentId: string, index?: number): boolean {
  const n = doc.nodes[id];
  if (!n.parentId || isWithin(doc, newParentId, id)) return false;
  const oldParent = doc.nodes[n.parentId];
  oldParent.children = oldParent.children.filter((c) => c !== id);
  const np = doc.nodes[newParentId];
  if (index === undefined) np.children.push(id);
  else np.children.splice(index, 0, id);
  np.collapsed = false;
  n.parentId = newParentId;
  clearPositions(doc, id); // let it settle next to its new parent
  touch(doc, id);
  return true;
}

export function reorder(doc: MapDoc, id: string, delta: number) {
  const n = doc.nodes[id];
  if (!n.parentId) return;
  const sibs = doc.nodes[n.parentId].children;
  const i = sibs.indexOf(id);
  const j = Math.max(0, Math.min(sibs.length - 1, i + delta));
  if (i === j) return;
  sibs.splice(i, 1);
  sibs.splice(j, 0, id);
}

export function countDescendants(doc: MapDoc, id: string): number {
  let c = 0;
  for (const k of doc.nodes[id].children) c += 1 + countDescendants(doc, k);
  return c;
}

/**
 * Parse an indented brain-dump into nested children of `parentId`.
 * Each non-empty line becomes a node; indentation (tab or 2+ spaces) nests it
 * under the line above. Leading bullets ("-", "*", "•", "1.") are stripped.
 */
export function brainDump(doc: MapDoc, parentId: string, raw: string): number {
  const stack: { indent: number; id: string }[] = [{ indent: -1, id: parentId }];
  let count = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const indent = line.replace(/\t/g, "  ").match(/^ */)![0].length;
    const text = line.trim().replace(/^([-*•]|\d+[.)])\s+/, "");
    if (!text) continue;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const id = addChild(doc, stack[stack.length - 1].id, text);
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
  doc: MapDoc,
  rootId: string,
  visible: (id: string) => boolean,
): Map<string, { x: number; y: number; depth: number }> {
  const pos = new Map<string, { x: number; y: number; depth: number }>();
  let cursor = 0;
  const place = (id: string, depth: number): number => {
    const n = doc.nodes[id];
    const h = estHeight(n.text);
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
export function clearPositions(doc: MapDoc, id: string) {
  const stack = [id];
  while (stack.length) {
    const n = doc.nodes[stack.pop()!];
    delete n.x;
    delete n.y;
    stack.push(...n.children);
  }
}

/** Shift the saved positions of every descendant of `id` that has one. */
export function shiftDescendants(doc: MapDoc, id: string, dx: number, dy: number) {
  const stack = [...doc.nodes[id].children];
  while (stack.length) {
    const n = doc.nodes[stack.pop()!];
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
  doc: MapDoc,
  rootId: string,
  visible: (id: string) => boolean,
): Map<string, { x: number; y: number; depth: number }> {
  const tidy = layout(doc, rootId, visible);
  const out = new Map<string, { x: number; y: number; depth: number }>();
  const walk = (id: string, pf?: { x: number; y: number }, pt?: { x: number; y: number }) => {
    const t = tidy.get(id);
    if (!t) return;
    const n = doc.nodes[id];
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
