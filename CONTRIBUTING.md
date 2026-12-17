# Contributing to DuckDock

DuckDock is a control room for AI coding agents: tasks run through a pipeline of work, checks, review
and a person's decision, each in its own git worktree. Thank you for helping.

## Before you start

- **A bug**: open an issue with the form *Something does not work*: the steps, what you expected and
  what happened. A fix may come with it.
- **A feature or a change of behaviour**: open an issue with the form *Something DuckDock should do* and
  wait for a maintainer's answer. A large pull request nobody agreed to is likely to be declined,
  however good the code.
- **A vulnerability**: do not open an issue. See `SECURITY.md`.

## Set up

Bun 1.3 or newer, git.

```sh
bun install
bun run hooks:install     # once per clone: the commit hook
DUCKDOCK_PORT=4411 DUCKDOCK_WEB_PORT=4412 DUCKDOCK_HOME="$PWD/.duckdock" bun run dev
```

Use your own ports and data folder as above. Ports 4400 and 4401 and the folder `~/.duckdock` belong to a
DuckDock that may be running on your machine for real work.

## The rules

- `AGENTS.md` — the short list of hard rules, for people and coding agents (`CLAUDE.md` points to it).
  `docs/engineering.md` — the full standard and how to work.
- `docs/architecture.md` — how DuckDock is built and why.
- `REVIEW.md` — what a reviewer flags and what a reviewer leaves alone.

The ones people trip on most: a change to data is a command, never a line in a route; every string a
person sees goes through the English dictionary, never a literal; no `any`; nothing hardcoded.

## Before a pull request

1. `bun run check` passes. It runs the types, the lint, the search for copied code, the layers between
   areas, the versions, secrets in tracked files, the engineering standard against the code, the
   migrations and schema, the pipeline proofs and the tests; `docs/engineering.md` §9 lists each step.
   Nothing is allowed to stay: a finding, a copy or a comment that turns a check off fails it.
2. A fix comes with a test that fails without it. A change to a system prompt or an agent tool updates
   its snapshot (`docs/engineering.md` §12, §14).
3. You ran the change through its real entry: the screen, the HTTP route or the command line. For the
   interface: long text, every state, two window sizes.
4. One pull request does one thing. Work you found on the way is another issue.
5. The description says the problem in plain words, what changes for the person, why
   this approach, and what you actually checked. A planned check is not a result.
6. A change a person notices updates the docs site (`website/docs`) in the same pull request.

## The docs site

The pages in `website/docs` describe what the code does, in the interface's own words. In a page:

- a label of the interface is written `<Label>Send now</Label>`, copied from the English dictionary
  (`web/src/platform/i18n.tsx`, or `desktop/src/app/texts.ts` for the desktop app); a path through
  screens is `<Label>Settings › General</Label>`;
- a setting is written `<Setting>learning</Setting>`, with its key from `server/src/settings/config.ts`;
  every setting is listed in the table of `website/docs/reference/configuration.md`;
- a command (`task.create`), an environment variable (`DUCKDOCK_HOME`) and a command line
  (`duckdock setup`) go in backticks.

`bun run docs` (part of `bun run check`) fails when a page quotes a label that is not in the
dictionary, a setting, command or environment variable the code does not have, a command line the
CLI does not have, or when the settings table misses a setting. Rename a label and the pages that
quote it in the same change. `cd website && bun install && bun run build` fails on a broken link.

## Branches, commits and merging

Work on a short branch from `main` (`fix/…`, `feature/…`, `docs/…`) and open a pull request against
`main`. Pull requests are squash-merged: the title becomes the one commit on `main`. The title and every
commit follow Conventional Commits (`type(scope): summary`), as `AGENTS.md` sets out; the summary says
what changed for the person or the operator, in English. The commit hook and CI check this. A change a person notices adds a line under `## Unreleased` in `CHANGELOG.md`.

A fix for an already released version, when it cannot wait for the next one, goes by pull request to
the release branch of its minor version, under the same rules as `main`, and is then cherry-picked into `main`
by a second pull request; `RELEASING.md` has the steps.

