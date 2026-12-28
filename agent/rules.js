import { numbersIn, isBackwards } from "./check.js";

// Reads an owner's message without a model. Returns null when it is not sure.
export function readByRules(message, others) {
  const text = message.replace(/[‘’]/g, "'");
  const low = text.toLowerCase();
  const time = low.match(/\b(?:until|till|til|by|to)\s+(nine|ten|eleven|midnight|\d{1,2})(?::(\d{2}))?/) || low.match(/\b(eleven|ten|midnight)\s+at the latest/);
  const hours = { nine: 21, ten: 22, eleven: 23, midnight: 24 };
  let until = null;
  if (time) {
    let h = hours[time[1]] ?? Number(time[1]);
    if (h >= 8 && h < 12) h += 12;
    if (h < 3 || (h >= 20 && h <= 24)) until = `${String(h).padStart(2, "0")}:${time[2] || "00"}`;
  }
  if (isBackwards(text)) return null;
  const names = others.filter((n) => low.includes(n.toLowerCase()));
  const count = low.match(/\b(\w+)\s+(?:others?|neighbou?rs?|more shops|other shops|shops)\b/);
  const needs = count ? numbersIn(count[1])[0] : undefined;
  const p = { until, needs: 0, with: [], quote: message };
  if (/\bnot tonight\b|\bclosing early\b|\bcan't stay\b|\bwon't stay\b/.test(low)) return { ...p, stay: "no", until: null };

  if (needs) return { ...p, stay: "if", needs };
  if (names.length && /\bif\b/.test(low)) return { ...p, stay: "if", with: names };
  if (/\bas usual\b/.test(low)) return { ...p, stay: "yes" };
  return null;
}
