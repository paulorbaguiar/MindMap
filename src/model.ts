// Data model and pure tree operations for a mind map.

export type MNode = {
  id: string;
  text: string;
  parentId: string | null;
  children: string[];
  collapsed?: boolean;
  done?: boolean;
};

export type MapDoc = {
  version: 1;
  id: string;
  rootId: string;
  nodes: Record<string, MNode>;
  updatedAt?: string;
};

export const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

export function newMap(title = "New map"): MapDoc {
  const rootId = uid();
  return {
    version: 1,
    id: uid(),
    rootId,
    nodes: { [rootId]: { id: rootId, text: title, parentId: null, children: [] } },
  };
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
  doc.nodes[id] = { id, text, parentId, children: [] };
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
