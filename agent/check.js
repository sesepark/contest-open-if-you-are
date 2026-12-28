const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const plain = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();

// Numbers in a sentence, written as digits or as words.
export function numbersIn(text) {
  text = plain(text).replace(/\b\d{1,2}:\d{2}\b/g, " ");
  const found = (text.match(/\d[\d,.]*/g) || []).map((n) => Number(n.replace(/,/g, "").replace(/\.$/, "")));
  for (const w of text.match(/[a-z]+/g) || []) if (WORDS.includes(w)) found.push(WORDS.indexOf(w));
  return found;
}

// Closing times in a sentence, as 24-hour text. "Eleven others" is a count, not a time.
export function timesIn(text) {
  const found = [];
  const hour = "(\\d{1,2}|eight|nine|ten|eleven|twelve|midnight|one|two)";
  const add = (h, m = "00") => {
    h = h === "midnight" ? 24 : WORDS.includes(h) ? WORDS.indexOf(h) : Number(h);
    if (h >= 8 && h <= 11) h += 12;
    if (h === 12 || h === 0) h = 24;
    if (h <= 2 || (h >= 20 && h <= 24)) found.push(`${h === 24 && m !== "00" ? "00" : String(h).padStart(2, "0")}:${m}`);
  };
  let rest = plain(text);
  const take = (pattern, use) => { rest = rest.replace(new RegExp(pattern, "g"), (...m) => { use(m); return " ; "; }); };
  take("\\b(\\d{1,2})[:.](\\d{2})\\b", (m) => add(m[1], m[2]));
  take(`\\bhalf past ${hour}\\b`, (m) => add(m[1], "30"));
  take(`\\b${hour} thirty\\b`, (m) => add(m[1], "30"));
  take(`\\b(?:until|till|til|by) ${hour}\\b`, (m) => add(m[1]));
  take("\\b(8|9|10|11|12|eight|nine|ten|eleven|twelve|midnight)\\b(?! (?:others?|more|of us|neighbou?rs?|shops?|people|guests|tables|minutes|years|days))", (m) => add(m[1]));
  return found;
}

// "I open if the pub closes" can have two answers or none, so it goes back to the owner.
export const isBackwards = (text) => plain(text).split(/\b(?:otherwise|or else)\b/).some((part) =>
  /\b(if|when|unless|once|as long as)\b[^.;]*\b(closes?|shuts?|closed|shut|nobody|no one|none|fewer|less than|at most|not open|(doesn't|isn't|aren't|won't|don't) (stay|open))\b/.test(part));

export function checkPromise(p, { message, others }) {
  if (!["yes", "no", "if"].includes(p.stay)) return "stay must be yes, no or if";
  const quote = plain(p.quote);
  if (!quote || !plain(message).includes(quote)) return "quote is not in the owner's message";
  if (p.stay === "no") return "";
  if (isBackwards(message)) return "a condition that needs a neighbour to close cannot be promised";

  if (p.until && !/^(2[0-3]:[03]0|24:00|0[0-1]:[03]0|02:00)$/.test(p.until)) return "until must be a time between 20:00 and 02:00";
  const times = timesIn(message);
  if (p.until && !times.includes(p.until.replace("00:00", "24:00"))) return `the owner never said ${p.until}, use null when no closing time is stated`;
  if (!p.until && times.length) return `the owner stated a closing time, ${times[times.length - 1]}`;
  const needs = Number(p.needs || 0);
  if (!Number.isInteger(needs) || needs < 0 || needs > others.length) return `needs must be 0 to ${others.length}`;
  const names = p.with || [];
  if (!Array.isArray(names)) return "with must be a list";
  const named = others.filter((n) => plain(message).includes(plain(n)));
  const wrong = names.find((n) => !named.includes(n));
  if (wrong) return `${wrong} is not a neighbour the owner named, with must be ${named.length ? named.join(", ") : "an empty list"}`;
  const said = numbersIn(quote);
  const countsOwner = /\bof us\b/.test(quote) && said.includes(needs + 1);
  const countsNamed = names.length > 0 && said.includes(needs - names.length);
  if (needs && !said.includes(needs) && !countsOwner && !countsNamed) return `the owner never said ${needs} in the words you quoted`;
  if (p.stay === "if" && !needs && !names.length) return "stay is if, but there is no condition";
  if (p.stay === "yes" && (needs || names.length)) return "stay is yes, but there is a condition, so stay must be if";
  return "";
}

// Text that leaves a shop may carry shop names, clock times and head counts, never money.
export function checkText(text, allowed = []) {
  if (!String(text || "").trim()) return "the text is empty";
  if (text.length > 220) return "the text is longer than 220 characters";
  if (/₩|\bwon\b|\bkrw\b|\d\s*k\b|\bgrand\b|\bthousand|\bmoney\b|\bincome|\bcash\b|\bworth\b|\blos(e|es|ing)\b|\bprofit|\bearn|\bsales\b|\brevenue|\bmargin|\bloss|\bwage|\bbookings?\b/i.test(text)) return "the text talks about money or bookings";
  const extra = numbersIn(text.replace(/\b\d{1,2}:\d{2}\b/g, "")).find((n) => n > 12 && !allowed.includes(n));
  return extra === undefined ? "" : `the number ${extra} is not allowed out`;
}
