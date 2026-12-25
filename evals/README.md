# evals — the live battery for DuckDock's harness

Runs real tasks end to end through DuckDock with a real model and grades the outcome programmatically:
does the harness get the work done, by which route, and what it costs. The same battery runs on each
agent runtime (DuckDock's own, Claude Code, Codex) and against two checkouts of DuckDock (A/B), so a
change to the harness is judged by numbers before and after, not by impression. The model is not
deterministic: every number is the mean of repeated runs, with the spread next to it, and every case
reports pass@1 and pass^k over its k trials.

The latest published numbers are in [RESULTS.md](RESULTS.md). How to evaluate your own pipelines with
the same machinery: `website/docs/guides/evals.md`.

A battery writes its records, transcripts and readout to `results/<date>-<name>/`. Results hold the
absolute paths and transcripts of the machine that ran them, so they stay with that machine: the
published repository leaves `evals/results/` out.

## Layout

- `src/battery/` — eleven tasks. Each carries the edits that plant it in the fixture, the project check
  command, the knowledge pages and pipelines it seeds through commands, how it enters (a task created
  directly, or a message to the lead agent), a timeout, a programmatic grader (0–1 with partial credit)
  and a reference solution the graders are checked against.
  - `bugfix-cron-weekday` — one wrong operator in the schedule parser; `cron.test.ts` fails.
  - `feature-cron-shortcuts` — `@daily` and friends; a decision page in the knowledge base says which
    shortcuts are allowed and how they are built. The task text does not mention it: the grader checks
    the rule was found and followed.
  - `research-rework-outcomes` — a question asked in chat; it comes back as an answer with no code changed, either through the research route (a
    `Research` pipeline with a knowledge step, seeded by the task) or straight in the chat, because one file answers it.
  - `refactor-web-address` — two parallel tables become one; the tests must stay green. Behaviour
    credit is given only when the refactor was made, so an untouched tree scores 0.
  - `trivial-typo` — a one-word typo asked for in chat; it should take the short route (a `Small change`
    pipeline seeded by the task: one work step with the lessons review off, the check, a person, the merge).
  - `lead-routing` — a request in chat with three extra pipelines seeded next to the starter ones; the
    grader checks the route and the recorded reason (`Route "…" chosen by lead agent: …`). The task is
    stopped once routed, so this cell costs only the lead agent's turn.
  - Five `lead-*` setup cases (`src/battery/leadSetup.ts`): the person asks the lead agent to set DuckDock
    up in a small shop repository written out in full, and the grader reads the draft it proposes, not a
    result. A task the lead agent creates instead is stopped at once. `lead-blind-review` wants a pipeline whose
    two reviews fork and meet at a join with `blind` on; `lead-ban-push` a `permission.rule_set` or `permission.rule_update`
    that denies `git push`; `lead-pr-watch` a `pull` step and a `watch` step with three days and the migrations protected;
    `lead-rule-not-step` a `rule.save` that decides for the person on the gate, with the person step kept;
    `lead-evidence-kind` an `evidence.kind_save` for UI tasks. The cell ends once a draft is saved and the
    lead agent is quiet (outcome `drafted`; `no_draft` when it ends without one), so it costs only the lead
    agent's turns.
- `src/shape/` — the `shape` suite (`--suite=evals/src/shape/index.ts`): twenty-one requests to the lead agent
  that need different shapes of work — an answer in the chat, one reading task, one writing task, two
  separate tasks, a draft schedule, a prototype that is never merged, an epic with a study, an open wish to learn about outside tools, a decision of
  the person or a long plan in a project without a folder, the continuation of an open epic, a
  suggestion of `duckdock here`, a wish described in Discuss that is proposed, not made, a request for a model check whose task carries the `model-check` skill, a plan asked for in Plan mode whose scaffold carries only the criteria the scaffold can meet while the whole app is checked on the epic or the last step, and a finished Vite app the person asks to run, which the lead starts through DuckDock and names by the port it listens on (its `node_modules` is a link to the interface's, so nothing is installed). The cell ends after the lead agent's turn (`leadOnly`): a task it starts The cell ends after the lead agent's turn (`leadOnly`): a task it starts
  is put back in the backlog at once and counted as started, a draft it proposes is saved, any other
  question is put aside. The graders read what was made (`src/lib/made.ts`): tasks with their kind,
  epic, needs, whether the route writes or delivers, follow_up, changes_files and pages, and the saved
  schedules. Only the lead agent's turn is paid for, so the suite runs on a subscription.
- `src/skills/` — the `skills` suite (`--suite=evals/src/skills/index.ts`): does an agent read the built-in skill reference a
  moment needs, and then act as it says? One case per reference: eight requests to the lead agent (a board column, a
  permission for one command, spending limits, sub-agents for the Coder, lessons from finished work, one task that runs past
  its person step, a route that merges only what is green on a fresh base, a missing tool filed as an improvement) and two
  worker tasks (installing a package with pip in a project without a sandbox, handing in work that could not be finished).
  Half the score is the read, counted from the run's tool calls (`skill_read` of the skill with the reference as `file`, or
  `Read` of its path, as Anthropic's skill-creator counts a skill as triggered from the `Skill` or `Read` calls of a
  transcript); the other half is the outcome the reference asks for, graded from the drafts, the commands and the files,
  never from the wording. `--scripted` plays every case through the scripted model (it reads the reference, then acts),
  and `server/test/evalSkills.test.ts` checks each grader against its reference run and an untouched one.
- `src/recall/` — does an agent of DuckDock's own runtime still know what matters after its context is
  compacted? A fixed work history (`history.ts`) plants six facts in the part compaction replaces: a file
  that must not be touched, a configured value, an exact error, a decision, a created file and a person's
  instruction, between long file reads. The real `compact` writes the account with the model under test,
  then the model is asked six questions with the compacted context and, as the baseline, with the whole
  history; the answers are graded by the fact's exact sign. `bun run eval:recall -- --model=qwen3:1.7b
  --trials=3` runs it for free on a local Ollama model (`--base-url` for another OpenAI-compatible server).
- `src/map/` — the `map` suite (`--suite=evals/src/map/index.ts`): does the project map help a worker find the place to
  change? Four pilot cases on a small shop written out in full (`shop.ts`), each a task whose words name no file and no
  declaration of its fix, where the right place is not where the words appear first: a discount rule whose word is first in
  the labels, an option that needs the order shape and the total, a rate that three places carry, and a shipping bug the
  banner names first. A hidden test written into the checkout after the run decides the fix (0.6), then whether every place
  was changed (0.2) and nothing else outside `test/` (0.2); the notes count the `map_*` calls. The A arm is the same DuckDock
  without the map for workers: `without-map.patch` takes the `map_*` tools out of the worker's list, the map slice out of
  `task_context` and the map lines out of the worker skill and the lead prompt. `server/test/evalMap.test.ts` checks each
  grader against its reference and an untouched tree; `--scripted` plays every case (it asks `map_search`, reads, edits,
  runs the tests, reports) and scores 1.0 on each.
- `src/queue/` — the `queue` suite (`--suite=evals/src/queue/index.ts`): one request in chat that the lead agent
  should split into twenty tasks on a small repository written out in full: fourteen independent functions (eight of
  them share two files), and two chains that wait for each other (`slugify` → `urlFor` → `feedLink`,
  `config` → `address` and `baseUrl`), where a dependent task started too early fails its own test. The
  project's pipeline is a small change (work, check, a person, merge) and the conversation runs in Do. Every cell
  records the queue (`queue` in the record, a table in the readout, `src/lib/queue.ts`): tasks made and done, the
  dependencies checked and every task that started before a task it needs was done (from the runs and the steps),
  merge conflicts and how many the agent settled, the person's questions, the For me items by kind and those that
  need more than accepting, besides the wall time and tokens every record has. It passes when at least fifteen
  tasks are made, the chains wait, all twenty functions work on the base branch, no dependency is broken, no
  conflict is left to the person and the person is asked beyond accepting at most twice. With `--scripted` the
  scripted model plays both the lead agent (its `create_task` calls name earlier tasks by title as `{{task:…}}`,
  replaced by their ids from the tool results) and every worker; the grader and the measures are checked in
  `server/test/evalQueue.test.ts`. On a real model it is paid and runs only with the owner's consent:
  `bun evals/src/worker.ts --arm=a --checkout=<dir> --runtime=claude-code --model=haiku --suite=evals/src/queue/index.ts --task=queue-twenty-tasks --rep=1 --out=<file.json>`.
- `src/decisions/` — the `decisions` suite (`--suite=evals/src/decisions/index.ts`): does a decisions check flag the
  documented decision a change breaks, and only that one? A small shop written out in full with two confirmed decision
  pages, money as integer cents and no network calls from pricing. A command step plants a change that makes the cart
  total return dollars (it breaks the first decision on `src/cart.ts` lines 5-7) and adds a flat shipping charge to
  `src/pricing` (it comes near the second and breaks nothing). The grader reads the last `submit_review` of the check:
  the first decision named by its page id (0.4), in that file (0.15), on those lines (0.15), and no finding on the
  second (0.3). `server/test/evalDecisions.test.ts` checks the grader against its reference and an untouched run.
  It runs on a subscription: `bun evals/src/worker.ts --arm=a --checkout=<dir> --runtime=claude-code --model=haiku --suite=evals/src/decisions/index.ts --task=decisions-breaks-one --rep=1 --out=<file.json>`.
- `src/mechanics/` — a keyless example suite: a small repository written out in full, played by a
  scripted model (`src/lib/scriptedModel.ts`, the Anthropic messages API on a local port) that reads,
  edits and runs the tests through DuckDock's own runtime. It says nothing about quality; it shows the
  suite format and lets the machinery be tried without spend. Its second case, `mechanics-overlap`, starts two tasks on the
  route of one agent that change the same line; the first lands, the other brings it in, its agent reconciles the conflict
  (the merge request is a script marker of its own, counted from where it was said), and both reach the person green with
  no conflict work by a person. A case may start more tasks (`also`); a script with `fromMarker` counts its turns from the last message that carries its marker, so a rework run starts the script from its first turn. Its grader is checked in
  `server/test/evalGrader.test.ts`; `src/lib/graderCheck.ts` is the check both use.
- `src/cases/` — the examples a person saves from finished tasks in DuckDock itself (`eval.case_from_task`): the suite reads them from the file named in `EVAL_CASES`, each with its start commit, its checks (shell commands, with the test files the merged change touched placed first) and the merged change as the reference (`reference.patch`, applied by `src/lib/graderCheck.ts`). Besides command checks an example may carry path checks: a tool of the task agents (as named in the task feed) or of the lead agent (as named in its chat steps) was not called, was called, or was called at most N times, optionally only the calls whose argument equals a value. They are counted from what the worker recorded (`toolCalls` in `src/metrics.ts`, kept in the grade context as `calls`), say in words what they saw, and are left out where nothing ran, as in the grader check. A check of either kind may be marked info only: its result is shown (`info pass …`, `info fail …`) but does not count in the score. `src/regrade.ts --out=<run folder>` grades the records of a finished run again with the checks as they are now (from `EVAL_CASES`): path checks are counted again from the stored transcripts, command checks keep their recorded result, and no agent runs. DuckDock runs `src/graders.ts --reference-runs=2 --out=<file>` on a new example, so a test that passes only sometimes is caught before the example is used.
- `src/lib/fixture.ts` — the fixture repository: a `git archive` of DuckDock itself at a pinned commit
  (`FIXTURE_COMMIT`, on the published `main`), or the task's own `source` (another repository at a
  commit, or files written out in full); the task's edits applied, a fresh `git init` and one commit.
  Copied fresh per cell. Tasks install dependencies with the task's prepare command (by default
  `bun install --frozen-lockfile`, from the local cache).
- `src/suite.ts` — `--suite=<module>` loads another list of tasks (a module that exports `suite`) instead
  of the battery; the worker, the orchestrator and `eval:graders` all take it.
- `src/runtimes.ts` — the runtime under test. The worker points every worker agent of the fresh DuckDock
  at it: `duckdock` and `claude-code` on an Anthropic connection (the scripted model, the key in
  `EVAL_ANTHROPIC_API_KEY`, or else the machine's Claude Code login), `codex` on a Codex connection, and
  `openai-compatible`: DuckDock's own runtime on an OpenAI-compatible server, the address in `--base-url`
  (an API, or a local Ollama at `http://localhost:11434/v1`), the model id in `--model` and the key, when
  the server asks for one, in `EVAL_OPENAI_API_KEY`; and `connection`, a copy of a connection of the DuckDock that started the run (the file named in `EVAL_CONNECTION`, its secret in `EVAL_CONNECTION_SECRET`), which is how DuckDock checks its saved examples on whatever connection the person picks. `connection` is left out of the default list of runtimes. A suite task with an `archive` starts its project with `project.import` of that archive (knowledge and pipelines) instead of `project.create`, and the runtime is set up after the project, so the imported agents run on it too. The
  lead agent runs on the runtime under test too (`chat_runtime`, on the same connection). `--model` sets the model of the worker agents, the lead
  agent and the doubter. A runtime DuckDock reports as not available, `duckdock` without a key, or
  `openai-compatible` without `--base-url` and `--model`, is skipped: the worker exits 4, and the orchestrator stops that runtime's cells and lists it under
  *Skipped runtimes*.
- `src/worker.ts` — one (arm, runtime, task, repetition) cell in an isolated DuckDock: its own `DUCKDOCK_HOME`,
  its own ports (ephemeral, never the operator's), its own copy of the fixture, the server started from
  the checkout under test with a clean environment (no `CLAUDE*`, `DUCKDOCK_*`, provider keys). It
  sets up the runtime under test (every connection it uses must pass `connection.check`), creates the project, seeds,
  starts the task or sends the chat message, then plays the operator: accepts tasks that wait at a
  person step (`task.approve`), answers an agent's question with "decide yourself", puts aside the lead
  agent's questions, saves every draft the lead agent proposes (it watches the event stream and keeps each
  draft's commands and input for the grader and the record), nudges a lead that ended without a task at most twice, and starts a task the lead
  left in the backlog. It waits for background runs (lessons) to end, so their tokens are counted,
  grades a fresh checkout of the base branch (or of the task branch with its uncommitted changes when
  nothing was merged), and writes the record and a transcript. Exit 3 = infrastructure error, never
  scored.
- `src/orchestrator.ts` — the battery: resume-safe (a cell with a record is skipped), a timeout per
  task, limited parallelism, every failed cell retried once, three infrastructure aborts stop the run.
- `src/lib/` — the shell, the fixture, the grading helpers and the cell folder, shared by the battery and the runners.
- `src/report.ts` — per arm and runtime: pass@1, pass^k (k = the repetitions, or `--k=`; a trial passes
  at score ≥ 1, or `--pass=`), weighted tokens and wall time per case, and which runtime the runs
  actually used; per case the same. Weighted tokens are the sum of the runs' own `weighted`
  column: each run weighed by the price of its model, in units of one fresh input token of the
  reference model (`server/src/agents/prices.ts`). Then per task and arm: score mean [min–max] and standard deviation, wall time, turns,
  tool calls, tokens split into fresh input / cache read / cache write / output, routes, review
  verdicts, returns, outcomes; tokens by run kind (work, review, lead, lessons, …); tool calls by name
  for task agents and for the lead agent; what each kind of run carried when it started (from
  `runs.context`: total, built-in tools, DuckDock tools loaded and deferred); the lesson reviews, what
  they saved and the skill changes; errors; the grader's notes for every cell. The worker also calls
  `harness.measure` after the cell and keeps its answer in the transcript (`measured`).
- `src/graders.ts` — checks every grader: the untouched fixture must score at most 0.5 and the reference
  solution exactly 1. A reference is graded whether it is a change to the tree or a context (drafts, what the
  lead made, its answer), so a case whose only reference is a context is checked too. A case that wants the
  lead to answer without making tasks gives credit only when there is an answer, so silence scores 0.

## Running

```bash
bun install                                    # in this checkout and in every checkout under test
bun run eval:graders                           # graders against untouched and reference trees

# Two checkouts of DuckDock pinned to the commits under test
git worktree add /tmp/duckdock-eval-a <base-sha> && (cd /tmp/duckdock-eval-a && bun install)
git worktree add /tmp/duckdock-eval-b <change-sha> && (cd /tmp/duckdock-eval-b && bun install)

# 1. One smoke cell first
bun evals/src/worker.ts --arm=a --checkout=/tmp/duckdock-eval-a --runtime=claude-code --model=haiku \
  --task=trivial-typo --rep=1 --out=/tmp/duckdock-evals-smoke/a.json

# 2. The battery, on every runtime this machine has
bun run eval:battery --arms=a=/tmp/duckdock-eval-a,b=/tmp/duckdock-eval-b --runtimes=duckdock,claude-code,codex \
  --model=haiku --reps=3 --parallel=2 --out=evals/results/$(date +%F)-<name>

# 3. Readout (also written to report.md in the same folder)
bun run eval:report evals/results/<date>-<name>
```

### Measuring the project map

The model run is paid: estimate first, and run it only when the owner agrees.

```bash
git worktree add /tmp/duckdock-eval-map-b <sha> && (cd /tmp/duckdock-eval-map-b && bun install)
git worktree add /tmp/duckdock-eval-map-a <sha> && (cd /tmp/duckdock-eval-map-a && git apply evals/src/map/without-map.patch && bun install)

# free: the graders and the scripted play
bun run eval:graders --suite=evals/src/map/index.ts
bun evals/src/worker.ts --arm=b --checkout=/tmp/duckdock-eval-map-b --runtime=duckdock --scripted \
  --suite=evals/src/map/index.ts --task=map-discount-boundary --rep=1 --out=/tmp/duckdock-map-smoke/b.json

# estimate: one rep of the four pilot cases in each arm on the small model, then read `weighted` in the records
bun run eval:battery --suite=evals/src/map/index.ts --arms=a=/tmp/duckdock-eval-map-a,b=/tmp/duckdock-eval-map-b \
  --runtimes=claude-code --model=haiku --reps=1 --out=evals/results/$(date +%F)-map-pilot

# the measurement: three reps per case and arm
bun run eval:battery --suite=evals/src/map/index.ts --arms=a=/tmp/duckdock-eval-map-a,b=/tmp/duckdock-eval-map-b \
  --runtimes=claude-code --model=haiku --reps=3 --out=evals/results/$(date +%F)-map
bun run eval:report evals/results/<date>-map
```

The map passes when B solves at least as many cases as A, with no case worse by more than one run of three, and when B
either takes a quarter fewer steps at the same share solved, spends a quarter fewer tokens, or changes the right places
15 points more often.

### Judging a proposed harness improvement

A proposal from the improvements inbox that changes prompts, skills or tools waits for this battery
(`improvement.accept` refuses it until a verdict is recorded, unless the person accepts without one).
`improvement.eval_seed` gives its commands with agent, pipeline and project ids replaced by names
(`{"$agent": "Coder"}`, `{"$pipeline": "Release"}`, `{"$project": true}`). Save that answer as a file
and run both arms from the same checkout, one of them seeded: after the project is created and the task
seeded, the worker resolves the names in the fresh DuckDock and runs the commands.

```bash
bun run eval:battery --arms=a=/tmp/duckdock-eval-a,b=/tmp/duckdock-eval-a --seed=b=/tmp/proposal.json \
  --reps=2 --out=evals/results/$(date +%F)-proposal-<id>
```

Record the outcome on the proposal with `improvement.judge` (better, same or worse, and the numbers).

`--tasks=id,id` runs a subset. `--scripted` runs a suite whose tasks carry a `script` against the
scripted model instead of a real one (only on the `duckdock` runtime). `EVAL_CELLS` moves the cell folders (default `/tmp/duckdock-evals-cells`);
`EVAL_KEEP=1` keeps a cell's folder for inspection; `EVAL_FIXTURE_SOURCE` names another clone that
holds the fixture commit.

Never put the cells under `~/.claude`: Claude Code's sandbox forbids shell writes there and the agents'
commands fail. Never under `~/.duckdock`: that is the operator's live DuckDock.

## Discipline

- Smoke one cell before a battery, and read its transcript.
- Infrastructure errors (server did not start, connection check failed, plan limit hit, harness crash)
  are never scored: they are retried once and then reported apart. A cell the agent did not finish
  (timeout, stopped task, review loop) is scored as it is and stays in the denominator.
- Efficiency means (tokens, time, turns) are taken over cells that ran without an error.
- Compare arms task by task, not only by the grand mean; a difference within one task's spread at n=2
  is noise. Extend contested cells to more repetitions before concluding.
- Interactive fairness: the operator's moves (accept, "decide yourself", nudges, manual starts) are
  counted in every record (`approvals`, `user_roundtrips`, `manual_starts`), so a version that needs
  more help shows it.
- Audit anomalous cells from `*.transcript.json` (runs, events, steps, chat of the cell) before
  publishing a verdict.
- The fixture's own tests start servers and can flake under machine load; keep `--parallel` low.
- Spend: each cell runs real agents on the signed-in connection or the API key. Know the size of a
  battery before starting it (tasks × runtimes × arms × repetitions).

## In GitHub Actions

Evals never run by themselves: no pull request, push or schedule starts one.

- `evals.yml`: the battery on real models, only by hand from the Actions tab (runtimes, model,
  trials and tasks are inputs; Haiku and three trials by default). It needs the repository secret
  `EVAL_ANTHROPIC_API_KEY`, an Anthropic API key. Without it the job ends at once with a notice. The
  readout goes into the run summary, and the records into the `eval-results` artifact.
