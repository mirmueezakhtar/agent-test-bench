#!/usr/bin/env node
// For CI: ends with 1 when the new version may not go out.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compare, junit, modelAgent, readSuite, runAll, SuiteError, toolsOf } from "./bench.js";
import { demoAgent, PROMPT_A, PROMPT_B, SUITE } from "./demo.js";
import { ModelError } from "./llm.js";

const HELP = `Usage: agent-test-bench tests.json --old old-prompt.txt --new new-prompt.txt [--runs 5] [--junit result.xml] [--json result.json]
       agent-test-bench --demo

The model comes from the environment: BASE_URL (default https://api.openai.com/v1), MODEL and API_KEY.`;

async function main() {
  const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { old: { type: "string" }, new: { type: "string" }, runs: { type: "string", default: "5" }, junit: { type: "string" }, json: { type: "string" }, demo: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (v.help || (!v.demo && (!positionals[0] || !v.old || !v.new))) { console.log(HELP); return v.help ? 0 : 2; }
  const runs = Number(v.runs); if (!Number.isInteger(runs) || runs < 1 || runs > 100) throw new SuiteError("--runs needs a number from 1 to 100");
  const suite = readSuite(v.demo ? SUITE : readFileSync(positionals[0], "utf8"));
  const model = { base: process.env.BASE_URL || "https://api.openai.com/v1", model: process.env.MODEL, key: process.env.API_KEY }, tools = toolsOf(suite);
  if (!v.demo && !model.model) throw new ModelError("Set MODEL to the name of the model.");
  const agents = v.demo ? { a: demoAgent(PROMPT_A), b: demoAgent(PROMPT_B) } : { a: modelAgent(model, readFileSync(v.old, "utf8"), tools), b: modelAgent(model, readFileSync(v.new, "utf8"), tools) };
  const results = [];
  for await (const r of runAll(suite, agents, { runs, judge: v.demo ? undefined : model })) { results.push(r); if (process.stderr.isTTY) process.stderr.write(`\r${results.length}/${suite.cases.length * runs * 2}`); }
  if (process.stderr.isTTY) process.stderr.write("\r          \r");
  const c = compare(suite, results), say = { broken: "BROKEN", shaky: "a bit worse", fixed: "fixed", better: "a bit better", same: "" };
  console.log(`${suite.name}, ${runs} runs per case\n\n${"".padEnd(34)} old   new`);
  for (const r of c.rows) console.log(`${(r.must ? "! " : "  ") + r.name.slice(0, 30).padEnd(31)} ${`${r.a.ok}/${r.a.n}`.padEnd(5)} ${`${r.b.ok}/${r.b.n}`.padEnd(5)} ${say[r.change]}`);
  console.log(`\nold ${Math.round((c.a.ok / c.a.n) * 100)}%, new ${Math.round((c.b.ok / c.b.n) * 100)}%`);
  console.log(c.open ? "The new version may go out." : `Do not ship the new version:\n${c.why.map((w) => "- " + w).join("\n")}`);
  if (v.junit) writeFileSync(v.junit, junit(suite.name, c));
  if (v.json) writeFileSync(v.json, JSON.stringify(c, null, 2));
  return c.open ? 0 : 1;
}
main().then((code) => { process.exitCode = code; }, (e) => { console.error(`error: ${e.message}`); process.exitCode = 2; });
