import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { clear, possibleAsks } from "../agent/clear.js";
import { checkPromise, checkText, numbersIn, timesIn } from "../agent/check.js";
import { readByRules } from "../agent/rules.js";
import { readOwner } from "../agent/shop.js";
import { chooseQuestion } from "../agent/street.js";
import { noModel } from "../agent/model.js";
import { replay, runJobs } from "../agent/night.js";
import { extraHour } from "../agent/ledger.js";

const { shops } = JSON.parse(fs.readFileSync(new URL("../web/public/data/street.json", import.meta.url)));
const names = shops.map((s) => s.name);
const books = { closes: "22:00", nightHour: 34395, bookings: 0, ticket: 62976 };

async function evening() {
  const events = [];
  for (const s of shops) {
    const r = await readOwner({ shop: s.name, message: s.says, others: names.filter((n) => n !== s.name), books, model: noModel, prompt: "" });
    events.push({ type: "promise", promise: r.promise });
  }
  return events;
}

test("clear() finds the largest street on 5,000 random streets", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t < 5000; t++) {
    const n = 5 + Math.floor(rnd() * 8);
    const list = Array.from({ length: n }, (_, i) => ({
      shop: i, stay: rnd() > 0.3 ? "if" : "no", needs: Math.floor(rnd() * n * 0.8),
      with: rnd() < 0.25 ? [Math.floor(rnd() * n)].filter((j) => j !== i) : [],
    }));
    let best = 0, bestSet = 0;
    for (let m = 0; m < 1 << n; m++) {
      const inside = list.filter((p) => (m >> p.shop) & 1);
      if (inside.length <= best) continue;
      if (inside.every((p) => p.stay !== "no" && inside.length - 1 >= p.needs && p.with.every((j) => (m >> j) & 1))) { best = inside.length; bestSet = m; }
    }
    assert.equal(clear(list).open.reduce((m, i) => m | (1 << i), 0), bestSet);
  }
});

test("the evening goes six, one, five, and four when the wine bar refuses", async () => {
  const events = await evening();
  assert.equal(replay(events).open.length, 6);
  events.push({ type: "out", shop: "Izakaya Seongsu" });
  assert.deepEqual(replay(events).open, ["Red Brick Pub"]);
  assert.deepEqual(replay(events).rounds, [["Little Wine Bar"], ["Gukbap House"], ["Ttukseom Kitchen"], ["Forest Café"]]);

  const asks = possibleAsks(replay(events).promises);
  assert.deepEqual(asks.map((a) => [a.shop, a.to, a.open]), [["Little Wine Bar", 4, 5], ["Gukbap House", 3, 4], ["Forest Café", 1, 2]]);
  events.push({ type: "asked", ...asks[0] });
  assert.equal(replay([...events, { type: "answered", yes: true }]).open.length, 5);

  events.push({ type: "answered", yes: false });
  const q = await chooseQuestion({ promises: replay(events).promises, out: "Izakaya Seongsu", refused: replay(events).refused, asked: 1, model: noModel, prompt: "" });
  assert.equal(q.ask.shop, "Gukbap House");
  events.push({ type: "asked", ...q.ask }, { type: "answered", yes: true });
  assert.equal(replay(events).open.length, 4);
  const last = await chooseQuestion({ promises: replay(events).promises, out: "Izakaya Seongsu", refused: [], asked: 2, model: noModel, prompt: "" });
  assert.equal(last.ask, null);
});

test("a question that gets the facts wrong is replaced", async () => {
  const promises = replay([...(await evening()), { type: "out", shop: "Forest Café" }]).promises;
  const ask = async (text) => {
    const replies = [{ tool: "send_question", args: { shop: "Little Wine Bar", text } }];
    const model = async () => { if (!replies.length) throw new Error("no reply"); return replies.shift(); };
    return chooseQuestion({ promises, out: "Forest Café", refused: [], asked: 0, model, prompt: "" });
  };
  assert.equal((await ask("Forest Café is out tonight. Is four enough?")).by, "model");
  assert.equal((await ask("Little Wine Bar has dropped out tonight. Is four enough?")).by, "rules");
  assert.equal((await ask("Forest Café is out tonight. 5 others can still stay. Is 4 enough?")).by, "rules");
});

