// Tiny local server: stores each map as a JSON file and serves the built app.
// Listens on 127.0.0.1 only, so nothing is reachable from other machines.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.MINDMAP_DATA || path.join(ROOT, "data");
const MAPS = path.join(DATA_DIR, "maps");
const TRASH = path.join(DATA_DIR, "trash");
const DIST = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT || 5180);

await fs.mkdir(MAPS, { recursive: true });
await fs.mkdir(TRASH, { recursive: true });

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

async function listMaps() {
  const files = (await fs.readdir(MAPS)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const doc = JSON.parse(await fs.readFile(path.join(MAPS, f), "utf8"));
      out.push({
        id: doc.id,
        title: doc.nodes?.[doc.rootId]?.text || "Untitled",
        updatedAt: doc.updatedAt || null,
      });
    } catch {
      /* skip unreadable files */
    }
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function handleApi(req, res, parts) {
  // /api/maps or /api/maps/:id
  if (parts.length === 2 && req.method === "GET") return send(res, 200, await listMaps());
  const id = parts[2];
  if (!id || !ID_RE.test(id)) return send(res, 400, { error: "bad id" });
  const file = path.join(MAPS, `${id}.json`);

  if (req.method === "GET") {
    try {
      return send(res, 200, JSON.parse(await fs.readFile(file, "utf8")));
    } catch {
      return send(res, 404, { error: "not found" });
    }
  }
  if (req.method === "PUT") {
    const doc = JSON.parse(await readBody(req));
    if (doc.id !== id || !doc.rootId || !doc.nodes?.[doc.rootId])
      return send(res, 400, { error: "invalid map" });
    // First save in a newer format: keep a copy of the old file in data/backups.
    try {
      const old = JSON.parse(await fs.readFile(file, "utf8"));
      if ((old.version ?? 1) < (doc.version ?? 1)) {
        const dir = path.join(DATA_DIR, "backups");
        await fs.mkdir(dir, { recursive: true });
        await fs.copyFile(file, path.join(dir, `${id}-v${old.version ?? 1}-${Date.now()}.json`));
      }
    } catch {}
    doc.updatedAt = new Date().toISOString();
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(doc, null, 2));
    await fs.rename(tmp, file); // atomic replace, so a crash never leaves half a file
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
    return await serveStatic(req, res, pathname);
  } catch (e) {
    send(res, 500, { error: String(e?.message || e) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`MindMap running at http://localhost:${PORT}`);
  console.log(`Maps are saved in ${MAPS}`);
});
