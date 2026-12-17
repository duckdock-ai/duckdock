---
title: Measuring pipelines with evals
sidebar_label: Measure with evals
description: Run real tasks through DuckDock on each runtime, grade the outcome by a program and compare pass rates, cost and time.
---

# Measuring pipelines with evals

An eval runs a real task through a fresh, isolated DuckDock and grades the result with a program. It is how
a change to a pipeline, an agent prompt, a skill or a runtime is judged: by numbers before and after, not
by impression. DuckDock measures itself this way. The same tools measure your own pipelines on your own
repository.

The evals live in the `evals/` folder of the DuckDock repository. The latest numbers for DuckDock itself are
in [evals/RESULTS.md](https://github.com/duckdock-ai/duckdock/blob/main/evals/RESULTS.md).

## What a run measures

Each cell is one task on one runtime, repeated *k* times. Every cell starts its own DuckDock with its own
data folder and ports and a fresh copy of the repository, then plays the person: it accepts work that
waits at a person step, answers questions with "decide yourself" and starts a task the lead agent left in
the backlog. When the work ends, a grader scores a fresh checkout from 0 to 1.

The readout gives, per runtime and per case:

| Number | Meaning |
| --- | --- |
| pass@1 | The share of trials that pass. A trial passes when its score reaches the pass mark, 1 by default. |
| pass^k | The chance that *k* trials of a case all pass. It shows whether the work is reliable, not only possible. |
| weighted tokens per case | DuckDock's own weighing of every run by the price of its model, in units of one fresh input token of the reference model. |
| wall s per case | Seconds from the request to the end of the work. |

## Runtimes

`--runtimes` picks the runtimes the task agents run on. Each runtime runs the same cases:

- `duckdock`: DuckDock's own runtime. It calls the model API directly, so it needs an Anthropic API key in
  `EVAL_ANTHROPIC_API_KEY`. Without the key this runtime is skipped, and the readout says so.
- `claude-code`: Claude Code. It uses `EVAL_ANTHROPIC_API_KEY` when the key is set. Otherwise it uses the
  Claude Code login of the machine.
- `codex`: Codex. It needs the `codex` CLI to be installed and signed in. Without it this runtime is
  skipped, and the readout says so.
- `openai-compatible`: DuckDock's own runtime on an OpenAI-compatible server: an API or a local model
  server such as Ollama. Give its address in `--base-url` (for Ollama, `http://localhost:11434/v1`) and
  a model id it serves in `--model`. When the server needs a key, it is read from `EVAL_OPENAI_API_KEY`.
  Without `--base-url` and `--model` this runtime is skipped.

The lead agent runs on the runtime under test too. `--model` sets the model of the task agents and of the
lead agent; on `codex` they keep the default model of that runtime.

## Run the DuckDock battery

From a DuckDock checkout:

```sh
bun install
bun run eval:graders
bun run eval:battery --arms=main=. --runtimes=duckdock,claude-code --model=haiku --reps=3 \
  --out=evals/results/$(date +%F)-haiku
bun run eval:report evals/results/<date>-haiku
```

`eval:graders` first checks that every grader is right: an untouched tree scores at most 0.5, and the
reference solution scores exactly 1. `--tasks=id,id` runs a few cases only. `--k=` and `--pass=` change
pass^k and the pass mark in the readout.

To compare two versions, give two arms: `--arms=a=/path/to/before,b=/path/to/after`.

## Evaluate your own pipelines

Write a suite: a TypeScript file that exports `suite`, a list of tasks. Each task names your repository,
the request and a grader:

```ts
import { MINUTE_MS, type BatteryTask } from '/path/to/duckdock/evals/src/battery/types.ts';
import { runTest, tally } from '/path/to/duckdock/evals/src/lib/grade.ts';

const release: BatteryTask = {
  id: 'fix-date-parsing',
  about: 'A failing date test is fixed through our Release pipeline',
  entry: { kind: 'task', title: 'Dates before 1970 parse wrong', description: 'test/date.test.ts fails. Fix it.', pipeline: 'Release' },
  source: { repo: '/path/to/your/repo', commit: '<commit with the bug>' },
  fixture: [],
  checkCommand: 'bun test',
  prepareCommand: 'bun install --frozen-lockfile',
  knowledge: [],
  pipelines: [],
  routeOnly: false,
  timeoutMs: 30 * MINUTE_MS,
  reference: { edits: [{ file: 'src/date.ts', from: 'buggy line', to: 'fixed line' }], context: { delivered: true } },
  async grade(context) {
    const score = tally();
    const tests = await runTest(context.checkout, 'test/date.test.ts', '');
    score.check(0.7, tests.ok, 'the date tests pass');
    score.check(0.3, context.delivered, 'merged into the base branch');
    return score.grade();
  },
};

export const suite = [release];
```

- `source` is your repository at a fixed commit, or `{ files: { … } }` for a small repository written out in full.
- `fixture` plants edits on top of that commit, for example a bug to fix.
- `pipelines` seeds pipelines into the fresh DuckDock, and `knowledge` seeds knowledge pages. Leave them
  empty to use what the request picks.
- `entry` is a task (with `pipeline` to send it through one by name) or a message to the lead agent
  (`{ kind: 'chat', text }`).
- The grader gets the checkout, the changed files, whether the work was merged, the route, the answer,
  and how often each tool was called.

Check the grader, then run the suite:

```sh
bun run eval:graders --suite=/path/to/my-suite.ts
bun run eval:battery --suite=/path/to/my-suite.ts --arms=main=. --runtimes=claude-code --reps=3 \
  --out=evals/results/$(date +%F)-mine
bun run eval:report evals/results/<date>-mine
```

Grade the result, not the path: check what was produced (tests, files, the answer), and keep the grader
hard to satisfy by accident. Read the transcripts of a few trials (`*.transcript.json` next to each
record) before you trust a number.

## Without model keys

To try the tools without spend, run the small example suite against a scripted model on this machine:

```sh
bun run eval:battery --suite=evals/src/mechanics/index.ts --scripted --runtimes=duckdock --arms=main=. \
  --reps=2 --out=/tmp/evals-try
```

The scripted model reads a file, edits it and runs the tests through DuckDock's own runtime. The
pipeline checks the work, waits for a person and merges. This shows the suite format and the readout. It
says nothing about how good a model or a pipeline is. Pass `--scripted` with your own suite to try it the
same way. Every task in the suite then needs a `script`, the turns the model plays.

## Real-model runs in GitHub Actions

The `evals` workflow runs the battery only when a person starts it from the Actions tab, never on a schedule or a pull request. By default it runs on Haiku with three
trials per case. It reads the key from the repository secret `EVAL_ANTHROPIC_API_KEY`. Without the secret,
the workflow ends at once with a notice and spends nothing. The readout is shown in the run summary, and
the records are kept as an artifact for 30 days.
