---
name: open-pr
description: Prepare a pull request for DuckDock. Use when work is finished and about to be published.
---

# Open a pull request

1. `git status -sb`: stage only the files of this change. Nothing secret, nothing generated.
2. `bun run check` passes.
3. Read your own diff top to bottom once, as the reviewer would, against `REVIEW.md`. Remove what the
   task did not need.
4. The title and every commit follow `AGENTS.md`, "Commits and pull requests": Conventional Commits, and
   no line saying an AI or agent took part. `bun scripts/commit-message.ts --range main..HEAD` checks the
   commits.
5. Write the description: the problem in plain words, what changes for the person, why
   this way, what was checked. Say what was not checked.
6. Publishing is the person's decision: push or open the pull request only when they asked for it.
