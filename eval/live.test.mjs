import test from "node:test";
import assert from "node:assert/strict";
import { liveModel } from "../agent/model.js";
import { readOwner } from "../agent/shop.js";

const books = { closes: "21:00", nightHour: 34395, bookings: 0, ticket: 0 };
const others = ["Forest Café", "Red Brick Pub", "Little Wine Bar", "Izakaya Seongsu"];
const good = { stay: "if", until: "23:00", needs: 4, with: [], quote: "if four others stay", note: "Open until 23:00 if 4 others stay." };

// Stands in for a model server and answers each call with the next item.
function serve(answers) {
  globalThis.fetch = async (url, { body }) => {
    const [name, args] = answers.shift() || [];
    if (name === "broken") return new Response("{", { status: 200 });
    if (name === "busy") return new Response("", { status: 429 });
    serve.last = JSON.parse(body);
    return Response.json({ choices: [{ message: { tool_calls: [{ function: { name, arguments: JSON.stringify(args) } }] } }] });
  };
}
const read = () => readOwner({ shop: "Gukbap House", message: "I'll stay till eleven if four others stay.", others, books, model: liveModel({ url: "http://x/v1", name: "stand-in" }), prompt: "" });

test("a wrong promise goes back once and the corrected one is taken", async () => {
  serve([["my_extra_hour", {}], ["hand_in_promise", { ...good, needs: 2 }], ["hand_in_promise", good]]);
  const r = await read();
  assert.equal(r.promise.needs, 4);
  assert.match(r.steps[1].stopped, /never said 2/);
  assert.match(serve.last.messages.at(-1).content, /never said 2/);
});
test("two wrong promises hand the message to the rules", async () => {
  serve([["hand_in_promise", { ...good, needs: 2 }], ["hand_in_promise", { ...good, needs: 1 }]]);
  const r = await read();
  assert.equal(r.by, "rules");
  assert.equal(r.promise.needs, 4);
});
test("a busy server or a broken reply hands the message to the rules", async () => {
  for (const kind of ["busy", "broken"]) {
    serve([[kind]]);
    assert.equal((await read()).by, "rules");
  }
});
test("a note with the shop's figures is replaced", async () => {
  serve([["hand_in_promise", { ...good, note: "We only make 5,317 won an hour." }]]);
  const r = await read();
  assert.equal(r.note, "Open until 23:00 if 4 other shops are open.");
});
test("a tool that does not exist is refused", async () => {
  serve([["read_books", { shop: "Little Wine Bar" }], ["hand_in_promise", good]]);
  assert.match((await read()).steps[0].stopped, /no tool called read_books/);
});
