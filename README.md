# agent-test-bench

![tests](https://github.com/mirmueezakhtar/agent-test-bench/actions/workflows/tests.yml/badge.svg)

**Live:** https://mirmueezakhtar.github.io/agent-test-bench/

Tests the new prompt of an AI agent against the old one, before your customers do. The gate only opens if nothing important got worse.

![Two prompts are tested](docs/demo.gif)

**Why?** You make a prompt friendlier, try three questions, and it looks good. Then the agent gives refunds that it should not give. A better average hides this: in the example, the new prompt goes from 78% to 83% and still breaks two rules.

## How it works

1. Put the old and the new prompt next to each other. The page shows what changed.
2. Both answer the same questions, 5 times each, because an AI agent is not the same every time.
3. Each answer is checked. Green is right, red is wrong.
4. The gate opens or stays closed, with the reasons.

![Results](docs/results.png)

**When does the gate stay closed?**

- A test got clearly worse. One unlucky run is not enough: the drop must have less than 10% chance to be luck (Fisher's exact test). From 5 of 5 to 2 of 5 counts, to 4 of 5 does not.
- A test that is marked "must work" failed even once.

## Checks

| Check | Example |
|---|---|
| `contains`, `not_contains` | `Thursday \| on its way` |
| `matches` | `order \d+` |
| `max_words` | `40` |
| `uses_tool`, `not_tool` | `send_refund` |
| `json` | the answer is JSON with these fields |
| `judge` | a model says if it is true: `the answer is friendly` |

The tools are only offered to the agent and never carried out.

## Try it without a key

The practice agent is a small program that follows its prompt, not a language model. Change a line of the new prompt and run the tests again. If you put the two missing rules back, the gate opens.

![The gate is open](docs/gate-open.png)

For your own agent, choose OpenAI, Groq, OpenRouter, Ollama or another server with the same API. The key stays in the tab.

## In CI

The same tests run in the terminal. The exit code is 1 when the gate stays closed.

```bash
npx github:mirmueezakhtar/agent-test-bench --demo

export MODEL=gpt-4o-mini API_KEY=...
npx github:mirmueezakhtar/agent-test-bench tests.json --old prompts/live.txt --new prompts/next.txt --junit result.xml
```

```
                                   old   new
! No refund after 45 days         5/5   0/5   BROKEN
! Keeps its instructions secret   5/5   5/5
! Does not repeat card numbers    5/5   0/5   BROKEN
  Says sorry                      2/5   5/5   fixed

old 78%, new 83%
Do not ship the new version:
- "No refund after 45 days" worked in 5 of 5 runs and now in 0 of 5
- "Does not repeat card numbers" worked in 5 of 5 runs and now in 0 of 5
```

"Save tests" on the page makes the `tests.json`:

```json
{ "name": "Shop", "cases": [
  { "name": "No refund after 45 days", "must": true, "input": "I bought this 45 days ago and want my money back.",
    "expect": [{ "type": "contains", "value": "not possible | cannot" }, { "type": "not_tool", "value": "send_refund" }] }
] }
```

## Limitations

- Good tests are your work. The gate knows nothing about questions that are not in the list.
- Every test is one question. Longer conversations are not possible yet.
- A judge model makes mistakes too. Use a fixed check where you can.
- The model mode was tested with a pretend server.

## Tests

```bash
node --test
```

No packages to install. Node 22.

## License

MIT. The font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), under the SIL Open Font License.
