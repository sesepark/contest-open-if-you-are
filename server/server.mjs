// Serves the page, keeps the night's events in a file, and passes chat calls to a model so its key stays here.
//   GET  /api/health              { ok, model }
//   GET  /api/events              tonight's events
//   POST /api/events              add one event
//   POST /api/reset               start a new night, the old file is kept
//   POST /api/chat/completions    passed on to MODEL_URL
// No dependencies, Node 20 or later.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const PORT = +(process.env.PORT || 8790);
const DATA = process.env.DATA_DIR || path.join(import.meta.dirname, "data");
const WEB = path.resolve(import.meta.dirname, "..");
const PUBLIC = ["index.html", "web", "agent", "eval", "recordings"];
const MODEL = { url: process.env.MODEL_URL || "", name: process.env.MODEL_NAME || "", key: process.env.MODEL_KEY || "", extra: JSON.parse(process.env.MODEL_EXTRA || "{}") };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".md": "text/plain; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".otf": "font/otf" };
const TYPES = ["promise", "out", "asked", "answered", "done", "log"];

fs.mkdirSync(DATA, { recursive: true });
const file = path.join(DATA, "tonight.jsonl");
// A crash can cut the last line short, so a line that does not parse is left out.
const readEvents = () => !fs.existsSync(file) ? [] : fs.readFileSync(file, "utf8").split("\n").flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } });
let events = readEvents();
if (events.length) fs.writeFileSync(file, events.map((e) => JSON.stringify(e) + "\n").join(""));

const hits = new Map(); // ip -> [timestamps]
function allowed(ip, max, perMs) {
  const now = Date.now(), a = (hits.get(ip) || []).filter((t) => now - t < perMs);
  const ok = a.length < max;
  if (ok) a.push(now);
  hits.set(ip, a);
  return ok;
}
setInterval(() => { for (const [k, v] of hits) if (!v.some((t) => Date.now() - t < 60000)) hits.delete(k); }, 60000).unref();

function send(res, code, body) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
function body(req, limit = 60000) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > limit) reject(new Error("too large")); else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
const files = new Map(); // path -> { mtime, raw, gz }
function fileEntry(f) {
  const { mtimeMs } = fs.statSync(f), c = files.get(f);
  if (c && c.mtime === mtimeMs) return c;
  const raw = fs.readFileSync(f), e = { mtime: mtimeMs, raw, gz: /\.(html|js|css|json|md)$/.test(f) ? zlib.gzipSync(raw) : null };
  files.set(f, e);
  return e;
}

export async function handle(req, res) {
  const p = new URL(req.url, "http://x").pathname, ip = req.socket?.remoteAddress || "";
  try {
    if (p === "/api/health") return send(res, 200, { ok: true, model: MODEL.url && MODEL.name });
    if (p === "/api/events" && req.method === "GET") return send(res, 200, events);
    if (req.method === "POST") {
      // Other websites open in the same browser may not write here.
      const from = req.headers.origin;
      if (!/^application\/json/.test(req.headers["content-type"] || "") || (from && new URL(from).host !== req.headers.host)) return send(res, 403, { error: "only this page may write" });
      if (!allowed(ip, 600, 60000)) return send(res, 429, { error: "too many requests, try again in a minute" });
      if (p === "/api/events") {
        const e = await body(req);
        if (!TYPES.includes(e.type) || events.length > 5000) return send(res, 400, { error: "event not accepted" });
        if (e.type === "done" && events.some((x) => x.type === "done" && x.key === e.key)) return send(res, 200, { repeated: true });
        fs.appendFileSync(file, JSON.stringify(e) + "\n");
        events.push(e);
        return send(res, 200, { ok: true });
      }
      if (p === "/api/reset") {
        if (fs.existsSync(file)) fs.renameSync(file, path.join(DATA, `night-${Date.now()}.jsonl`));
        events = [];
        return send(res, 200, { ok: true });
      }
      if (p === "/api/chat/completions") {
        if (!MODEL.url) return send(res, 503, { error: "no model is connected" });
        const { messages, tools, tool_choice } = await body(req);
        const r = await fetch(MODEL.url.replace(/\/$/, "") + "/chat/completions", {
          method: "POST", headers: { "content-type": "application/json", ...(MODEL.key ? { authorization: `Bearer ${MODEL.key}` } : {}) },
          body: JSON.stringify({ messages, tools, tool_choice, temperature: 0, model: MODEL.name, ...MODEL.extra }), signal: AbortSignal.timeout(60000),
        });
        return send(res, r.status, await r.json());
      }
    }
    if (req.method === "GET") {
      const f = path.resolve(WEB, "." + path.posix.normalize(decodeURIComponent(p === "/" ? "/index.html" : p)));
      if (PUBLIC.includes(path.relative(WEB, f).split(path.sep)[0]) && fs.existsSync(f) && fs.statSync(f).isFile()) {
        const e = fileEntry(f), zip = e.gz && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
        res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream", "cache-control": "no-cache", ...(zip ? { "content-encoding": "gzip" } : {}) });
        return res.end(zip ? e.gz : e.raw);
      }
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 400, { error: String(e.message || e).slice(0, 120) });
  }
}

if (process.argv[1] === import.meta.filename) http.createServer(handle).listen(PORT, "127.0.0.1", () => console.log(`Open If You Are: http://localhost:${PORT}`));
