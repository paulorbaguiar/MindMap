// Tiny local server: stores the shared library of things plus one JSON file per
// map (where each thing sits on that map), and serves the built app.
// Listens on 127.0.0.1 only, so nothing is reachable from other machines.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MINDMAP_DATA || path.join(ROOT, "data");
const MAPS = path.join(DATA_DIR, "maps");
const TRASH = path.join(DATA_DIR, "trash");
const BACKUPS = path.join(DATA_DIR, "backups");
const LIBRARY = path.join(DATA_DIR, "library.json");
const IMAGES = path.join(DATA_DIR, "images");
const DIST = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT || 5180);

await fs.mkdir(MAPS, { recursive: true });
await fs.mkdir(TRASH, { recursive: true });
await fs.mkdir(IMAGES, { recursive: true });

/**
 * Write a file so that a crash never leaves half of it behind. Writes to the
 * same file run one after another, each through its own temp file: two saves
 * arriving together used to share one temp name, so the second rename found
 * nothing and the save failed with a 500.
 */
const writing = new Map(); // file → promise of its last queued write
let tmpSeq = 0;
function writeAtomic(file, data) {
  const run = async () => {
    const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`;
    try {
      await fs.writeFile(tmp, data);
      await fs.rename(tmp, file);
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
  };
  const next = (writing.get(file) ?? Promise.resolve()).catch(() => {}).then(run);
  writing.set(file, next);
  next.finally(() => writing.get(file) === next && writing.delete(file)).catch(() => {});
  return next;
}

const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

async function readLibrary() {
  try {
    const lib = JSON.parse(await fs.readFile(LIBRARY, "utf8"));
    lib.things ??= {};
    lib.links ??= [];
    return lib;
  } catch (e) {
    if (e.code === "ENOENT") return { version: 2, things: {}, links: [], templates: seedTemplates() };
    throw e; // a library we can't read must never be overwritten with an empty one
  }
}

/**
 * One-time upgrade of maps saved before v4: each bubble becomes a thing in the
 * shared library plus a placement on its map. The old file is copied to
 * backups/ first, and the library is written before any map that needs it.
 */
async function migrateOldMaps() {
  const files = (await fs.readdir(MAPS)).filter((f) => f.endsWith(".json"));
  const pending = [];
  for (const f of files) {
    try {
      const doc = JSON.parse(await fs.readFile(path.join(MAPS, f), "utf8"));
      if ((doc.version ?? 1) < 4 && doc.nodes && doc.rootId) pending.push({ f, doc });
    } catch {
      /* unreadable file: leave it alone */
    }
  }
  if (!pending.length) return;
  const lib = await readLibrary();
  lib.version = 1; // things below are written in the old format; migrateLibrary() upgrades them next
  const converted = [];
  for (const { f, doc } of pending) {
    const version = doc.version ?? 1;
    const when = doc.updatedAt || new Date().toISOString();
    const thingOf = {};
    const nodes = {};
    for (const n of Object.values(doc.nodes)) {
      let tid = n.id;
      while (lib.things[tid]) tid = uid();
      thingOf[n.id] = tid;
      const t = { id: tid, text: n.text ?? "" };
      if (n.notes) t.notes = n.notes;
      if (n.color) t.color = n.color;
      if (n.shape && n.shape !== "rounded") t.shape = n.shape;
      // v1 showed a checkbox on every bubble; keep it only where it was used
      if (n.checkbox || (version < 2 && n.done)) t.checkbox = true;
      if (n.done) t.done = true;
      if (n.status === "paused") t.lifecycle = "paused";
      if (n.status === "dropped") t.lifecycle = "archived";
      t.touchedAt = n.touchedAt || when;
      if (n.id === doc.rootId) t.kind = "map";
      else if (n.kind === "inbox") t.kind = "inbox";
      lib.things[tid] = t;
      const p = { id: n.id, thingId: tid, parentId: n.parentId ?? null, children: n.children ?? [] };
      if (n.collapsed) p.collapsed = true;
      if (n.kind === "inbox") p.kind = "inbox";
      if (n.x != null && n.y != null) {
        p.x = n.x;
        p.y = n.y;
      }
      nodes[n.id] = p;
    }
    for (const l of doc.links ?? []) {
      const a = thingOf[l.a];
      const b = thingOf[l.b];
      if (a && b && !lib.links.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)))
        lib.links.push({ id: l.id || uid(), a, b });
    }
    const map = { version: 4, id: doc.id, rootId: doc.rootId, nodes, updatedAt: doc.updatedAt };
    if (doc.inboxId && nodes[doc.inboxId]) map.inboxId = doc.inboxId;
    converted.push({ f, version, map });
  }
  await fs.mkdir(BACKUPS, { recursive: true });
  for (const { f, version } of converted)
    await fs.copyFile(path.join(MAPS, f), path.join(BACKUPS, `${path.basename(f, ".json")}-v${version}-${Date.now()}.json`));
  await writeAtomic(LIBRARY, JSON.stringify(lib, null, 2));
  for (const { f, map } of converted) await writeAtomic(path.join(MAPS, f), JSON.stringify(map, null, 2));
  console.log(`Upgraded ${converted.length} map(s) to the things library (old copies in ${BACKUPS})`);
}

await migrateOldMaps();

/**
 * v0.5: the per-map Inbox bubbles become one shared Unsorted list. Inbox items
 * without children move to Unsorted; items with children stay on their map,
 * moved up next to the Inbox. Then the empty Inbox bubble is removed.
 * Old map files are copied to backups/ first; the library is written first.
 */
async function mergeInboxes() {
  const todo = [];
  for (const f of (await fs.readdir(MAPS)).filter((x) => x.endsWith(".json"))) {
    try {
      const doc = JSON.parse(await fs.readFile(path.join(MAPS, f), "utf8"));
      if (doc.version === 4 && Object.values(doc.nodes).some((n) => n.kind === "inbox")) todo.push({ f, doc });
    } catch {}
  }
  if (!todo.length) return;
  const lib = await readLibrary();
  lib.unsorted ??= [];
  await fs.mkdir(BACKUPS, { recursive: true });
  for (const { f, doc } of todo) {
    await fs.copyFile(path.join(MAPS, f), path.join(BACKUPS, `${path.basename(f, ".json")}-inbox-${Date.now()}.json`));
    for (const inbox of Object.values(doc.nodes).filter((n) => n.kind === "inbox")) {
      const parent = doc.nodes[inbox.parentId] ?? doc.nodes[doc.rootId];
      const at = parent.children.indexOf(inbox.id);
      const keep = [];
      for (const cid of inbox.children) {
        const c = doc.nodes[cid];
        if (!c) continue;
        if (c.children.length) {
          c.parentId = parent.id;
          delete c.x;
          delete c.y;
          keep.push(cid);
        } else {
          const t = lib.things[c.thingId];
          if (t) {
            t.lifecycle ??= "unsorted";
            if (!lib.unsorted.includes(t.id)) lib.unsorted.push(t.id);
          }
          delete doc.nodes[cid];
        }
      }
      parent.children.splice(Math.max(0, at), at >= 0 ? 1 : 0, ...keep);
      delete doc.nodes[inbox.id];
      const it = lib.things[inbox.thingId];
      if (it && it.kind === "inbox" && !Object.values(doc.nodes).some((n) => n.thingId === it.id)) delete lib.things[it.id];
    }
    delete doc.inboxId;
  }
  await writeAtomic(LIBRARY, JSON.stringify(lib, null, 2));
  for (const { f, doc } of todo) await writeAtomic(path.join(MAPS, f), JSON.stringify(doc, null, 2));
  console.log(`Moved Inbox items of ${todo.length} map(s) to Unsorted`);
}
await mergeInboxes();

/** The templates a library starts with (they used to be the fixed types). */
function seedTemplates() {
  const m = (kind, extra = {}) => ({ id: uid(), kind, ...extra });
  const leftOff = () => m("note", { title: "Where I left off" });
  return [
    { id: "book", name: "Book", color: "blue", modules: [m("field", { key: "Author" }), m("progress", { title: "Reading", unit: "pages" }), m("status"), leftOff()] },
    { id: "game", name: "Game", color: "purple", modules: [m("field", { key: "Platform" }), m("progress", { title: "Progress", total: 100, unit: "%" }), m("status"), leftOff()] },
    { id: "series", name: "Series", color: "pink", modules: [m("field", { key: "Season" }), m("progress", { title: "Episodes", unit: "episodes" }), m("status"), leftOff()] },
    { id: "idea", name: "Idea", color: "yellow", modules: [m("note", { title: "Notes" })] },
  ];
}

/**
 * v0.6: fixed types become templates and type attributes become modules.
 * Library format 1 → 2. The old library is copied to backups/ first.
 *  - type → templateId (Book/Game/Series/Idea become editable templates)
 *  - type fields → Field modules, or Progress modules when they hold a number
 *  - "Where I left off" → a Note module; notes → a "Notes" Note module
 *  - lifecycle paused / explored → Status module Paused / Done (unsorted and archived stay)
 *  - per-bubble checkbox → a Checklist module; shape → gone (every bubble is a rounded rectangle)
 */
async function migrateLibrary() {
  let raw;
  try {
    raw = await fs.readFile(LIBRARY, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  const lib = JSON.parse(raw);
  if ((lib.version ?? 1) >= 2) return;
  await fs.mkdir(BACKUPS, { recursive: true });
  await fs.writeFile(path.join(BACKUPS, `library-v1-${Date.now()}.json`), raw);
  lib.templates = seedTemplates();
  const m = (kind, extra = {}) => ({ id: uid(), kind, ...extra });
  const num = (v) => (/^\s*\d+(\.\d+)?\s*$/.test(v ?? "") ? Number(v) : null);
  for (const t of Object.values(lib.things ?? {})) {
    const mods = [];
    const f = t.fields ?? {};
    const used = new Set();
    const field = (k, label) => {
      if (f[k] && String(f[k]).trim()) mods.push(m("field", { key: label, value: String(f[k]) }));
      used.add(k);
    };
    const progress = (k, title, unit, fallbackLabel, total) => {
      used.add(k);
      if (!f[k] || !String(f[k]).trim()) return;
      const pct = String(f[k]).match(/^\s*(\d+(\.\d+)?)\s*%\s*$/);
      if (num(f[k]) !== null) mods.push(m("progress", { title, unit, current: num(f[k]), ...(total ? { total } : {}) }));
      else if (pct) mods.push(m("progress", { title, unit: "%", current: Number(pct[1]), total: 100 }));
      else mods.push(m("field", { key: fallbackLabel, value: String(f[k]) }));
    };
    if (t.type === "book") {
      field("author", "Author");
      progress("page", "Reading", "pages", "Page or chapter");
    } else if (t.type === "game") {
      field("platform", "Platform");
      progress("progress", "Progress", "%", "Progress", 100);
    } else if (t.type === "series") {
      field("season", "Season");
      progress("episode", "Episodes", "episodes", "Episode");
    }
    for (const [k, v] of Object.entries(f)) if (!used.has(k) && String(v).trim()) mods.push(m("field", { key: k, value: String(v) }));
    if (t.lifecycle === "paused") mods.push(m("status", { status: "paused" }));
    if (t.lifecycle === "explored") mods.push(m("status", { status: "done" }));
    if (t.leftOff && t.leftOff.trim()) mods.push(m("note", { title: "Where I left off", text: t.leftOff }));
    if (t.notes && t.notes.trim() && !t.kind) {
      mods.push(m("note", { title: "Notes", text: t.notes }));
      delete t.notes;
    }
    if (t.checkbox || t.done) mods.push(m("checklist", { items: [{ id: uid(), text: "Done", ...(t.done ? { done: true } : {}) }] }));
    const tpl = lib.templates.find((x) => x.id === t.type);
    if (tpl) {
      // start like a new bubble of that template: add its modules that are still missing
      t.templateId = tpl.id;
      const slot = (x) => x.kind + ":" + (x.kind === "status" ? "" : String(x.title ?? x.key ?? "").toLowerCase());
      const have = new Set(mods.map(slot));
      for (const b of tpl.modules)
        if (!have.has(slot(b))) mods.push({ ...b, id: uid(), ...(["progress", "percent", "counter"].includes(b.kind) ? { current: 0 } : {}) });
    }
    if (t.lifecycle !== "unsorted" && t.lifecycle !== "archived") delete t.lifecycle;
    for (const k of ["type", "fields", "leftOff", "shape", "checkbox", "done"]) delete t[k];
    if (mods.length) t.modules = [...(t.modules ?? []), ...mods];
  }
  lib.version = 2;
  await writeAtomic(LIBRARY, JSON.stringify(lib, null, 2));
  console.log(`Upgraded the library to templates and modules (old copy in ${BACKUPS})`);
}
await migrateLibrary();

const ID_RE = /^[a-z0-9-]{4,64}$/i;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

const IMAGE_TYPES = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/heic": ".heic" };
const IMAGE_RE = /^[a-z0-9]{4,40}\.(png|jpg|gif|webp|heic)$/;
MIME[".jpg"] = "image/jpeg";
MIME[".gif"] = "image/gif";
MIME[".webp"] = "image/webp";
MIME[".heic"] = "image/heic";

const readRaw = (req, limit = 25 * 1024 * 1024) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) reject(new Error("too large"));
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });

/** POST /api/images (raw image bytes) → { file }; GET /api/images/:file. Pictures stay on this Mac. */
async function handleImages(req, res, parts) {
  if (parts.length === 2 && req.method === "POST") {
    const ext = IMAGE_TYPES[(req.headers["content-type"] || "").split(";")[0].trim()];
    if (!ext) return send(res, 400, { error: "not a supported image" });
    const body = await readRaw(req);
    const file = uid() + ext;
    await writeAtomic(path.join(IMAGES, file), body);
    return send(res, 200, { file });
  }
  if (parts.length === 3 && req.method === "GET" && IMAGE_RE.test(parts[2])) {
    try {
      const body = await fs.readFile(path.join(IMAGES, parts[2]));
      res.writeHead(200, { "Content-Type": MIME[path.extname(parts[2])] || "application/octet-stream", "Cache-Control": "max-age=31536000" });
      return res.end(body);
    } catch {
      return send(res, 404, { error: "not found" });
    }
  }
  return send(res, 400, { error: "bad request" });
}

const send = (res, status, body, type = "application/json") => {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 20 * 1024 * 1024) reject(new Error("too large"));
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

async function readMaps() {
  const files = (await fs.readdir(MAPS)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      out.push(JSON.parse(await fs.readFile(path.join(MAPS, f), "utf8")));
    } catch {
      /* skip unreadable files */
    }
  }
  return out;
}

async function listMaps() {
  const lib = await readLibrary();
  return (await readMaps())
    .map((doc) => ({
      id: doc.id,
      title: lib.things[doc.nodes?.[doc.rootId]?.thingId]?.text || "Untitled",
      updatedAt: doc.updatedAt || null,
    }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/** Which maps each thing appears on: { thingId: [mapId, …] }. */
async function places() {
  const out = {};
  for (const doc of await readMaps())
    for (const n of Object.values(doc.nodes ?? {})) (out[n.thingId] ??= []).includes(doc.id) || out[n.thingId].push(doc.id);
  return out;
}

async function handleLibrary(req, res) {
  if (req.method === "GET") return send(res, 200, await readLibrary());
  if (req.method === "PUT") {
    const lib = JSON.parse(await readBody(req));
    if (!lib || lib.version !== 2 || typeof lib.things !== "object" || !Array.isArray(lib.links))
      return send(res, 400, { error: "invalid library" });
    await writeAtomic(LIBRARY, JSON.stringify(lib, null, 2));
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: "method not allowed" });
}

async function handleApi(req, res, parts) {
  // /api/maps or /api/maps/:id
  if (parts.length === 2 && req.method === "GET") return send(res, 200, await listMaps());
  const id = parts[2];
  if (!id || !ID_RE.test(id)) return send(res, 400, { error: "bad id" });
  const file = path.join(MAPS, `${id}.json`);

  // POST /api/maps/:id/place {thingId}: also show an existing thing on this map
  if (parts[3] === "place" && req.method === "POST") {
    const { thingId } = JSON.parse(await readBody(req));
    const lib = await readLibrary();
    if (!lib.things[thingId]) return send(res, 400, { error: "unknown thing" });
    let doc;
    try {
      doc = JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      return send(res, 404, { error: "not found" });
    }
    if (Object.values(doc.nodes).some((n) => n.thingId === thingId)) return send(res, 200, { ok: true, already: true });
    const nid = uid();
    doc.nodes[nid] = { id: nid, thingId, parentId: doc.rootId, children: [] };
    doc.nodes[doc.rootId].children.push(nid);
    doc.updatedAt = new Date().toISOString();
    await writeAtomic(file, JSON.stringify(doc, null, 2));
    return send(res, 200, { ok: true });
  }

  if (req.method === "GET") {
    try {
      return send(res, 200, JSON.parse(await fs.readFile(file, "utf8")));
    } catch {
      return send(res, 404, { error: "not found" });
    }
  }
  if (req.method === "PUT") {
    const doc = JSON.parse(await readBody(req));
    if (doc.id !== id || doc.version !== 4 || !doc.rootId || !doc.nodes?.[doc.rootId])
      return send(res, 400, { error: "invalid map" });
    doc.updatedAt = new Date().toISOString();
    await writeAtomic(file, JSON.stringify(doc, null, 2));
    return send(res, 200, { ok: true, updatedAt: doc.updatedAt });
  }
  if (req.method === "DELETE") {
    // Deleted maps go to data/trash rather than being destroyed.
    try {
      await fs.rename(file, path.join(TRASH, `${id}-${Date.now()}.json`));
    } catch {}
    return send(res, 200, { ok: true });
  }
  return send(res, 405, { error: "method not allowed" });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/") rel = "/index.html";
  let file = path.join(DIST, path.normalize(rel));
  if (!file.startsWith(DIST)) return send(res, 403, "forbidden", "text/plain");
  try {
    if (!(await fs.stat(file)).isFile()) throw 0;
  } catch {
    file = path.join(DIST, "index.html");
  }
  try {
    const body = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    send(res, 500, "App not built. Run: npm run build", "text/plain");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, "http://localhost");
    const parts = pathname.split("/").filter(Boolean);
    if (parts[0] === "api" && parts[1] === "maps") return await handleApi(req, res, parts);
    if (parts[0] === "api" && parts[1] === "library" && parts.length === 2) return await handleLibrary(req, res);
    if (parts[0] === "api" && parts[1] === "images") return await handleImages(req, res, parts);
    if (parts[0] === "api" && parts[1] === "places" && req.method === "GET") return send(res, 200, await places());
    return await serveStatic(req, res, pathname);
  } catch (e) {
    send(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MindMap running at http://localhost:${PORT}`);
  console.log(`Maps are saved in ${MAPS}`);
});
