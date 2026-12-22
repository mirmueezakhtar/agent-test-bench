import { CHECKS, compare, diff, modelAgent, readSuite, runAll, SuiteError, toolsOf } from "./bench.js";
import { demoAgent, PROMPT_A, PROMPT_B, SUITE } from "./demo.js";
import { chat, PRESETS } from "./llm.js";

const $ = (id) => document.getElementById(id), NS = "http://www.w3.org/2000/svg";
const el = (t, a = {}, ...kids) => { const n = document.createElement(t); for (const [k, v] of Object.entries(a)) k.startsWith("on") ? (n[k] = v) : v === true ? n.setAttribute(k, "") : v != null && v !== false && n.setAttribute(k, v); n.append(...kids.flat(9).filter((k) => k != null && k !== "")); return n; };
const mark = (ok) => { const s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); s.setAttribute("viewBox", "0 0 20 20"); p.setAttribute("d", ok ? "M4 11l4 4 8-9" : "M5 5l10 10M15 5L5 15"); s.append(p); return s; };
const SAY = { broken: "Broken", shaky: "A bit worse", fixed: "Fixed", better: "A bit better", same: "Same" };
const S = { suite: readSuite(SUITE), results: [], runs: 5, model: null, stop: null, open: new Set(), pick: {}, done: null };
$("pa").value = PROMPT_A; $("pb").value = PROMPT_B;

const showDiff = () => $("diff").replaceChildren(...diff($("pa").value.trim() + "\n", $("pb").value.trim() + "\n").map((d) => (d.kind === "same" ? d.text : el(d.kind === "gone" ? "del" : "ins", {}, d.text))));
let later; for (const id of ["pa", "pb"]) $(id).oninput = () => { clearTimeout(later); later = setTimeout(showDiff, 150); stale(); };
function stale() { if (S.stop || !S.done) return; S.done = null; S.results = []; S.pick = {}; gate("wait", "The gate is closed", "Something was changed, so run the tests again."); $("score").hidden = $("why").hidden = true; rows(); }
function gate(state, title, text) { $("gate").className = state; $("gatesay").replaceChildren(el("b", {}, title), el("span", {}, text)); }

const of = (name, side) => S.results.filter((r) => r.name === name && r.side === side).sort((x, y) => x.run - y.run);
function tiles(name, side) { return el("div", { class: `tiles ${side}${S.runs > 5 ? " many" : ""}`, role: "img", "aria-label": `${side === "a" ? "Old" : "New"}: ${of(name, side).filter((r) => r.result.ok).length} of ${S.runs} worked` }, Array.from({ length: S.runs }, (_, i) => el("span", { class: "tile", "data-t": `${side}${i}` }))); }
function fill(tile, ok, quiet) { if (tile.childNodes.length) return; tile.classList.add(ok ? "ok" : "no"); if (quiet) tile.style.animation = "none"; tile.append(mark(ok)); }

