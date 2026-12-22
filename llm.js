// Talks to every server with the API of OpenAI: OpenAI, Groq, OpenRouter, Ollama, LM Studio, vLLM.
// The key goes only to the address that the user has typed in.

export const PRESETS = {
  ollama: { label: "Ollama on this computer", base: "http://localhost:11434/v1", model: "llama3.1", key: false },
  openai: { label: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o-mini", key: true },
  groq: { label: "Groq", base: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", key: true },
  openrouter: { label: "OpenRouter", base: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.3-70b-instruct", key: true },
  other: { label: "Another server", base: "", model: "", key: true },
};

export class ModelError extends Error {}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function chat({ base, key, model }, messages, { tools, json, temperature = 0, signal, fetcher = fetch, pause = 1200 } = {}) {
  if (!base || !model) throw new ModelError("Fill in the address and the name of the model first.");
  const body = { model, messages, temperature, ...(tools ? { tools, tool_choice: "auto" } : {}), ...(json ? { response_format: { type: "json_object" } } : {}) };
  for (let turn = 0; ; turn++) {
    let r;
    try {
      r = await fetcher(base.replace(/\/+$/, "") + "/chat/completions", {
        method: "POST", signal, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      throw new ModelError(`No answer from ${base}. Is the server running, and does it allow requests from this page?`);
    }
    if (r.ok) {
      const d = await r.json().catch(() => null);
      const m = d?.choices?.[0]?.message;
      if (!m) throw new ModelError("The server sent an answer without a message.");
      return { message: m, tokens: d.usage?.total_tokens ?? 0 };
    }
    // too many requests or a short problem of the server
    if ((r.status === 429 || r.status >= 500) && turn < 3) { await wait(pause * 2 ** turn); continue; }
    const text = await r.text().catch(() => "");
    let why = ""; try { const e = JSON.parse(text).error; why = e?.message || e || ""; } catch { why = text; }
    throw new ModelError({ 401: "The key is not accepted.", 403: "The key may not use this model.", 404: "This model or address does not exist." }[r.status] || `The server answered with ${r.status}. ${String(why).slice(0, 200)}`);
  }
}

// Models like to put text or ``` around JSON.
export function readJson(text) {
  const s = String(text ?? "");
  for (let i = s.search(/[{[]/); i >= 0 && i < s.length; i = nextOpen(s, i + 1)) {
    let deep = 0, quote = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (quote) { if (c === "\\") j++; else if (c === '"') quote = false; continue; }
      if (c === '"') quote = true;
      else if (c === "{" || c === "[") deep++;
      else if ((c === "}" || c === "]") && --deep === 0) { try { return JSON.parse(s.slice(i, j + 1)); } catch { break; } }
    }
  }
  return null;
}
function nextOpen(s, from) { const n = s.slice(from).search(/[{[]/); return n < 0 ? -1 : from + n; }