test("a crash at any step never tells a guest twice", async () => {
  const story = await evening();
  story.push({ type: "out", shop: "Izakaya Seongsu" }, { type: "asked", shop: "Little Wine Bar", from: 5, to: 4 }, { type: "answered", yes: true });
  const play = (crashAt) => {
    const disk = [], outbox = new Map();
    let steps = 0, repeats = 0;
    const tick = () => { if (++steps === crashAt) throw new Error("crash"); };
    const send = (key, job) => { tick(); if (outbox.has(key)) repeats++; else outbox.set(key, `${job.shop}: ${job.value}`); tick(); };
    const append = (e) => { disk.push(e); tick(); };
    const run = () => {
      runJobs(disk, shops, send, append);
      for (const e of story.filter((x) => !disk.includes(x))) { append(e); runJobs(disk, shops, send, append); }
    };
    try { run(); } catch { run(); }
    return { steps, repeats, sent: [...outbox.values()] };
  };
  const clean = play(-1);
  let repeats = 0;
  for (let at = 1; at <= clean.steps; at++) {
    const crashed = play(at);
    assert.deepEqual(crashed.sent, clean.sent);
    repeats += crashed.repeats;
  }
  console.log(`crash test: ${clean.steps} stopping points, ${clean.sent.length} messages each time, ${repeats} repeats dropped by the outbox`);
  assert.ok(repeats > 0);
});

test("a change made right after a crash still reaches the guest", async () => {
  const events = await evening(), box = new Map(), shop = "Little Wine Bar";
  const send = (key, job) => { if (!box.has(key)) box.set(key, job.value); };
  runJobs(events, shops, send, (e) => events.push(e));
  events.push({ type: "out", shop: "Izakaya Seongsu" });
  runJobs(events, shops, send, () => {}); // sent, but the app stopped before saving
  events.push({ type: "promise", promise: { shop, stay: "yes", until: "22:30", needs: 0, with: [] } });
  runJobs(events, shops, send, (e) => events.push(e));
  assert.ok([...box.values()].includes("kept until 22:30"));
});

test("the checker stops promises the owner never made", () => {
  const ctx = { message: "I'll stay till eleven if four others stay.", others: names };
  const good = { stay: "if", until: "23:00", needs: 4, with: [], quote: "if four others stay" };
  assert.equal(checkPromise(good, ctx), "");
  assert.match(checkPromise({ ...good, needs: 2 }, ctx), /never said/);
  assert.match(checkPromise({ ...good, quote: "if three others stay" }, ctx), /quote/);
  assert.match(checkPromise({ ...good, with: ["Red Brick Pub"] }, ctx), /named/);
  assert.match(checkPromise({ ...good, stay: "yes" }, ctx), /condition/);
  assert.match(checkPromise({ stay: "yes", needs: 0, quote: "I open if the pub closes" }, { message: "I open if the pub closes", others: names }), /neighbour to close/);
});

test("money never leaves a shop", () => {
  assert.equal(checkText("Open until 23:00 if 4 other shops are open."), "");
  assert.match(checkText("We made 34,395 last night."), /34395/);
  assert.match(checkText("Our profit is small."), /money/);
});

test("rules ask instead of guessing", () => {
  assert.equal(readByRules("Maybe, let me see how it goes.", names), null);
  assert.equal(readByRules("I'll open if the pub closes.", names), null);
  assert.equal(readByRules("I'll stay if Red Brick Pub doesn't open.", names), null);
  assert.equal(readByRules("Not tonight, even if Red Brick Pub stays.", names).stay, "no");
});

test("one more hour matches the figures on the site", () => {
  assert.equal(extraHour(books).left, 5317);
  assert.equal(extraHour(books, true).left, -1493);
});

test("closing times are read from the owner's words, counts are not", () => {
  const cases = { "till half past ten": ["22:30"], "ten thirty is fine": ["22:30"], "eleven others": [], "until midnight": ["24:00"], "open until 1": ["01:00"], "till 23:00": ["23:00"], "beans arrive at six": [], "ten tables booked": [] };
  for (const [text, want] of Object.entries(cases)) assert.deepEqual(timesIn(text), want, text);
  assert.deepEqual(numbersIn("two others, until 23:00"), [2]);
});
test("a closing time nobody said and a closing time left out are both sent back", () => {
  const p = { stay: "yes", needs: 0, with: [], until: "24:00", quote: "open as usual" };
  assert.match(checkPromise(p, { message: "Open as usual.", others: [] }), /never said 24:00/);
  assert.match(checkPromise({ ...p, until: null, quote: "open till eleven" }, { message: "Open till eleven.", others: [] }), /stated a closing time, 23:00/);
});
