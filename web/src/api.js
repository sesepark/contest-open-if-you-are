// The night's events live on the server when there is one, otherwise in this browser.
const KEY = "open-if-you-are";
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
let server = false, last = Promise.resolve();

export const getJSON = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); });
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export async function connect() {
  if (local) server = await getJSON("/api/health").catch(() => false);
  return server;
}
export async function loadNight() {
  if (server) return getJSON("/api/events");
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
export function saveNight(events, added) {
  // One write at a time, so a reset can never overtake the events before or after it.
  if (server) return (last = last.then(() => added ? post("/api/events", added) : post("/api/reset", {})).catch((e) => console.error("not saved", e)));
  try { localStorage.setItem(KEY, JSON.stringify(events)); } catch {}
}
