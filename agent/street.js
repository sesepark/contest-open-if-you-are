import { checkText, numbersIn } from "./check.js";
import { possibleAsks } from "./clear.js";

export const STREET_TOOLS = [
  { name: "possible_questions", description: "Every single question that would reopen shops, with the number of shops open afterwards.", parameters: { type: "object", properties: {} } },
  { name: "send_question", description: "Send one question to one owner's phone.", parameters: { type: "object", required: ["shop", "text"], properties: { shop: { type: "string" }, text: { type: "string", description: "two or three short sentences" } } } },
  { name: "stop", description: "Ask nobody and keep usual hours.", parameters: { type: "object", properties: {} } },
];

const NUM = ["no", "one", "two", "three", "four", "five", "six"];
export const questionText = (out, ask) => !ask.to ? `${out} is out tonight, and no other shop is sure to stay. Would you open on your own tonight?` :
  `${out} is out tonight. ${NUM[ask.to][0].toUpperCase() + NUM[ask.to].slice(1)} other${ask.to === 1 ? "" : "s"} can still stay. Is ${NUM[ask.to]} enough tonight?`;

const wrongCount = (text, to) => {
  const said = String(text).match(/(\w+) others? can still stay/i);
  return said && !numbersIn(said[1]).includes(to) ? `${to} others can still stay, not ${said[1]}` : "";
};

// Picks one owner to ask after a shop drops out. At most two questions a night, never twice to the same shop.
export async function chooseQuestion({ promises, out, refused, asked, model, prompt }) {
  const steps = [];
  const asks = asked >= 2 ? [] : possibleAsks(promises, refused);
  if (!asks.length) return { ask: null, asks, by: "code", steps };

  const messages = [
    { role: "system", text: prompt },
    { role: "user", text: `${out} has dropped out tonight.\nPromises:\n${promises.map((p) => `- ${p.shop}: ${p.stay}, needs ${p.needs}${p.with.length ? `, with ${p.with.join(", ")}` : ""}`).join("\n")}\nAlready refused: ${refused.join(", ") || "nobody"}` },
  ];
  let fixes = 0;
  try {
    while (steps.length < 5) {
      const reply = await model(messages, STREET_TOOLS);
      const step = { tool: reply.tool, args: reply.args || {}, ms: reply.ms, model: reply.name, recorded: !!reply.recorded };
      steps.push(step);
      let result;
      if (reply.tool === "possible_questions") {
        result = asks.map((a) => ({ shop: a.shop, needs_now: a.from, would_need: a.to, open_after: a.open }));
      } else if (reply.tool === "stop") {
        return { ask: null, asks, by: "model", steps };
      } else {
        const ask = reply.tool === "send_question" && asks.find((a) => a.shop === step.args.shop);
        const names = refused.find((s) => String(step.args.text).toLowerCase().includes(s.toLowerCase()));
        step.stopped = !ask ? "that question is not on the list" : names ? "do not say who refused" : !String(step.args.text).toLowerCase().includes(out.toLowerCase()) ? `the text must say that ${out} is out` : ask.to && !numbersIn(step.args.text).includes(ask.to) ? `the text must ask about ${ask.to}` : wrongCount(step.args.text, ask.to) || checkText(step.args.text, [ask.to]);
        if (!step.stopped) return { ask, asks, text: step.args.text, by: "model", steps };
        if (++fixes > 1) break;
        result = { error: step.stopped };
      }
      messages.push({ role: "tool", tool: reply.tool || "none", args: reply.args, result });
    }
  } catch (e) {
    steps.push({ tool: null, stopped: String(e.message || e) });
  }
  return { ask: asks[0], asks, text: questionText(out, asks[0]), by: "rules", steps };
}
