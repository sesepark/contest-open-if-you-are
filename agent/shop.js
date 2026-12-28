import { checkPromise, checkText } from "./check.js";
import { extraHour } from "./ledger.js";
import { readByRules } from "./rules.js";

export const SHOP_TOOLS = [
  { name: "my_extra_hour", description: "What one more hour is worth to your own shop, in won.", parameters: { type: "object", properties: {} } },
  { name: "hand_in_promise", description: "Hand in the promise read from the owner's message.", parameters: { type: "object", required: ["stay", "until", "needs", "with", "quote", "note"], properties: {
    stay: { type: "string", enum: ["yes", "no", "if"] },
    until: { type: ["string", "null"], description: "24-hour closing time the owner stated. null when the message has no clock time, also for \"as usual\"" },
    needs: { type: "integer", description: "how many OTHER shops must stay open, 0 if the owner gave no number or only named shops" },
    with: { type: "array", items: { type: "string" }, description: "only neighbours whose names are written in the owner's message, otherwise an empty list" },
    quote: { type: "string", description: "exact words copied from the message" },
    note: { type: "string", description: "one sentence for the neighbours, no money" } } } },
  { name: "ask_owner", description: "Ask your owner one short question when the message cannot become a promise.", parameters: { type: "object", required: ["question"], properties: { question: { type: "string" } } } },
];

const noteFor = (p) => {
  const till = p.until ? ` until ${p.until}` : "";
  if (p.stay === "no") return "Not staying late tonight.";
  if (p.stay === "yes") return `Open${till || " as usual"}.`;
  const who = [p.needs ? `${p.needs} other shop${p.needs > 1 ? "s are" : " is"}` : "", p.with.length ? `${p.with.join(" and ")} ${p.with.length > 1 ? "are" : "is"}` : ""].filter(Boolean).join(" and ");
  return `Open${till} if ${who} open.`;
};

// Reads one owner's message. The result is a checked promise or a question for the owner.
export async function readOwner({ shop, message, others, books, model, prompt }) {
  const steps = [];
  const messages = [
    { role: "system", text: prompt },
    { role: "user", text: `Your shop: ${shop}\nUsual closing time: ${books.closes}\nNeighbours: ${others.join(", ")}\n\nMessage from your owner:\n"""\n${message}\n"""` },
  ];
  let fixes = 0;
  try {
    while (steps.length < 5) {
      const reply = await model(messages, SHOP_TOOLS);
      const step = { tool: reply.tool, args: reply.args || {}, ms: reply.ms, model: reply.name, recorded: !!reply.recorded };
      steps.push(step);
      let result;
      if (reply.tool === "my_extra_hour") {
        result = { expected: extraHour(books).left, weak_night: extraHour(books, true).left, currency: "won" };
      } else if (reply.tool === "ask_owner") {
        return { shop, ask: step.args.question || "Will you stay late tonight, and what would it take?", by: "model", steps };
      } else if (reply.tool === "hand_in_promise") {
        const p = { until: null, needs: 0, with: [], ...step.args };
        if (p.stay === "no") Object.assign(p, { until: null, needs: 0, with: [] });
        step.stopped = checkPromise(p, { message, others });
        if (!step.stopped) {
          step.noteStopped = checkText(p.note, [Number(p.needs || 0)]);
          const promise = { shop, stay: p.stay, until: p.until || null, needs: Number(p.needs || 0), with: p.with || [] };
          return { shop, promise, quote: p.quote, note: step.noteStopped ? noteFor(promise) : p.note, by: "model", steps };
        }
        if (++fixes > 1) break;
        result = { error: step.stopped };
      } else {
        step.stopped = `there is no tool called ${reply.tool}`;
        if (++fixes > 1) break;
        result = { error: step.stopped };
      }
      messages.push({ role: "tool", tool: reply.tool || "none", args: reply.args, result });
    }
  } catch (e) {
    steps.push({ tool: null, stopped: String(e.message || e) });
  }
  const p = readByRules(message, others);
  if (!p || checkPromise(p, { message, others })) return { shop, ask: "Will you stay late tonight? If it depends on the others, how many need to stay?", by: "rules", steps };
  const { quote, ...rest } = p;
  const promise = { shop, ...rest };
  return { shop, promise, quote, note: noteFor(promise), by: "rules", steps };
}
