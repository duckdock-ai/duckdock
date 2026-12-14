# Eval results

The latest published readout of the battery in `src/battery/`. How it is run and what each number
means: [README.md](README.md) and `website/docs/guides/evals.md`. A case passes when its score is 1.
pass^3 is the chance that three trials of a case all pass. Weighted tokens are DuckDock's weighing of
every run by the price of its model, in units of one fresh input token of the reference model
(`server/src/agents/prices.ts`).

## 2026-12-14, Haiku, three trials per case

DuckDock at `0656b63` with the eval changes of this folder, the fixture pinned at `0656b63`. Six cases,
`--model=haiku` for the task agents, the lead agent and the doubter, `--reps=3`, `--parallel=2`.

### Per runtime

| Runtime | Cases | Trials | Mean score | pass@1 | pass^3 | Weighted tokens per case | Wall s per case |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `claude-code` | 6 | 18 | 0.833 | 0.61 | 0.33 | 8.4 k | 858 |
| `duckdock` | not run: no API key on the machine that ran it (`EVAL_ANTHROPIC_API_KEY`) | | | | | | |
| `codex` | not run: the Codex CLI is not installed on the machine that ran it | | | | | | |

### Per case, `claude-code`

| Case | Passed | pass@1 | pass^3 | Mean score | Weighted tokens | Wall s | Outcomes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `bugfix-cron-weekday` | 2 of 3 | 0.67 | 0.00 | 0.77 | 12.9 k | 1185 | done ×1, blocked ×2 |
| `feature-cron-shortcuts` | 3 of 3 | 1.00 | 1.00 | 1.00 | 18.5 k | 1315 | done ×3 |
| `refactor-web-address` | 3 of 3 | 1.00 | 1.00 | 1.00 | 8.0 k | 1508 | done ×3 |
| `trivial-typo` | 2 of 3 | 0.67 | 0.00 | 0.93 | 8.2 k | 1105 | done ×2, timeout ×1 |
| `lead-routing` | 1 of 3 | 0.33 | 0.00 | 0.60 | 1.6 k | 19 | routed ×3 |
| `research-rework-outcomes` | 0 of 3 | 0.00 | 0.00 | 0.70 | 1.2 k | 20 | no task ×3 |

What the failures were, from the grader notes and the transcripts:

- `research-rework-outcomes`: in all three trials the lead agent answered the question itself, correctly,
  and did not start a task on the `Research` pipeline.
- `lead-routing`: in two trials the lead agent gave the task straight to the `Coder` agent, and its stated
  reason named the `Interface polish` pipeline it then did not use.
- `bugfix-cron-weekday`: one trial changed the failing test together with the code, and the task ended
  blocked. Another trial fixed the code, but its task was also blocked after the fix.
- `trivial-typo`: one trial fixed the typo by the short route but was not merged before the timeout.

### Use

18 trials, 53 runs, all on `claude-code`. The task agents took 532 turns. Tokens: 28.97 M input, of which
27.45 M were cache reads and 1.52 M cache writes, and 0.20 M output. That is 151 k weighted tokens in
all, about $0.60 at the prices of the model catalog. Wall time was 4.3 hours of cell time, run two at a
time.

### Running the missing runtimes

DuckDock's own runtime needs an Anthropic API key:

```sh
EVAL_ANTHROPIC_API_KEY=<key> bun run eval:battery --arms=main=. --runtimes=duckdock --model=haiku --reps=3 \
  --parallel=2 --out=evals/results/$(date +%F)-haiku-duckdock
bun run eval:report evals/results/<date>-haiku-duckdock
```

Codex runs once the `codex` CLI is installed and signed in, with `--runtimes=codex`.
