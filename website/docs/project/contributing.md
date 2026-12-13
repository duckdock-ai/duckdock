---
title: Contributing
description: How to report a bug, propose a change, run a development copy, change the database, pass the check and get a pull request merged.
---

# Contributing

This page follows
[`CONTRIBUTING.md`](https://github.com/duckdock-ai/duckdock/blob/main/CONTRIBUTING.md) in the repository,
which is the source of truth, and adds what a first change needs.

## Before you start

- **A bug:** open an issue with the steps, what you expected and what happened, and the output of
  `duckdock doctor`. A fix may come with it.
- **A feature or a change of behaviour:** open an issue first and wait for a maintainer's answer. A large pull
  request nobody agreed to is likely to be declined, however good the code.
- **A vulnerability:** do not open an issue. See [Security](./security.md).

## A development copy

You need Bun 1.3 or newer and git.

```sh
git clone https://github.com/duckdock-ai/duckdock.git
cd duckdock
bun install
bun run hooks:install     # once per clone: the commit hook
DUCKDOCK_PORT=4411 DUCKDOCK_WEB_PORT=4412 DUCKDOCK_HOME="$PWD/.duckdock" bun run dev
```

`bun run dev` starts the server with reload on change and the interface with Vite. `bun run start` builds the
interface and serves the build instead.

:::warning Use your own ports and data folder
Ports 4400 and 4401 and the folder `~/.duckdock` belong to a DuckDock that may be running on your machine for real
work. A development copy always gets its own `DUCKDOCK_PORT`, `DUCKDOCK_WEB_PORT` and `DUCKDOCK_HOME`, as above.
:::

### Where things are

| Folder | What it is |
|---|---|
| `server/` | Bun, Hono, Drizzle over `bun:sqlite`, events over SSE. Agents run through the Claude Agent SDK, Codex or DuckDock's own loop. |
| `web/` | React 19, Vite, the Astryx design system. |
| `cli/` | The `duckdock` command. |
| `desktop/` | The Electron app around the packaged server. |
| `website/` | These docs (Docusaurus). |
| `evals/` | A battery of real tasks that measures the harness end to end. |

One folder per area inside `server/src` and `web/src`; which area may use which is checked. A module the
interface shares with the server is named `*.shared.ts`.

### The desktop app

```sh
bun run desktop:dev       # the app against the server started from source, with free ports and a temp data folder
bun run desktop:build     # the package for this system, in desktop/release/
```

Each system's package is built on that system. `desktop/README.md` has the details.

## The rules

| File | What it holds |
|---|---|
| `AGENTS.md` | The short list of hard rules, for people and coding agents (`CLAUDE.md` points to it). |
| `docs/engineering.md` | The full standard and how to work. |
| `docs/architecture.md` | How DuckDock is built and why. |
| `REVIEW.md` | What a reviewer flags and what a reviewer leaves alone. |

The ones people trip on most:

- a change to data is a named command, never a line in a route or in the interface;
- every string a person sees is in both dictionaries, Russian and English;
- input from outside (HTTP bodies, tool inputs, `JSON.parse`, the environment) is validated with zod;
- no `any`, nothing hardcoded: limits and timeouts are named constants;
- no comments in code: names say what, `docs/architecture.md` says why.

## Changing the database

The tables are Drizzle schemas in `server/src/db/schema/`. After changing one:

```sh
bun run migrations --name=what_changed
```

This writes a migration into `server/src/db/migrations/` and updates the snapshot. Commit both. The check
fails when a schema change has no migration, and when a new database differs from a migrated one. DuckDock
applies migrations on start, after a copy of the database; see
[Upgrades of the database](../reference/configuration.md#upgrades-of-the-database).

## The check

```sh
bun run check
```

It runs the types of every workspace, the lint (with the ban on comments and on magic numbers), the search for
copied code, the layers between areas, the one version of the manifests, secrets in tracked files, the
engineering standard against the code, the migrations and schema, quick proofs of the pipeline walk and the
server tests (`docs/engineering.md` §9 lists each step). Nothing is allowed to stay: a finding, a copy, or a comment
that turns a check off fails it. `bun run test` runs only the tests.

Tests that start servers can flake on a busy machine. Run a failing file alone before you look for a bug.

## Before a pull request

1. `bun run check` passes.
2. You ran the change through its real entry: the screen, the HTTP route or the command line. For the
   interface: long text, every state, two window sizes.
3. One pull request does one thing. Work you found on the way is another issue.
4. The description says the problem in plain words, what changes for the person, why this approach, and what
   you actually checked. A planned check is not a result.
5. A change a person notices adds a line under `## Unreleased` in `CHANGELOG.md`.

## Branches, commits and merging

Work on a short branch from `main` (`fix/…`, `feature/…`, `docs/…`) and open a pull request against `main`.
Pull requests are squash-merged: the title becomes the one commit on `main`. The title and every commit
follow [Conventional Commits](https://www.conventionalcommits.org/), `type(scope): summary`, for example
`fix(board): keep the filter when a task moves`. Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`,
`test`, `build`, `ci`, `chore`, `revert`. Commits and pull requests never mention that an AI or an agent
took part: no AI co-author lines, no "Generated with". The commit hook and the **Commit messages** check
in CI enforce both.

### What CI runs

| Workflow | When | What |
|---|---|---|
| `check` | Every pull request and push to `main` | The gate in parallel jobs: types; lint, copies, layers, version; migrations, schema, proofs; server tests; the interface build; actionlint. **All checks pass** is the one required check. |
| `desktop` | Pull requests that touch the app or the lockfile, pushes to `main` | Packages the app on macOS, Windows and Linux and checks that the packaged server answers. |
| `install` | Pull requests that touch `install.sh` or `cli/` | Installs from the commit into an empty folder on Linux and macOS. |
| `docs-site` | Pull requests that touch `website/` | Typechecks and builds these docs. |

A server test file that fails in CI is run once more; if it then passes, the run is green and the file is
reported as flaky. A pull request merges with **All checks pass** green and a maintainer's approval. How
versions are released is on [Releases](./releases.md).

## Work written with an AI agent

Welcome, and held to the same bar. Say in the pull request that an agent wrote it and what you yourself
checked. You answer the review, not the agent: read the diff before you send it. A pull request whose author
cannot explain it is closed, and so is one padded with what an agent adds unasked: a long generated
description, reformatted files, new comments, unrelated "improvements".

## Dependencies

A new dependency needs a reason in the pull request: what it replaces and why writing it here is worse. Code
copied from another project keeps that project's licence notice, in `THIRD_PARTY.md`, and only projects whose
licence allows it are copied from.

## Rights {#rights}

Opening a pull request means you agree to
[`CONTRIBUTOR_LICENSE_AGREEMENT.md`](https://github.com/duckdock-ai/duckdock/blob/main/CONTRIBUTOR_LICENSE_AGREEMENT.md):
the contribution stays yours, and DuckDock ([`duckdock-ai`](https://github.com/duckdock-ai)) may publish it under its licences.

The name, the logo and the mascots are not part of the code's licence; see [Licence](./licence.md).

## Review

A maintainer or a review agent may leave findings. Answer each: fix it, or say why not. Resolving a
conversation is the author's job once it is answered.

## These docs

The documentation is Markdown in the `website/docs` folder of the repository, built with Docusaurus. The
`website` folder is not part of the root workspaces: it has its own `package.json` and lockfile.

```sh
cd website
bun install
bun run start    # a local preview
bun run build    # static files in website/build; fails on a broken link or anchor
```

## Conduct

The project follows the Contributor Covenant, version 2.1. See
[`CODE_OF_CONDUCT.md`](https://github.com/duckdock-ai/duckdock/blob/main/CODE_OF_CONDUCT.md).