function rows() {
  $("suite").textContent = `${S.suite.name}, ${S.suite.cases.length} tests`;
  $("rows").replaceChildren(...S.suite.cases.map((c) => {
    const row = S.done?.rows.find((r) => r.name === c.name), on = S.open.has(c.name), more = el("div", { class: `more${on ? " on" : ""}` }, el("div", {}, on ? inside(c) : ""));
    const box = el("div", { class: "case" }, el("button", { type: "button", "aria-expanded": String(on), onclick(e) {
      const o = !S.open.has(c.name); o ? S.open.add(c.name) : S.open.delete(c.name); e.currentTarget.setAttribute("aria-expanded", String(o));
      if (o) more.firstChild.replaceChildren(inside(c)); requestAnimationFrame(() => more.classList.toggle("on", o));
    } }, el("span", { class: "name" }, el("b", {}, c.name, c.must ? el("span", { class: "must" }, "must work") : ""), el("small", {}, c.input)), tiles(c.name, "a"), tiles(c.name, "b"), el("span", { class: `chg ${row?.change || ""}` }, row ? SAY[row.change] : ""), el("span", { class: "arrow" })), more);
    for (const s of ["a", "b"]) for (const r of of(c.name, s)) fill(box.querySelector(`[data-t="${s}${r.run}"]`), r.result.ok, true);
    box.dataset.name = c.name; return box;
  }));
}
function inside(c) {
  const side = (s) => {
    const l = of(c.name, s); if (!l.length) return el("div", { class: `ans ${s}` }, el("h4", {}, s === "a" ? "Old prompt" : "New prompt"), el("blockquote", {}, "No answer yet. Run the tests first."), el("ul", {}, c.expect.map((e) => el("li", { class: "s" }, `${CHECKS[e.type].label} "${e.value}"`))));
    const i = S.pick[c.name + s] ?? Math.max(0, l.findIndex((r) => !r.result.ok)), r = l[Math.min(i, l.length - 1)].result;
    return el("div", { class: `ans ${s}` }, el("h4", {}, s === "a" ? "Old prompt" : "New prompt", el("small", {}, `${(r.ms / 1000).toFixed(1)} s, ${r.tokens} tokens`)), el("blockquote", {}, r.text || "(no text)"),
      el("ul", {}, r.checks.map((k) => el("li", { class: k.ok === null ? "s" : k.ok ? "y" : "n" }, el("b", {}, k.ok === null ? "Not checked: " : k.ok ? "Right: " : "Wrong: "), `${CHECKS[k.type].label} "${k.value}"`, k.why ? `. ${k.why}` : k.ok === null ? ", needs a model" : "")), r.tools.length ? el("li", { class: "s" }, `Used the tool ${r.tools.join(", ")}`) : ""),
      l.length > 1 ? el("div", { class: "pick", role: "group", "aria-label": "Runs" }, l.map((x, n) => el("button", { type: "button", class: x.result.ok ? "" : "no", "aria-pressed": String(n === i), "aria-label": `Run ${n + 1}`, onclick(e) { S.pick[c.name + s] = n; e.target.closest(".in").replaceWith(inside(c)); } }, String(n + 1)))) : "");
  };
  return el("div", { class: "in" }, el("p", {}, el("b", {}, "The user writes: "), c.input, el("button", { type: "button", onclick() { edit(c); } }, "Change this test")), side("a"), side("b"));
}

$("run").onclick = async () => {
  if (S.stop) { S.stop.abort(); return; }
  $("error").textContent = "";
  const stop = (S.stop = new AbortController()), slow = matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 130;
  Object.assign(S, { results: [], done: null, pick: {}, runs: Number($("runs").value) }); S.open.clear(); rows(); $("score").hidden = $("why").hidden = true;
  $("run").firstChild.textContent = "Stop"; gate("busy", "Both versions are answering", "Every tile is one answer. Green is right, red is wrong.");
  const tools = toolsOf(S.suite), make = (p) => (S.model ? modelAgent(S.model, p, tools) : demoAgent(p, { slow })), all = S.suite.cases.length * S.runs * 2;
  try {
    for await (const r of runAll(S.suite, { a: make($("pa").value), b: make($("pb").value) }, { runs: S.runs, parallel: S.model ? 4 : 5, judge: S.model, signal: stop.signal })) {
      if (stop.signal.aborted) throw new DOMException("", "AbortError");
      S.results.push(r); $("run").style.setProperty("--p", S.results.length / all);
      const t = document.querySelector(`[data-name="${CSS.escape(r.name)}"] [data-t="${r.side}${r.run}"]`); if (t) fill(t, r.result.ok);
    }
    S.done = compare(S.suite, S.results); finish();
  } catch (e) { stop.abort(); S.results = []; S.done = null; rows(); gate("wait", "The gate stays closed", "The tests did not finish."); if (e.name !== "AbortError") $("error").textContent = e.message; }
  S.stop = null; $("run").firstChild.textContent = "Run the tests"; $("run").style.setProperty("--p", 0);
};
function finish() {
  const d = S.done, pc = (x) => `${Math.round((x.ok / x.n) * 100)}%`, broken = d.rows.filter((r) => r.change === "broken").length, fixed = d.rows.filter((r) => r.change === "fixed").length;
  d.open ? gate("open", "The new version may go out", fixed ? `Nothing got worse, and ${fixed} test${fixed > 1 ? "s" : ""} got better.` : "Nothing got worse.") : gate("shut", "Do not ship this version", d.b.ok >= d.a.ok && broken ? `The average got better, but ${broken} test${broken > 1 ? "s" : ""} broke.` : `${d.why.length} test${d.why.length > 1 ? "s" : ""} hold${d.why.length > 1 ? "" : "s"} it back.`);
  $("score").replaceChildren(el("span", {}, "Old ", el("b", { class: "x" }, pc(d.a))), el("span", {}, "New ", el("b", { class: "y" }, pc(d.b))), S.model ? el("span", {}, `${(d.a.ms / 1000).toFixed(1)} s and ${(d.b.ms / 1000).toFixed(1)} s per answer`) : "", el("span", {}, `${d.a.tokens} and ${d.b.tokens} tokens per answer`)); $("score").hidden = false;
  $("why").hidden = d.open; $("why").replaceChildren(el("b", {}, "What stops the new version"), el("ul", {}, d.why.map((w) => el("li", {}, w))));
  rows();
}

