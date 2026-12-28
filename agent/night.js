import { clear } from "./clear.js";

// The night is a list of events. Everything on screen is worked out from the list,
// so reading the list again after a crash gives the same night.
export function replay(events) {
  const night = { promises: new Map(), quotes: {}, waiting: null, asked: 0, refused: [], out: [], done: new Set() };
  for (const e of events) {
    if (e.type === "promise") { night.promises.set(e.promise.shop, e.promise); night.quotes[e.promise.shop] = e; night.out = night.out.filter((s) => s !== e.promise.shop); night.waiting = null; }
    if (e.type === "out") { night.promises.set(e.shop, { shop: e.shop, stay: "no", until: null, needs: 0, with: [] }); night.out.push(e.shop); night.waiting = null; }
    if (e.type === "asked") { night.waiting = e; night.asked++; }
    if (e.type === "answered" && night.waiting) {
      const { shop, to } = night.waiting;
      if (e.yes) night.promises.set(shop, { ...night.promises.get(shop), needs: to });
      else night.refused.push(shop);
      night.waiting = null;
    }
    if (e.type === "done") night.done.add(e.key);
  }
  const { open, rounds } = clear([...night.promises.values()]);
  return { ...night, promises: [...night.promises.values()], open, rounds };
}

// What the street should look like for the outside world: opening hours and booked guests.
const LATE = "23:00";
export function jobs(night, shops) {
  const list = [];
  if (night.promises.length < shops.length) return list;
  for (const s of shops) {
    if (s.always) continue;
    const open = night.open.includes(s.name);
    const until = open ? night.promises.find((p) => p.shop === s.name).until || LATE : s.closes;
    list.push({ kind: "hours", shop: s.name, value: until });
    if (s.bookings) list.push({ kind: "guests", shop: s.name, value: open ? `kept until ${until}` : `told it closes at ${s.closes}` });
  }
  return list;
}

// Does the jobs that changed. The outbox drops a key it has already seen, so a job
// that was sent just before a crash is not sent again after the restart.
export function runJobs(events, shops, send, append) {
  const night = replay(events);
  const sent = events.filter((e) => e.type === "done");
  for (const job of jobs(night, shops)) {
    const mine = sent.filter((e) => e.kind === job.kind && e.shop === job.shop);
    const last = mine.length ? mine[mine.length - 1].value : null;
    if (last === job.value) continue;
    if (!last && job.kind === "guests" && job.value.startsWith("told")) continue;
    const key = `${job.shop}/${job.kind}/${mine.length + 1}/${job.value}`;
    send(key, job);
    append({ type: "done", key, ...job });
  }
}
