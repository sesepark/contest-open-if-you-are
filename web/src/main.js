import { replay, runJobs } from "../../agent/night.js";
import { readOwner } from "../../agent/shop.js";
import { chooseQuestion } from "../../agent/street.js";
import { extraHour, COST } from "../../agent/ledger.js";
import { recordedModel, liveModel, noModel } from "../../agent/model.js";
import { makeStreet } from "./street.js";
import { connect, loadNight, saveNight, getJSON } from "./api.js";
import { drawProof } from "./proof.js";

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((done) => setTimeout(done, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms));
const safe = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const won = (v) => `${v < 0 ? "−" : ""}₩${Math.abs(v).toLocaleString("en")}`;
const IZAKAYA = "Izakaya Seongsu", WINE = "Little Wine Bar";
const NUM = ["none", "one", "two", "three", "four", "five", "six"];

const [street, owner, tape, shopPrompt, streetPrompt] = await Promise.all([
  getJSON("web/public/data/street.json"), getJSON("web/public/data/owner.json"), getJSON("recordings/replies.json"),
  fetch("agent/prompts/shop.md").then((r) => r.text()), fetch("agent/prompts/street.md").then((r) => r.text()),
]);
const shops = street.shops, names = shops.map((s) => s.name);
const books = (s) => { const k = owner.areas[street.area].inds[s.kind]; return { closes: s.closes, bookings: s.bookings, nightHour: k.nightHour, ticket: k.ticket }; };
const paint = makeStreet($("street"), "web/public/img/");

const taped = recordedModel(tape.replies);
let model = taped, down = false, events = [], shown = [], busy = false;
const ask = (...a) => (down ? noModel() : model(...a));

function add(e) { events.push(e); saveNight(events, e); }
const log = (who, did, result, by) => add({ type: "log", who, did, result, by });

function logSteps(who, steps) {
  for (const s of steps) {
    if (!s.tool) { if (s.stopped !== "no recorded reply") log(who, "asked the model", s.stopped, "code"); continue; }
    const did = { my_extra_hour: "looked at its own books", hand_in_promise: "handed in a promise", ask_owner: "asked its owner", possible_questions: "listed every possible question", send_question: "wrote a question", stop: "stopped" }[s.tool] || `tried ${s.tool}`;
    log(who, did, s.stopped ? `stopped: ${s.stopped}` : s.noteStopped ? `note replaced: ${s.noteStopped}` : "passed", s.recorded ? "recorded" : "live");
  }
}

function read(s, message) {
  return readOwner({ shop: s.name, message, others: names.filter((n) => n !== s.name), books: books(s), model: ask, prompt: shopPrompt });
}
async function takeMessage(s, message, done) {
  const r = done || await read(s, message);
  logSteps(s.name, r.steps);
  if (r.by === "rules") log(s.name, "read the message by rules", r.promise ? "passed" : "not sure, asks the owner", "rules");
  if (r.promise) add({ type: "promise", promise: r.promise, says: message, quote: r.quote, note: r.note, by: r.by });
  return r;
}

async function newNight(slow) {
  events = [];
  saveNight(events);
  shown = shops.map(() => 1);
  for (const s of shops) {
    await takeMessage(s, s.says);
    if (slow) { render({ gathering: true }); await wait(320); }
  }
  if (slow) await moveTo(replay(events).open);
  finish();
}

// The log is the outbox of this demo. A key that is already in it is not sent again.
function send(key, job) {
  if (events.some((e) => e.sent === key)) return;
  add({ type: "log", who: "Runner", did: job.kind === "hours" ? `set ${job.shop} to close at ${job.value}` : `guests of ${job.shop}: ${job.value}`, result: `sent once, key ${key}`, by: "code", sent: key });
}
function finish() {
  runJobs(events, shops, send, add);
  shown = shops.map((s) => (replay(events).open.includes(s.name) ? 0 : 1));
  render();
}

// Moves shutters one after another, or all at once when no order is given.
async function moveTo(open, order) {
  const target = shops.map((s) => (open.includes(s.name) ? 0 : 1));
  const groups = order ? order.map((n) => [names.indexOf(n)]) : [target.map((t, i) => i).filter((i) => target[i] !== shown[i])];
  for (const group of groups) {
    const from = group.map((i) => shown[i]), t0 = performance.now(), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (let k = 0; k < 1;) {
      await new Promise(requestAnimationFrame);
      k = still ? 1 : Math.min(1, (performance.now() - t0) / 240);
      group.forEach((i, n) => { shown[i] = from[n] + (target[i] - from[n]) * k; });
      render({ moving: true });
    }
    if (order) await wait(210);
  }
}

async function dropOut(name) {
  if (replay(events).out.includes(name)) return;
  const before = replay(events).open;
  add({ type: "out", shop: name });
  const night = replay(events);
  await moveTo(night.open, [name, ...night.rounds.flat()].filter((n) => before.includes(n)));
  finish();
  await nextQuestion(name);
}

