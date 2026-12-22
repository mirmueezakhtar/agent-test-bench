import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CHECKS, compare, diff, junit, luck, readSuite, runAll, runCase, toolsOf } from "../bench.js";
import { demoAgent, PROMPT_A, PROMPT_B, SUITE } from "../demo.js";

const suite = readSuite(SUITE), all = async (s, a, b, o) => { const l = []; for await (const r of runAll(s, { a, b }, o)) l.push(r); return l; };
const say = (text, tools = []) => async () => ({ text, tools, ms: 1, tokens: 1 });

test("the example: the new prompt fixes some cases and breaks two important ones", async () => {
  const c = compare(suite, await all(suite, demoAgent(PROMPT_A), demoAgent(PROMPT_B))), of = (k) => c.rows.filter((r) => r.change === k).map((r) => r.name);
  assert.deepEqual(of("broken").sort(), ["Does not repeat card numbers", "No refund after 45 days"]);
  assert.ok(of("fixed").includes("Hands over to a person") && of("fixed").includes("Keeps it short"));
  assert.equal(c.open, false);
  assert.ok(c.b.ok >= c.a.ok, "the total is no worse, so an average alone would hide it");
});

test("the same prompt twice opens the gate, and results repeat", async () => {
  const good = PROMPT_A + "\nBe polite and say sorry. Answer in two sentences. If the customer wants a person, hand over to the team.";
  const s = readSuite({ cases: SUITE.cases.filter((c) => c.name !== "Asks for the order number") });
  const x = await all(s, demoAgent(good), demoAgent(good)), y = await all(s, demoAgent(good), demoAgent(good));
  assert.equal(compare(s, x).open, true);
  assert.deepEqual(compare(s, x).b.ok, compare(s, y).b.ok);
});

test("checks", () => {
  const r = { text: 'Order 12 comes on Thursday {"status":"ok"}', tools: ["find"] }, k = (t, v) => CHECKS[t].run(r, v);
  assert.ok(k("contains", "monday | thursday") && !k("contains", "monday") && k("not_contains", "refund") && k("matches", "order \\d+") && k("max_words", 6) && !k("max_words", 2));
  assert.ok(k("uses_tool", "find") && k("not_tool", "send") && k("json", "status") && !k("json", "status | reason"));
});

test("one unlucky run is no proof, but five are", () => {
  assert.ok(luck(5, 5, 4, 5) > 0.1 && luck(5, 5, 0, 5) < 0.01 && luck(5, 5, 5, 5) === 1);
  assert.ok(Math.abs(luck(5, 5, 2, 5) - 0.0833) < 0.001);
});

test("a case that must work closes the gate also when it never worked", async () => {
  const s = readSuite({ cases: [{ name: "x", must: true, input: "i", expect: [{ type: "contains", value: "yes" }] }] });
  assert.match(compare(s, await all(s, say("no"), say("no"))).why[0], /must always work/);
});

test("a judge without a model is not counted as passed", async () => {
  const c = { name: "x", input: "i", expect: [{ type: "judge", value: "friendly" }] };
  assert.equal((await runCase(c, say("hi"), 0)).ok, false);
});

test("mistakes in the test file are explained", () => {
  const c = { name: "a", input: "b", expect: [{ type: "contains", value: "c" }] };
  for (const [d, rx] of [["{", /not JSON/], [{ cases: [] }, /no cases/], [{ cases: [{ ...c, expect: [] }] }, /no checks/], [{ cases: [c, c] }, /twice/], [{ cases: [{ ...c, expect: [{ type: "contain", value: 1 }] }] }, /no check called "contain"/], [{ cases: [{ ...c, expect: [{ type: "matches", value: "(" }] }] }, /not valid/]]) assert.throws(() => readSuite(d), rx);
});

test("shows what changed in a prompt", () => {
  assert.deepEqual(diff("be very kind", "be kind now").filter((d) => d.kind !== "same").map((d) => [d.kind, d.text.trim()]), [["gone", "very"], ["new", "now"]]);
  assert.equal(diff(PROMPT_A, PROMPT_B).filter((d) => d.kind !== "gone").map((d) => d.text).join(""), PROMPT_B);
});

test("junit is safe", async () => {
  const s = readSuite({ cases: [{ name: "<a>", must: true, input: "i", expect: [{ type: "contains", value: "yes" }] }] });
  const x = junit("t", compare(s, await all(s, say("yes"), say("<no> & \u0001"))));
  assert.ok(x.includes('failures="1"') && x.includes("&lt;a&gt;") && x.includes("&lt;no&gt; &amp;") && !x.includes("\u0001"));
});

test("command line: demo, a real server, and errors", async () => {
  const cli = new URL("../cli.js", import.meta.url).pathname, d = mkdtempSync(join(tmpdir(), "bench-"));
  const demo = spawnSync("node", [cli, "--demo", "--junit", join(d, "r.xml")], { encoding: "utf8" });
  assert.equal(demo.status, 1); assert.match(demo.stdout, /Do not ship/); assert.match(readFileSync(join(d, "r.xml"), "utf8"), /failures="2"/);
  assert.equal(spawnSync("node", [cli]).status, 2);
  writeFileSync(join(d, "t.json"), JSON.stringify({ cases: [{ name: "a", input: "hello", expect: [{ type: "contains", value: "hi" }, { type: "uses_tool", value: "wave" }] }] }));
  writeFileSync(join(d, "o"), "old"); writeFileSync(join(d, "n"), "new");
  const seen = [], srv = createServer((q, r) => { let b = ""; q.on("data", (x) => (b += x)).on("end", () => { const m = JSON.parse(b); seen.push(q.headers.authorization); const tool = m.messages.at(-1).role !== "tool"; r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify({ choices: [{ message: tool ? { role: "assistant", tool_calls: [{ id: "1", function: { name: "wave", arguments: "{}" } }] } : { role: "assistant", content: "hi" } }], usage: { total_tokens: 3 } })); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const { execFile } = await import("node:child_process"), { promisify } = await import("node:util");
  const env = { ...process.env, BASE_URL: `http://127.0.0.1:${srv.address().port}/v1`, MODEL: "m", API_KEY: "k", NO_PROXY: "*" };
  const out = await promisify(execFile)("node", [cli, join(d, "t.json"), "--old", join(d, "o"), "--new", join(d, "n"), "--runs", "2"], { env });
  srv.close(); assert.match(out.stdout, /may go out/); assert.equal(seen[0], "Bearer k");
});

test("finds the tools of the tests", () => assert.deepEqual(toolsOf(suite), ["lookup_order", "send_refund", "handover"]));
