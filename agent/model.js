// A model is a function: (messages, tools) => { tool, args, ms, name }.

export function keyOf(messages) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of JSON.stringify(messages)) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

// Any server with an OpenAI-style /chat/completions address: Ollama, vLLM, a hosted model.
export function liveModel({ url, name, key, extra = {}, timeout = 30000 }) {
  return async (messages, tools) => {
    const started = Date.now();
    const res = await fetch(url.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model: name, temperature: 0, seed: 7, messages: wire(messages),
        tools: tools.map((t) => ({ type: "function", function: t })), tool_choice: "required", ...extra,
      }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw new Error(`model answered ${res.status}`);
    const call = (await res.json()).choices[0].message.tool_calls?.[0]?.function;
    if (!call) return { tool: null, args: {}, ms: Date.now() - started, name };
    const args = typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.arguments;
    return { tool: call.name, args, ms: Date.now() - started, name };
  };
}

// Our log keeps { role, text } and { role: "tool", tool, args, result }. This is the OpenAI shape.
function wire(messages) {
  return messages.flatMap((m, i) => m.role !== "tool" ? { role: m.role, content: m.text } : [
    { role: "assistant", content: "", tool_calls: [{ id: `call_${i}`, type: "function", function: { name: m.tool, arguments: JSON.stringify(m.args) } }] },
    { role: "tool", tool_call_id: `call_${i}`, content: JSON.stringify(m.result) },
  ]);
}

export function recordedModel(replies) {
  return async (messages) => {
    const reply = replies[keyOf(messages)];
    if (!reply) throw new Error("no recorded reply");
    return { ...reply, recorded: true };
  };
}

export const noModel = async () => { throw new Error("the model is down"); };
