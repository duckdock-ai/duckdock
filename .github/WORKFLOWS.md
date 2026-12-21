# Workflows

Every workflow in `.github/workflows`, what starts it, what it does and whether a pull request needs it
to merge. The YAML is the source of truth: a change to a workflow updates this file in the same pull
request. How a version is cut is in `RELEASING.md`; the repository settings, rulesets included, are
applied by `scripts/repo-settings.ts`.

## Required to merge into `main` and `release/*`

The ruleset **main: history and checks**, which covers `main` and every `release/*` branch, requires
two names. `scripts/repo-settings.ts` reads each one from the workflow file, so renaming a job renames
the requirement the next time it runs.

| Check | Workflow | What it means |
|---|---|---|
| **All checks pass** | `check.yml`, job `gate` | Every job of the gate succeeded. |
| **Commit messages** | `pr-title.yml`, job `commits` | The title, the description and every commit follow `AGENTS.md`. |

**CLA Check** (`cla.yml`) is not required: the workflow is turned off in the repository, so it posts no
status.

The ruleset **main: pull requests** asks for one approval by a code owner, given after the last push,
with every conversation resolved. The ruleset **main: code scanning**, on `main` only, blocks a pull
request whose CodeQL results add an alert of high or critical security severity or of error level; see
[Code scanning alerts](#code-scanning-alerts). It covers only `main` because CodeQL's default setup is
not known to analyse pull requests into `release/*`, and a rule waiting for results that never come
would block a hotfix.

## On pull requests

| Workflow | When | What | Required |
|---|---|---|---|
| `check.yml` | every pull request, every push to `main` or `release/*`, called by `release.yml` on the claimed commit (the run's own `github.sha`, no cache) | The gate (`bun run check`) as parallel jobs: types; lint, copies, layers, version; migrations, schema, proofs; server tests (a file that fails is run once more and reported as flaky); the interface build; actionlint over the workflows with `.github/actionlint.yaml`. The job **All checks pass** collects them. | yes, **All checks pass** |
| `pr-title.yml` | a pull request is opened, edited, pushed or reopened | `bun scripts/commit-message.ts` over the title, the description and every commit. | yes, **Commit messages** |
| `cla.yml` | turned off in the repository; when on: a pull request is opened, pushed or reopened; a comment on a pull request that signs or starts with `/cla-check`; by hand with a pull request number | See [The contributor licence agreement](#the-contributor-licence-agreement). | no |
| `dependabot-auto-merge.yml` | a pull request Dependabot opened or pushed to | When the update is a group of minor and patch versions (`dependabot/fetch-metadata`), turns on auto-merge by squash. It never approves: the pull request still waits for the code owner's approval and every required check. The merge is made with the workflow's token, so it starts no `push` workflow on `main`; the next canary and the weekly scans cover that commit. | no |
| `pr-labels.yml` | a pull request is opened, edited or reopened | Gives the pull request the label of the type in its title (`feat` → `feature`, `fix` → `fix`, `docs` → `docs`) and takes the others away, and the label `breaking` while the title has `!` after its type, so the notes `.github/release.yml` generates sort it (breaking changes first). | no |
| `desktop.yml` | pull requests that touch `desktop/`, the manifests or the lockfile; every push to `main` or `release/*`; called by `release.yml` | Packages the app unsigned on macOS, Windows and Linux, installs each package silently and starts the installed server on a throwaway data folder. Called by `release.yml` it builds the claimed commit, which is the run's own `github.sha`, without any cache, only the platforms the claim's parts ask for, stamps the release or canary version and writes the update descriptions of the channel (`latest*.yml` or `canary*.yml`). | no |
| `docs-site.yml` | pull requests and pushes that touch `website/`; a published release; by hand | Typechecks and builds the docs site. For a published stable release `vX.Y.Z` (not a pre-release) it builds from the tag and publishes to GitHub Pages at docs.duckdock.ai; by hand on `main` it publishes `main`'s docs. | no |
| `install.yml` | pull requests and pushes to `main` or `release/*` that touch `install.sh`, `cli/`, the manifest or the lockfile; called by `release.yml` on the claimed commit (the run's own `github.sha`, no cache) | On Linux for a pull request or a push, on Linux and macOS when `release.yml` calls it (every canary, which `canary.yml` cuts nightly when `main` has moved, and every stable candidate): installs the commit into an empty folder and runs the installed command; installs the newest stable version with the install script it shipped and updates it to the commit, which must then answer as that commit. | no |

## The contributor licence agreement

`cla.yml` replaces a CLA app with the repository's own check. The workflow is turned off in the
repository and **CLA Check** is not a required check; what follows is what it does when it is on.

- **Who signs.** The person who opened the pull request and the author of every commit, once each. Bots
  do not sign. Members of the `duckdock-ai` organisation and people with write access to the repository
  are exempt. A commit whose author email is not linked to a GitHub account cannot be signed for: the
  check names it and fails until the commit is rewritten or the email is linked.
- **How.** A comment on the pull request with exactly the sentence in `scripts/cla-rules.ts`
  (`I have read the contributor licence agreement and I agree to it.`). Case, spacing and the final dot
  do not matter; nothing else may be in the comment.
- **The record.** A signature is written to the branch `cla-signatures` as `signatures/<GitHub user
  id>.json`: the login, the pull request, the link to the comment, the time and the blob of
  `CONTRIBUTOR_LICENSE_AGREEMENT.md` that was signed. A later pull request of the same person finds it
  there. Only the workflow (and an admin) may write that branch: the ruleset **cla signatures: kept**.
- **The result.** A commit status **CLA Check** on the head of the pull request, success or failure with
  the reason; one comment that is edited in place, posted only when something is missing; the label
  `cla-signed` while the check passes.
- **Again.** The check runs on every push, after a signing comment, after a comment starting with
  `/cla-check`, and by hand (Actions, `cla`, Run workflow, the number).
- **Safety.** It runs on `pull_request_target` and `issue_comment`, so it has a token that can write.
  It never checks out or runs the code of the pull request: it checks out `scripts/` and `package.json`
  from the default branch and reads the pull request only through the API. The job started by a pull
  request cannot write contents; only the job started by a comment or by hand records signatures.
- **Two people signing in the same second.** The second write to `cla-signatures` is refused and that
  run fails. The signature is not lost: the comment still counts for the check, and the next run started
  by a comment or by hand writes the record.

## Releases

| Workflow | When | What | Required |
|---|---|---|---|
| `release.yml` | by hand on a claim tag itself, with the same tag as input: `vX.Y.Z-rc.N` from `bun scripts/release.ts claim`, or `vX.Y.Z-canary.<stamp>` from `canary.yml` | The one build graph of a stable version and of a canary (`RELEASING.md`, *The release pipeline*). Every job checks out the run's own commit (`github.sha`), the tagged commit, and the workflows and scripts come from it too. Reads and pins the claim, runs the parts it asks for (`check`, `install`, the desktop builds, the SPDX bill of materials from `anchore/sbom-action` configured by `.github/syft.yaml`), stages the files with `SHA256SUMS` and a build provenance attestation of each (`actions/attest-build-provenance`), checks every result against the claim, then publishes by kind: a stable version waits for an approval in the `release` environment and creates the draft `vX.Y.Z`; a canary publishes its pre-release, never as latest. | no |
| `canary.yml` | every day at 05:23 UTC; by hand on `main` | Cuts a canary of the tip of `main` (`vX.Y.Z-canary.<stamp>`, the next patch after the newest stable version) with its draft pre-release and starts `release.yml` on that tag; resumes the last canary when it is still an unpublished draft; does nothing when `main` has no commit since the last canary. Then deletes the canary releases older than the newest five, keeping their tags. | no |
| `landing.yml` | a release is published | Calls the landing site's deploy hook when the `LANDING_DEPLOY_HOOK` secret is set. | no |

Anyone can check a downloaded file against its attestation:

```sh
gh attestation verify <downloaded file> --repo duckdock-ai/duckdock
```

## Scheduled and housekeeping

| Workflow | When | What | Required |
|---|---|---|---|
| `stale.yml` | weekdays at 09:17 UTC; by hand, dry by default | Only pull requests with the label `waiting-for-author` (a maintainer asked for changes) or `stale`: after 30 quiet days it adds `stale` and says so, 14 days later it closes the pull request with a note on how to come back. Any activity removes `stale`. Issues and pull requests that wait on a maintainer are never touched. | no |
| `scorecard.yml` | every push to `main`, weekly, a change of branch protection, by hand | OpenSSF Scorecard: pinned actions, token permissions, branch protection, dangerous workflow patterns. Results go to the Security tab and to the public Scorecard API. Runs only in `duckdock-ai/duckdock`. | no |
| `evals.yml` | only by hand, with runtimes, model, trials and tasks | The evals battery on real models (`evals/README.md`), Haiku and three trials per case by default, on DuckDock's own runtime, Claude Code and Codex (a runtime this runner lacks is skipped and named in the readout). Reads the key from the repository secret `EVAL_ANTHROPIC_API_KEY`; without it the job ends at once with a notice. The readout goes into the run summary, the records into the `eval-results` artifact. Runs only in `duckdock-ai/duckdock`. | no |
| `osv-scanner.yml` | Mondays at 09:00 UTC; a push to `main` that changes `bun.lock` or `website/bun.lock`; by hand | Looks up every locked dependency of both lockfiles in the OSV database through the reusable workflow `google/osv-scanner-action`. Reports only (`fail-on-vuln: false`); results go to the Security tab. | no |

CodeQL runs as GitHub's default setup (JavaScript, TypeScript and the workflows themselves), turned on by
`scripts/repo-settings.ts`; it has no workflow file. Dependabot's configuration is `.github/dependabot.yml`:
weekly, minor and patch versions grouped, and a new version is proposed only seven days after it was
published (`cooldown`), so a poisoned release has time to be found first. Security updates do not wait.

## Code scanning alerts

An alert on the Security tab is fixed or dismissed; it is never left open to be ignored.

- **Fixed** is the normal way: the change that removes the cause closes the alert on its next analysis.
- **Dismissed** needs a comment that names why the code is safe: the condition or the line that makes
  the finding impossible here (for example, which trigger and which check admit the only input that
  reaches the step). "False positive" or "used in tests" without that reason is not a dismissal.
- **Won't fix** also links the issue that tracks it.
- For a Scorecard token-permission alert, the comment names the job and the write it needs, and why a
  narrower permission does not do it.
- Scorecard findings are reviewed by these rules but do not block a merge; CodeQL findings of high
  security severity or of error level block it through **main: code scanning**.

## Rules every workflow follows

- Third-party actions are pinned to a full commit SHA, and the repository refuses unpinned ones
  (`sha_pinning_required`). Only GitHub's own actions and the actions `scripts/repo-settings.ts` finds in
  these files are allowed to run, together with the actions a reusable workflow used here calls (the
  script reads that workflow at its pinned commit); a new action is added by using it here and running
  the script again.
- `permissions` are read-only at the top; a job asks for the writes it needs.
- No workflow spends model money unless a person starts it. A workflow that calls a real model runs only
  by hand (`workflow_dispatch`), never on a schedule, a push or a pull request.
- `actions/checkout` keeps no credentials (`persist-credentials: false`).
- The agents' bot (`scripts/bot-pr.ts`) pushes with an installation token that has Workflows write only
  when the commits it pushes touch `.github/workflows/`; every other push gets Contents and Pull requests
  write alone.
- A value from an event reaches a shell only through `env`, never inside `run:` as `${{ }}`.
- Workflows started by `pull_request_target` or `issue_comment` never check out or run the code of a
  pull request.
- `.github/actionlint.yaml` lists the repository variables the workflows read, so actionlint catches a
  misspelt `vars.` name.
