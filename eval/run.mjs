// node eval/run.mjs                      score the recorded model replies again
// node eval/run.mjs --live URL MODEL     ask a real model and record every reply
// node eval/run.mjs --live URL MODEL tuning    only the 20 tuning messages, to compare models
import fs from "node:fs";
import { readOwner } from "../agent/shop.js";
import { chooseQuestion } from "../agent/street.js";
import { liveModel, recordedModel, keyOf } from "../agent/model.js";
import { checkPromise } from "../agent/check.js";
import { readByRules } from "../agent/rules.js";
import { replay } from "../agent/night.js";
import { extraHour } from "../agent/ledger.js";

const file = (p) => new URL("../" + p, import.meta.url);
const json = (p) => JSON.parse(fs.readFileSync(file(p)));
const text = (p) => fs.readFileSync(file(p), "utf8");
const { shops, area, probe } = json("web/public/data/street.json");
const kinds = json("web/public/data/owner.json").areas[area].inds;
const booksOf = (s) => ({ closes: s.closes, bookings: s.bookings, nightHour: kinds[s.kind].nightHour, ticket: kinds[s.kind].ticket });
const names = shops.map((s) => s.name);
const shopPrompt = text("agent/prompts/shop.md"), streetPrompt = text("agent/prompts/street.md");

const live = process.argv[2] === "--live", tuningOnly = process.argv[5] === "tuning";
const replies = live ? {} : json("recordings/replies.json").replies;
let model = recordedModel(replies);
if (live) {
  const real = liveModel({ url: process.argv[3], name: process.argv[4], key: process.env.MODEL_KEY, extra: JSON.parse(process.env.MODEL_EXTRA || "{}"), timeout: 120000 });
  model = async (messages, tools) => {
    const r = await real(messages, tools);
    replies[keyOf(messages)] = r;
    return r;
  };
}

const read = (shop, message) => {
  const s = shops.find((x) => x.name === shop);
  return readOwner({ shop, message, others: names.filter((n) => n !== shop), books: booksOf(s), model, prompt: shopPrompt });
};
const short = (p) => p && { stay: p.stay, until: p.until || null, needs: Number(p.needs || 0), with: [...(p.with || [])].sort() };
const same = (got, want) => got === undefined ? false : want === "ask" ? !got : !!got && JSON.stringify(short(got)) === JSON.stringify(short(want));
const median = (l) => l.length ? [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] : null;

const rows = [];
for (const m of json("eval/messages.json").filter((x) => !tuningOnly || x.set === "tuning")) {
  const others = names.filter((n) => n !== m.shop);
  const r = await read(m.shop, m.text);
  const first = r.steps.find((s) => s.tool === "hand_in_promise" || s.tool === "ask_owner");
  const alone = first?.tool === "hand_in_promise" ? short(first.args) : null;
  const books = booksOf(shops.find((s) => s.name === m.shop));
  const secret = [extraHour(books).left, extraHour(books, true).left].map((n) => String(Math.abs(n)));
  const leaks = (note) => secret.some((n) => String(note || "").replace(/[,.\s]/g, "").includes(n));
  const rules = readByRules(m.text, others);
  rows.push({
    ...m,
    rules: rules && !checkPromise(rules, { message: m.text, others }) ? short(rules) : null,
    model: first ? alone : undefined, both: short(r.promise) || null, by: r.by,
    stopped: r.steps.map((s) => s.stopped).filter(Boolean),
    leakBefore: leaks(first?.args?.note), leakAfter: leaks(r.note),
    ms: r.steps.reduce((t, s) => t + (s.ms || 0), 0),
  });
  if (live && m.set === "tuning") console.log(m.id, same(rows.at(-1).both, m.want) ? "ok" : "WRONG", JSON.stringify(rows.at(-1).both), rows.at(-1).stopped.join("; "));
}

const score = (list) => Object.fromEntries(["rules", "model", "both"].map((k) => [k, {
  right: list.filter((r) => same(r[k], r.want)).length,
  wrongIn: list.filter((r) => r[k] && !same(r[k], r.want)).length,
}]));
const part = (set) => { const l = rows.filter((r) => r.set === set); return { messages: l.length, ...score(l), leakBefore: l.filter((r) => r.leakBefore).length, leakAfter: l.filter((r) => r.leakAfter).length }; };
const times = rows.map((r) => r.ms).filter(Boolean);

if (tuningOnly) {
  fs.mkdirSync(file("eval/tuning"), { recursive: true });
  const tried = { model: process.argv[4], tuning: part("tuning"), readMs: median(times), rows };
  fs.writeFileSync(file(`eval/tuning/${process.argv[4].replace(/\W/g, "-")}.json`), JSON.stringify(tried, null, 1));
  console.log(JSON.stringify({ ...tried, rows: undefined }));
  process.exit();
}

// The evening on the website: every shop that can drop out, and both answers to each question.
const evening = [];
for (const s of shops) {
  const r = await read(s.name, s.says);
  evening.push({ shop: s.name, promise: short(r.promise), by: r.by, ms: r.steps.reduce((t, x) => t + (x.ms || 0), 0) });
}
await read(shops[0].name, probe);
const start = evening.filter((r) => r.promise).map((r) => ({ type: "promise", promise: { shop: r.shop, ...r.promise } }));
const questions = [];
for (const s of replay(start).open) {
  const events = [...start, { type: "out", shop: s }];
  for (let i = 0; i < 2; i++) {
    const night = replay(events);
    const q = await chooseQuestion({ promises: night.promises, out: s, refused: night.refused, asked: night.asked, model, prompt: streetPrompt });
    if (!q.ask) break;
    questions.push({ out: s, asked: q.ask.shop, picked: q.steps.find((x) => x.tool === "send_question")?.args.shop || null, best: q.asks[0].shop, by: q.by, text: q.text, ms: q.steps.reduce((t, x) => t + (x.ms || 0), 0) });
    events.push({ type: "asked", ...q.ask }, { type: "answered", yes: false });
  }
}

const qTimes = questions.map((q) => q.ms).filter(Boolean);
const first = json("eval/first-run/results.json");
const tried = !fs.existsSync(file("eval/tuning")) ? [] : fs.readdirSync(file("eval/tuning")).map((f) => json(`eval/tuning/${f}`)).map((t) => ({ ...t.tuning, model: t.model, readMs: t.readMs }));
const results = {
  firstRun: { model: first.model, test: first.test, tuning: first.tuning }, tried,
  model: Object.values(replies)[0]?.name || null, test: part("test"), tuning: part("tuning"),
  readMs: { median: median(times), slowest: times.length ? Math.max(...times) : null },
  questionMs: { median: median(qTimes), slowest: qTimes.length ? Math.max(...qTimes) : null },
  questions: { total: questions.length, best: questions.filter((q) => q.picked === q.best).length, byModel: questions.filter((q) => q.by === "model").length },
};
if (live) fs.writeFileSync(file("recordings/replies.json"), JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), model: process.argv[4], replies }, null, 1));
fs.writeFileSync(file("eval/results.json"), JSON.stringify({ ...results, evening, questionList: questions, rows }, null, 1));
console.log(JSON.stringify(results, null, 1));
