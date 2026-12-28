import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "night-"));
fs.writeFileSync(path.join(process.env.DATA_DIR, "tonight.jsonl"), '{"type":"out","shop":"Red Brick Pub"}\n{"type":"do');
const { handle } = await import("../server/server.mjs");

async function call(method, url, body, headers) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url, headers: { "content-type": "application/json", ...headers }, socket: {} });
  const res = { writeHead(code) { this.code = code; }, end(b) { this.body = b.toString(); } };
  await handle(req, res);
  return res;
}

test("a line cut short by a crash is dropped and the rest is kept", async () => {
  assert.deepEqual(JSON.parse((await call("GET", "/api/events")).body), [{ type: "out", shop: "Red Brick Pub" }]);
});
test("the same key is stored once", async () => {
  await call("POST", "/api/events", { type: "done", key: "a" });
  assert.match((await call("POST", "/api/events", { type: "done", key: "a" })).body, /repeated/);
  assert.equal(JSON.parse((await call("GET", "/api/events")).body).length, 2);
});
test("bad events and private files are refused", async () => {
  assert.equal((await call("POST", "/api/events", { type: "nonsense" })).code, 400);
  assert.equal((await call("GET", "/server/server.mjs")).code, 404);
  assert.equal((await call("GET", "/web/../server/server.mjs")).code, 404);
  assert.equal((await call("GET", "/")).code, 200);
});
test("another website cannot write", async () => {
  assert.equal((await call("POST", "/api/reset", {}, { host: "localhost:8790", origin: "https://example.com" })).code, 403);
  assert.equal((await call("POST", "/api/reset", {}, { "content-type": "text/plain" })).code, 403);
});
test("without a model the page is told so", async () => {
  assert.equal((await call("POST", "/api/chat/completions", {})).code, 503);
});