// ---- tests ----
let now = null;
function checkRow(e = { type: "contains", value: "" }) {
  const v = el("input", { value: e.value, "aria-label": "Value" }), t = el("select", { "aria-label": "Check", onchange() { v.placeholder = CHECKS[t.value].hint; } }, Object.entries(CHECKS).map(([k, c]) => el("option", { value: k, selected: k === e.type }, c.label)));
  v.placeholder = CHECKS[e.type].hint; const r = el("div", { class: "chk" }, t, v, el("button", { type: "button", "aria-label": "Remove this check", onclick() { r.remove(); } }, "×")); return r;
}
function edit(c) { now = c; $("edith").textContent = c ? "Change the test" : "Add a test"; $("ename").value = c?.name || ""; $("einput").value = c?.input || ""; $("emust").checked = Boolean(c?.must); $("edel").hidden = !c || S.suite.cases.length < 2; $("eerr").textContent = ""; $("echecks").replaceChildren(...(c?.expect || [undefined]).map((e) => checkRow(e))); $("edit").showModal(); }
$("add").onclick = () => edit(null); $("echeck").onclick = () => $("echecks").append(checkRow());
$("eok").onclick = () => {
  const n = { name: $("ename").value.trim(), input: $("einput").value.trim(), must: $("emust").checked, expect: [...document.querySelectorAll(".chk")].map((r) => ({ type: r.children[0].value, value: r.children[1].value })) };
  const cases = now ? S.suite.cases.map((c) => (c === now ? n : c)) : [...S.suite.cases, n];
  try { S.suite = readSuite({ ...S.suite, cases }); } catch (e) { $("eerr").textContent = e.message.replace(/^Case \d+( \(.*?\))?:? ?/, "").replace(/^\w/, (x) => x.toUpperCase()); return; }
  $("edit").close(); S.open.clear(); stale(); rows(); if (!now) $("rows").lastElementChild.scrollIntoView({ block: "center" });
};
$("edel").onclick = () => { S.suite.cases = S.suite.cases.filter((c) => c !== now); $("edit").close(); stale(); rows(); };
$("load").onclick = () => $("file").click();
$("file").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { const t = await f.text(); S.suite = readSuite(t); const d = JSON.parse(t); if (d.old) $("pa").value = d.old; if (d.new) $("pb").value = d.new; $("error").textContent = ""; S.open.clear(); showDiff(); stale(); rows(); } catch (x) { $("error").textContent = x instanceof SuiteError ? x.message : "This file could not be read."; } };
$("save").onclick = () => { const url = URL.createObjectURL(new Blob([JSON.stringify({ ...S.suite, old: $("pa").value, new: $("pb").value }, null, 2)], { type: "application/json" })); el("a", { href: url, download: "agent-tests.json" }).click(); setTimeout(() => URL.revokeObjectURL(url), 3000); };

// ---- model ----
for (const [k, p] of Object.entries(PRESETS)) $("preset").append(el("option", { value: k }, p.label));
const typed = () => ({ base: $("base").value.trim(), model: $("mname").value.trim(), key: $("key").value.trim() });
$("preset").onchange = () => { const p = PRESETS[$("preset").value]; $("model").hidden = $("try").hidden = !p; $("tryout").textContent = ""; if (p) { $("base").value = p.base; $("mname").value = p.model; $("keyrow").hidden = !p.key; $("key").value = ""; } };
$("who").onclick = () => { $("tryout").textContent = ""; $("settings").showModal(); };
$("try").onclick = async () => { $("tryout").textContent = "Asking the model"; try { await chat(typed(), [{ role: "user", content: "Answer with the word ready." }]); $("tryout").textContent = "It works"; } catch (e) { $("tryout").textContent = e.message; } };
$("settings").onclose = () => { if ($("settings").returnValue !== "ok") return; S.model = $("preset").value ? typed() : null; $("who").querySelector("b").textContent = S.model ? S.model.model || "model" : "practice agent"; stale(); };
showDiff(); rows();