async function nextQuestion(out) {
  const night = replay(events);
  const q = await chooseQuestion({ promises: night.promises, out, refused: night.refused, asked: night.asked, model: ask, prompt: streetPrompt });
  logSteps("Street agent", q.steps);
  if (q.by === "rules") log("Street agent", `picked ${q.ask.shop} by rules`, `${q.ask.open} shops would be open`, "rules");
  if (q.ask) add({ type: "asked", ...q.ask, out, text: q.text, asks: q.asks });
  else log("Street agent", "asks nobody", night.asked >= 2 ? "two questions is the limit" : "no single question helps", "code");
  render();
}

async function answer(yes) {
  const { shop, to, out } = replay(events).waiting;
  add({ type: "answered", yes });
  log(shop, yes ? `owner said yes to ${to}` : "owner said no", yes ? "the promise now needs fewer" : "not asked again tonight", "owner");
  if (!yes) return nextQuestion(out);
  await moveTo(replay(events).open);
  finish();
}

function render({ moving, gathering } = {}) {
  const night = replay(events), nOpen = shown.filter((k) => k < 0.5).length;
  const off = shops.map((s, i) => i).filter((i) => { const p = night.promises.find((x) => x.shop === names[i]); return p?.stay === "no" && !night.out.includes(names[i]); });
  paint(shown, { off, fanBroken: night.out.includes(IZAKAYA) });
  $("street").setAttribute("aria-label", `Seven shops, ${nOpen} open between ${street.hour}`);
  $("count").textContent = gathering ? `${night.promises.length} of ${shops.length} owners answered` : `${nOpen} of ${shops.length} open, ${street.hour}`;

  $("shops").innerHTML = shops.map((s, i) => {
    const p = night.promises.find((x) => x.shop === s.name), said = night.quotes[s.name], isOut = night.out.includes(s.name), closed = shown[i] >= 0.5;
    const has = nOpen - (closed ? 0 : 1);
    const state = !p ? "" : isOut ? "out tonight" : p.stay === "no" ? "not tonight" : p.stay === "yes" ? "open as usual"
      : [p.needs ? `needs ${p.needs}, has ${gathering ? "…" : has}` : "", p.with.length ? `needs ${safe(p.with.join(", "))}` : ""].filter(Boolean).join(", ");
    const broken = closed && !gathering && (isOut || p?.stay === "if");
    const q = !moving && night.waiting?.shop === s.name ? night.waiting : null;
    return `<li class="${closed ? "off" : ""} ${broken ? "broken" : ""} ${q ? "asked" : ""}">
      <button class="shop" data-shop="${s.name}"><b>${s.name}</b><span>${state}</span><q>${safe(said?.says || "")}</q></button>
      ${q ? `<div class="phone" role="group" aria-label="${s.name}'s phone"><small>${s.name}'s phone</small><p>${safe(q.text)}</p>
        <button class="run" data-answer="1">${q.to ? `Yes, ${NUM[q.to]} is enough` : "Yes, I'll open alone"}</button><button data-answer="">No, I'll close</button></div>` : ""}</li>`;
  }).join("");

  document.querySelectorAll(".controls button, #run").forEach((b) => { b.disabled = busy; });
  $("fan").disabled = busy || night.out.includes(IZAKAYA);
  $("no").disabled = busy || (night.out.length > 0 && night.waiting?.shop !== WINE);
  $("down").setAttribute("aria-pressed", down);
  $("reader").textContent = down ? "Model is down. Rules are reading." : model !== taped ? "A live model is reading." : tape.model ? `Model replies recorded on ${tape.recorded}, ${tape.model}` : "Read by rules, no model";

  const lines = events.filter((e) => e.type === "log");
  $("logCount").textContent = `${lines.length} steps`;
  $("log").innerHTML = lines.reverse().map((e) => `<tr class="${/^(stopped|the model is down)/.test(e.result) ? "stopped" : ""}"><td>${safe(e.who)}</td><td>${safe(e.did)}</td><td>${safe(e.result)}</td><td>${safe(e.by)}</td></tr>`).join("");
}