CI runs the same gate in parallel jobs. A pull request merges with two checks green, **All checks
pass** and **Commit messages**, no new CodeQL alert of high security severity or of error level, and a
maintainer's approval given after its last push. Changes to the desktop app also build it on macOS,
Windows and Linux. `.github/WORKFLOWS.md` describes every workflow; how versions and releases are made
is in `RELEASING.md`.

## Work written with an AI agent

Welcome, and held to the same bar. Commits and the pull request do not mention the agent (no AI
co-author lines, no "Generated with"): you are the author, and the description says what you yourself
checked. You answer the review, not the agent: read the diff before you send it. A pull request whose
author cannot explain it is closed, and so is one padded with what an agent adds unasked: a long
generated description, reformatted files, new comments, unrelated "improvements".

## Dependencies

A new dependency needs a reason in the pull request: what it replaces and why writing it here is worse.
Code copied from another project keeps that project's licence notice, in `THIRD_PARTY.md`, and only
projects whose licence allows it are copied from.

## Rights

Before your first pull request is merged you sign `CONTRIBUTOR_LICENSE_AGREEMENT.md`: the contribution
stays yours, and the project may publish it under its licences. To sign, post a comment on the pull
request with exactly this sentence:

> I have read the contributor licence agreement and I agree to it.

You sign once. Everyone whose commits are in the pull request signs, so the author email of each commit
must belong to a GitHub account. The workflow that checks and records signatures (`cla.yml`, status
**CLA Check**) is turned off in the repository for now and is not a required check. The name, the logo
and the mascots are not part of the code's licence; `TRADEMARK.md` says what may be done with them.

## Review

A maintainer or a review agent may leave findings. Answer each: fix it, or say why not. Resolving a
conversation is the author's job once it is answered.

When a maintainer asks for changes, the pull request gets the label `waiting-for-author`. If nothing
happens on it for 30 days it is marked `stale`, and 14 days later it is closed. Any push or reply resets
the clock, and a closed pull request can be reopened.

## Labels

`scripts/repo-settings.ts` keeps the list of labels and deletes one that is not in it, unless an open
issue or pull request carries it. Issues: `bug` and `needs-repro` come with a bug report until a
maintainer has seen it happen; `waiting-for-reporter` means the reporter was asked for more;
`good first issue` and `help wanted` mark work open to anyone. Pull requests: `feature`, `fix`, `docs` and
`breaking` (a `!` after the type in the title) are set from the title and sort the release notes.

## For maintainers

### How agents open pull requests

An agent working on this repository opens its pull request as a GitHub App bot, not as a maintainer, so
that a maintainer can approve it: GitHub does not let the author approve their own pull request, and
`main` needs a code owner's approval. Commits keep the identity `DuckDock <duckdock-ai@users.noreply.github.com>`.

```sh
DUCKDOCK_BOT_APP_ID=<app id> DUCKDOCK_BOT_KEY_FILE=~/.config/duckdock-bot/key.pem \
  bun scripts/bot-pr.ts --title "fix(board): keep the filter when a task moves" --body-file body.md
```

`scripts/bot-pr.ts` signs a JWT with the app's private key, asks GitHub for an installation token limited
to this repository with Contents and Pull requests write (it lives at most an hour and is revoked at the
end), adds Workflows write only when the commits being pushed (from the branch's tip on GitHub, or the
base when the branch is new, to `HEAD`) touch `.github/workflows/`, pushes the current branch with that token as an extra header for that one `git push` (never in git
config or the remote address), opens the pull request against `--base` (default `main`) and prints its
address. If the branch already has an open pull request, the push updates it and its address is printed.
The key and the token are never printed. Rulesets and required reviews stay as they are: a bot's pull
request merges the same way as anyone's.

### One-time setup

The app must be installed on this repository with the repository permissions Contents: read and
write and Pull requests: read and write. Its owner generates a private key on the app's settings page
(Private keys → Generate a private key), saves the downloaded file as `~/.config/duckdock-bot/key.pem`
with `chmod 600` (the script refuses a key others can read), and sets `DUCKDOCK_BOT_APP_ID` to the App ID
shown at the top of that page. The key never goes into the repository or into DuckDock's data.
