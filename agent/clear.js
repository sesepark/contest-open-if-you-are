// A promise is { shop, stay: "yes" | "no" | "if", until, needs, with }.
// "needs" counts other open shops, "with" names shops that must be open too.
const holds = (p, open) =>
  open.size - 1 >= (p.needs || 0) && (p.with || []).every((name) => open.has(name));

// Start with everyone who is willing, then drop broken promises until none is left to drop.
export function clear(promises) {
  const open = new Set(promises.filter((p) => p.stay !== "no").map((p) => p.shop));
  const rounds = [];
  for (;;) {
    const broken = promises.filter((p) => open.has(p.shop) && !holds(p, open)).map((p) => p.shop);
    if (!broken.length) return { open: [...open], rounds };
    broken.forEach((shop) => open.delete(shop));
    rounds.push(broken);
  }
}

// Every single question that would bring shops back, best first.
export function possibleAsks(promises, refused = []) {
  const now = clear(promises).open.length;
  const asks = [];
  for (const p of promises) {
    if (p.stay !== "if" || !p.needs || refused.includes(p.shop)) continue;
    for (let needs = p.needs - 1; needs >= 0; needs--) {
      const open = clear(promises.map((q) => (q === p ? { ...p, needs } : q))).open;
      if (open.length > now) {
        asks.push({ shop: p.shop, from: p.needs, to: needs, open: open.length });
        break;
      }
    }
  }
  return asks.sort((a, b) => b.open - a.open || a.from - a.to - (b.from - b.to));
}