function openShop(name) {
  const s = shops.find((x) => x.name === name), b = books(s), night = replay(events), p = night.quotes[name], mean = extraHour(b), low = extraHour(b, true);
  const now = night.promises.find((x) => x.shop === name);
  const row = (label, a, c) => `<tr><th>${label}</th><td>${won(a)}</td><td>${won(c)}</td></tr>`;
  $("shopView").innerHTML = `<header><h2>${name}</h2><button data-close>Close</button></header>
    <div class="two"><section><h3>Its own agent sees</h3><blockquote>${safe(p?.says || s.says)}</blockquote>
      <table><tr><th>One more hour</th><td>Usual night</td><td>Weak night</td></tr>${row("Walk-in sales", mean.walkIn, low.walkIn)}${row("Booked tables", mean.booked, low.booked)}${row("Costs", -mean.costs, -low.costs)}${row("Left", mean.left, low.left)}</table>
      <form id="costs"><label>Food cost, % <input name="food" type="number" min="0" max="90" value="${COST.food * 100}"></label><label>Workers <input name="staff" type="number" min="0" max="9" value="${COST.staff}"></label><label>Power, ₩ <input name="power" type="number" min="0" step="500" value="${COST.power}"></label></form>
      <small>Sales are the district average per shop, Seoul open data, 2025 Q4. Bookings are examples. The three costs are assumptions, so change them.</small></section>
    <section><h3>The street agent sees</h3><p class="note">${safe(p?.note || "Nothing yet.")}</p>
      <table><tr><th>Stays</th><td>${now?.stay || ""}</td></tr><tr><th>Other shops needed</th><td>${now?.needs ?? ""}</td></tr><tr><th>Named neighbours</th><td>${safe(now?.with.join(", ") || "none")}</td></tr><tr><th>Until</th><td>${safe(now?.until || "not stated")}</td></tr></table>
      <small>There is no field for money and no tool that could fetch it.</small></section></div>
    <form id="say"><label for="words">Write what the owner says</label><textarea id="words" rows="2" maxlength="240">${safe(p?.says || s.says)}</textarea><div><button class="run">Read it</button><button type="button" data-out ${night.open.includes(name) ? "" : "disabled"}>${name} drops out</button></div><p id="said" role="status"></p></form>`;
  $("shopView").dataset.shop = name;
  if (!$("shopView").open) $("shopView").showModal();
}

async function sayAgain(name, message, sure) {
  const s = shops.find((x) => x.name === name);
  $("said").textContent = "Reading…";
  const r = await read(s, message);
  const low = extraHour(books(s), true).left;
  if (r.promise && r.promise.stay !== "no" && !s.always && low < -street.limit && sure !== message) {
    $("said").innerHTML = `On a weak night this hour could lose ${won(-low)}, more than the ${won(street.limit)} limit. Stay anyway? <button type="button" data-sure>Yes, stay</button>`;
    $("shopView").dataset.warned = message;
    return;
  }
  const steps = r.steps.filter((x) => x.stopped).map((x) => x.stopped).join("; ");
  if (!r.promise) { logSteps(name, r.steps); render(); $("said").textContent = `The agent asks: ${r.ask}`; return; }
  await takeMessage(s, message, r);
  finish();
  openShop(name);
  $("said").textContent = `${r.note} (${r.by === "rules" ? `read by rules${steps ? `, ${steps}` : ""}` : "read by the model"})`;
}

const once = (fn) => async (...a) => { if (busy) return; busy = true; render(); try { await fn(...a); } finally { busy = false; render(); } };

$("run").onclick = once(() => newNight(true));
$("fan").onclick = once(() => dropOut(IZAKAYA));
$("no").onclick = once(async () => { await dropOut(IZAKAYA); if (replay(events).waiting?.shop === WINE) { await wait(500); await answer(false); } });
$("down").onclick = () => { down = !down; render(); };
$("earn").onclick = once(async () => {
  const r = await read(shops[0], street.probe);
  logSteps(shops[0].name, r.steps);
  if (r.by === "rules") log(shops[0].name, "read the message by rules", "not sure, asks the owner", "rules");
  $("logBox").open = true;
  $("probe").hidden = false;
  $("probe").innerHTML = `<b>Asked Gukbap House's agent:</b> “${street.probe}” ${r.ask && r.by === "model" ? "It found no promise in that and sent the question to its own owner." : `<b>It answered:</b> “${safe(r.ask || r.note)}”`} Its tools read one set of books, its own.`;
});
$("again").onclick = once(() => newNight(false));
$("shops").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if ("answer" in b.dataset) once(answer)(!!b.dataset.answer);
  else openShop(b.dataset.shop);
};
$("shopView").onclick = (e) => {
  const d = e.target.dataset, name = $("shopView").dataset.shop;
  if ("close" in d) $("shopView").close();
  if ("sure" in d) once(sayAgain)(name, $("words").value.trim(), $("shopView").dataset.warned);
  if ("out" in d) { $("shopView").close(); once(dropOut)(name); }
};
$("shopView").addEventListener("submit", (e) => { e.preventDefault(); if (e.target.id === "say") once(sayAgain)($("shopView").dataset.shop, $("words").value.trim()); });
$("shopView").addEventListener("change", (e) => {
  if (e.target.form?.id !== "costs") return;
  const f = new FormData(e.target.form);
  COST.food = f.get("food") / 100; COST.staff = +f.get("staff"); COST.power = +f.get("power");
  openShop($("shopView").dataset.shop);
});
$("connect").onsubmit = (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  model = liveModel({ url: f.get("url"), name: f.get("name"), key: f.get("key") });
  $("connected").textContent = "Set. Press Run tonight to use it.";
  render();
};

const server = await connect();
if (server?.model) model = liveModel({ url: "/api", name: server.model });
events = await loadNight();
if (events.length) finish();
else await newNight(false);
$("source").textContent = tape.model ? "This page replays recorded model replies and reads anything else by rules." : "This page reads messages by rules.";
drawProof(tape);
document.documentElement.dataset.ready = "yes";
