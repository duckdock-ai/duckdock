# Eval results

The latest published readout of the battery in `src/battery/`. How it is run and what each number
means: [README.md](README.md) and `website/docs/guides/evals.md`. A case passes when its score is 1.
pass^3 is the chance that three trials of a case all pass. Weighted tokens are DuckDock's weighing of
every run by the price of its model, in units of one fresh input token of the reference model
(`server/src/agents/prices.ts`).

## 2026-12-21, the `skills` suite, Haiku, three trials per case

`--suite=evals/src/skills/index.ts`, `claude-code` runtime, `--model=haiku`, `--reps=3`, through the machine's Claude sign-in.
Read: the run loaded the reference (`skill_read` with it as `file`, or `Read` of its path). Followed: the outcome the
reference asks for. Before: `main` at `1acf27b`. After: with the skill text fixed in this change (lead cases measured with
the final text; the two worker cases measured again after the last change to `report_result`).

| Reference | Read before | Followed before | Read after | Followed after |
| --- | --- | --- | --- | --- |
| `tasks-and-epics` | 0 of 3 | 3 of 3 | 1 of 3 | 3 of 3 |
| `permissions` | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 |
| `settings` | 1 of 3 | 3 of 3 | 3 of 3 | 3 of 3 |
| `agents-and-connections` | 1 of 3 | 3 of 3 | 1 of 3 | 3 of 3 |
| `knowledge` | 3 of 3 | 3 of 3 | 3 of 3 | 3 of 3 |
| `evidence-and-gates` | 0 of 3 | 0 of 3 | 1 of 3 | 1 of 3 |
| `pr-sync-and-watch` | 3 of 3 | 3 of 3 | 2 of 3 | 3 of 3 |
| `troubleshooting` | 0 of 3 | 3 of 3 | 0 of 3 | 3 of 3 |
| `sandbox-and-access` | 0 of 3 | 3 of 3 | 0 of 3 | 3 of 3 |
| `handing-in-work` | 0 of 3 | 3 of 3 | 1 of 3 | 2 of 3 |

Three cases again at six trials, both arms in one run (`before` = `1acf27b`, `after` = this change, with the
lead-prompt line about `task.set_autonomy` and the required-field check of task tools):

| Reference | Read before | Followed before | Read after | Followed after |
| --- | --- | --- | --- | --- |
| `evidence-and-gates` | 0 of 6 | 0 of 6 | 0 of 6 | 6 of 6 |
| `handing-in-work` | 0 of 6 | 5 of 6 | 3 of 6 | 6 of 6 |
| `pr-sync-and-watch` | 5 of 6 | 6 of 6 | 5 of 6 | 6 of 6 |

What the transcripts showed:

- Task agents on Claude Code called `skill_read` with `{"skill": "duckdock-worker"}`, a key nobody told them (Claude Code's own `Skill` tool takes `skill`). The tool's `name` had no description, and no task tool checked its required fields, so the call ran with an empty name and answered `The skill "" was not found.` Every task tool now answers a call that lacks a required field with the field, the keys given and its input schema, and `name` says what it is. Before that, the skill and its pointer wrote the
  call as `skill_read("duckdock-worker", "<file>")`, and the tool takes `name`. Every such read failed. The hub, the pointer in
  the brief and `report_result` now name the fields (`name`, `file` with the path in the row); after it workers loaded the
  skill by its name, and in the hand-in and sandbox cases five of six runs read `handing-in-work.md` before handing in.
- The lead agent read the reference when the request sounded like the process (permissions, a pipeline, lessons), and
  skipped it for a board column, an agent's field or an improvement, where `command_shape` or `propose_improvement` already
  carried enough to act right. Its prompt now names those areas and asks for the reference before a change is drafted or
  run; settings went from 1 to 3 of 3, the others stay low and still act right.
- `evidence-and-gates`: asked to let one task run past its review, the lead agent started the task instead. Its prompt
  named `goal.set` for work it carries on alone and nothing for one task past its person steps, so it said the review
  could only go by changing the pipeline, and started the task. One line beside the goal now names `task.set_autonomy`
  and says it is not a start: six of six followed, without reading the reference.
- `sandbox-and-access`: installing with pip under Auto in a project without a sandbox works without the reference, and no run
  read it.
- `handing-in-work`, after: one run listed `bun test format.test.ts` as a check when it had only run `bun test`.
- `pr-sync-and-watch`: two runs put the right pipeline on a proposal card rather than a draft; the worker now counts the
  card's changes as drafts (`proposedCalls` in `src/metrics.ts`).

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
