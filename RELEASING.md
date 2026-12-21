# Releasing DuckDock

How code reaches `main`, how a version is cut and what the workflows in `.github/workflows` do.

## Branches

- **`main` is the trunk** and is always releasable. Work happens on short branches (`fix/…`,
  `feature/…`, `docs/…`) and comes back through a pull request.
- **Squash merge only**, so `main` has one commit per pull request and a linear history. The pull
  request title becomes the commit subject: say what changed for the person, in one sentence.
- Nobody pushes to `main` directly, and `main` is never force-pushed or deleted. A pull request needs
  the checks **All checks pass** and **Commit messages**, no new high or error CodeQL alert, and a code
  owner's approval of its last push.
- **A release branch `release/X.Y` exists only to patch a released version** and is cut on demand from
  its tag (see [A fix for a released version](#a-fix-for-a-released-version)). The same rules protect it
  as `main`: changes only through a pull request with **All checks pass** and **Commit messages** green
  and a code owner's approval, no force push, no deletion. A fix that can wait goes to `main` and ships
  in the next version.

## Checks

`.github/WORKFLOWS.md` describes every workflow: when it runs, what it does and whether a pull request
needs it. Two checks are required on `main` and on `release/*`: **All checks pass** and **Commit
messages**. The contributor licence check (`cla.yml`, status **CLA Check**) is turned off in the
repository and is not required.

A server test file that fails in CI is run once more. If it passes then, the run stays green and the
file is reported as **flaky** in the run summary and as a warning on the file: find the cause, the
rerun is not a fix. A file that fails twice fails the check. Locally, `bun run check` does not rerun.

## Version

There is one version for the product: `version` in the root `package.json`. `desktop/package.json`
carries the same value because the app's installer reads it; `bun run check` fails when they differ.
Versions follow SemVer. Before 1.0, a minor version brings new features or anything that breaks, a
patch version only fixes.

`CHANGELOG.md` says what changed for the people who use DuckDock, newest first. Pull requests that
change something a person notices add a line under `## Unreleased`. Its first section starts with
the first public commit; history before it is not published.

## Tags

| Tag | What it is | Who makes it |
|---|---|---|
| `vX.Y.Z-rc.N` | A **claim**: the N-th attempt to release `X.Y.Z` from one commit of `main` or `release/X.Y`. An annotated tag whose message is a JSON record: the version, the attempt, the commit and the parts to build. | A maintainer, with `bun scripts/release.ts claim` |
| `vX.Y.Z` | The released version. | GitHub, when a maintainer publishes the draft release |
| `vX.Y.Z-canary.<YYYYMMDDHHmm>` | A **canary**: a preview build of `main`, the next patch after the newest stable version, stamped with its UTC time. An annotated tag with a JSON record: the commit, the parts and when it goes out. | `canary.yml` |

The ruleset **version tags** lets only an admin create, move or delete a `v*` tag other than a canary.
The ruleset **canary tags** lets the canary workflow create one, and nobody move or delete one.

A release run starts on its claim tag or canary tag, so the `release` environment admits these refs and
nothing else: the branch `main`, the tags `v*-rc.*` and the tags `v*-canary.*`.

## The release pipeline

`release.yml` is one build graph for a stable version and for a canary. It is started by hand
(`workflow_dispatch`) on the claim tag itself (`--ref vX.Y.Z-rc.N` or `--ref vX.Y.Z-canary.<stamp>`), with
the same tag as its input. The run's commit, `github.sha`, is the claimed commit: every job checks out
that commit and nothing else, and the workflows and scripts the run uses come from it too. It refuses to
run anywhere else.

1. **Intake** (`bun scripts/release.ts intake`): the run was started by hand on `refs/tags/<the tag>`,
   from that tag's `release.yml`; the tag is annotated and the same on GitHub as fetched, and it points at
   `github.sha`, which is the commit the run reads; that commit is on `main` (a canary) or on `main` or a
   `release/*` branch (a stable version); its record matches the tag; a canary owns one draft pre-release;
   `vX.Y.Z` is not published yet. For a stable version, the claimed tree carries `X.Y.Z` in both manifests and a
   `## X.Y.Z` section in the changelog. Intake writes the kind (`stable` or `canary`), the update
   channel (`latest` or `canary`), the parts and whether each job runs.
2. **Parts.** Every part is built unless the claim left it out (`--only`, `--add`, `--drop`):
   `checks` (the gate of `check.yml`), `install` (`install.yml` on Linux and macOS: a fresh install, and the newest stable
   version updated to this commit), `macos`, `windows` and `linux` (the packages, from `desktop.yml`),
   `smoke` (each package installed silently and its server started) and `sbom` (the SPDX bill of
   materials). `scripts/release-rules.ts` says which job each part runs.
3. **Candidates.** The packages are built from the claimed commit with the version stamped in: `X.Y.Z`,
   or `X.Y.Z-canary.<stamp>`. Each build writes the update descriptions of its channel: `latest*.yml`
   for a stable version, `canary*.yml` for a canary. **Checksum and attest the packages** writes
   `SHA256SUMS` and a build provenance attestation of every file.
4. **Gate: built and tested**: every job a part asked for succeeded and every job of a part left
   out was skipped.
5. **Publication**, which differs by kind and only there:
   - a stable version waits for the gate and for an approval in the `release` environment, then
     creates the **draft** release `vX.Y.Z` on the claimed commit, with the changelog section and the
     notes of the pull requests since the previous version. A draft of an earlier claim is replaced.
   - a canary publishes its draft **pre-release**, never marked latest, once its packages are built and
     smoked; when the claim says so (`publishAfter: all`, the default for a canary started by hand) it also
     waits for the gate. A suite that fails afterwards turns the run red but does not take the canary
     back.
   A release is published only when all three desktop packages were built: a release without one
   platform's update description would break that platform's updates.
6. **Gate: release finished** closes the run: every job, publication included, ended as the claim asks.

Because the run takes its workflows and scripts from the tagged commit, a tag cut from an older commit
runs that commit's pipeline, not `main`'s:

- a fix to `release.yml`, to `check.yml`, `install.yml` or `desktop.yml`, or to `scripts/release.ts` reaches
  a claim only when the claimed commit has it. A claim on `release/X.Y` builds with the pipeline of that
  branch; bring the pipeline fix to the branch by pull request first.
- a commit older than the start of releases on the tag (0.1.4 and before) carries an intake that accepts
  only a run on `main`, so a claim on it is refused. Before claiming a patch of such a version, bring this
  pipeline to its `release/X.Y` branch.
- the refusal of a commit that is not on `main` or `release/*` comes from the intake of the claimed commit
  itself, so it guards against mistakes. What keeps unreviewed code out of a stable release is who may
  create the tag: a claim tag only an admin (**version tags**), and its draft still waits for the approval
  in the `release` environment. **canary tags** stops a canary tag from moving or being deleted, not from
  being created, so anyone who can write to the repository can tag a commit as a canary; it goes out only
  as a pre-release, which stable users never see.

Two stable runs never overlap (`duckdock-stable-build`), and two canary builds never overlap
(`duckdock-canary-build`); a canary never queues a stable version behind it. Every attached file has a
build provenance attestation: `gh attestation verify <file> --repo duckdock-ai/duckdock`.

## Cutting a version

1. **Changelog.** `## Unreleased` describes the version. Read it as a user would.
2. **Bump.** `bun scripts/version.ts bump patch` (or `minor`, `major`, or an exact `0.2.0`) shows what
   it would write; add `--apply` to move `## Unreleased` under `## X.Y.Z — <date>` and set the version
   in both manifests. Open a pull request "Release X.Y.Z" and merge it.
3. **Claim.** On the merged commit (`git switch main && git pull`), `bun scripts/release.ts claim X.Y.Z`
   says which claim it would make; add `--apply` to tag `vX.Y.Z-rc.N`, push the tag and start
   `release.yml` on the tag (`gh workflow run release.yml --ref vX.Y.Z-rc.N -f tag=vX.Y.Z-rc.N`). Only an
   admin can push the tag. `--drop=install` (or `--only=…`, `--add=…`) changes the parts.
4. **Approve.** When the gate is green the run waits in the `release` environment. Approve it; it
   creates the draft `vX.Y.Z`.
5. **Publish.** Read the draft, install a package if you want, then publish it by hand. Publishing creates
   the tag `vX.Y.Z` on the claimed commit; nothing is published by a merge or a tag. If something is
   wrong, fix it on `main` and claim again: the next claim is `vX.Y.Z-rc.N+1`.

`bun scripts/version.ts verify vX.Y.Z-rc.N` runs the version part of admission locally and `bun
scripts/version.ts notes X.Y.Z` prints the changelog notes.

## A fix for a released version

Only when the fix cannot wait for the next version from `main`.

1. **Branch from the tag**, once per minor line: `git push origin vX.Y.Z^{commit}:refs/heads/release/X.Y`.
2. **Fix by pull request** against `release/X.Y`, like any other: the same checks and approval as on
   `main`. The fix carries a `## X.Y.Z+1` section in the changelog and the bumped version
   (`bun scripts/version.ts bump patch --apply` on the branch).
3. **Claim on the branch**: on the merged commit of `release/X.Y`, `bun scripts/release.ts claim X.Y.Z+1
   --apply`. Admission accepts a commit of a `release/*` branch; the rest is a stable release as above.
   The run uses the workflows and scripts of that commit, so the branch needs the release pipeline of
   `main` (see [The release pipeline](#the-release-pipeline)); bring it over by pull request when it
   differs.
4. **Bring the fix to `main`**: cherry-pick the merged commit onto a branch from `main` and open a pull
   request, so the next version from `main` has it too.

## Canaries

`canary.yml` runs every day at 05:23 UTC and by hand (Actions, `canary`, Run workflow). The schedule
cuts at most one new canary a day; a run by hand can cut one at any time:

- the tip of `main` is already the last canary's commit: when that canary is still an unpublished draft
  and no build of it is running, its build is started again on its tag; otherwise the day is a no-op;
- otherwise it tags `vX.Y.Z-canary.<stamp>` on the tip of `main`, creates its draft pre-release with the
  notes since the previous canary, and starts `release.yml` on that tag. A canary started by hand waits for
  every part unless *publish_after* is set to `build`; the daily one publishes once its packages are built
  and smoked.

A newer canary build replaces an older one still waiting in the queue. Afterwards the workflow deletes
the canary releases older than the newest five; their tags stay, and electron-updater never sees a
deleted release.

## Desktop updates

The app reads the releases of this repository on GitHub (`desktop/src/app/feed.ts`, electron-updater's
`github` provider). With **Get preview versions** off, the default, it reads `releases/latest`, which
serves only the newest published release that is neither a draft nor a pre-release, and its
`latest*.yml`: stable users never see a canary. With it on (`desktop_update_preview`) it reads the
newest published pre-release whose tag is a canary (`allowPrerelease`, channel `canary`) and its
`canary*.yml`. Turning it off again keeps the canary until a stable version newer than it is out; an
older version is never offered. Windows and Linux download the new version and install it on restart or
quit; macOS, unsigned, shows the new version and opens its `.dmg` (see `desktop/README.md`).

To try a build against a local feed, serve a folder with a newer `latest-mac.yml` (or `latest.yml`,
`latest-linux.yml`, or `canary*.yml` for preview versions) and its packages, and start the packaged app
with `DUCKDOCK_UPDATE_URL` set to it.

The command-line installer and `duckdock update` take only stable versions `vX.Y.Z`, never a claim or a
canary.

The builds are not signed. Signing needs, later, an Apple Developer ID with notarization and a
Windows code-signing certificate; their secrets go into the `release` environment only.

## The docs site

`website/` is the docs site (Docusaurus), served at docs.duckdock.ai from GitHub Pages. It describes the
newest stable version, so it is published from that version's tag: publishing a release `vX.Y.Z` that
is not a pre-release builds the site from the tag and publishes it. Release candidates and canaries do
not. A fix to the docs alone is published by running the `docs-site` workflow by hand on `main`. Pull
requests and pushes to `main` that touch `website/` only build it. `website/static/CNAME` names the domain, and the Pages settings of the
repository carry the same custom domain, with the source set to "GitHub Actions". The repository
variables `DOCS_URL`, `DOCS_BASE` and `LANDING_URL` override the addresses the build writes into the
pages; without them the build uses `https://docs.duckdock.ai` and `/`.

Every UI label, setting, command, environment variable and command-line name the pages quote is
checked against the code by `bun run docs` (part of `bun run check`); see the docs site rules in
`CONTRIBUTING.md`.

## Repository settings

`bun scripts/repo-settings.ts` prints every setting of the repository on GitHub: merge methods,
security features, the Actions policy (SHA-pinned actions only, from an allowed list it reads from the
workflows), labels, the `release` environment (its approver, and the only refs it serves: the branch `main`, the
claim tags `v*-rc.*` and the canary tags `v*-canary.*`; it deletes any other),
the rulesets and CodeQL's default setup. It also deletes a label that is not in its list, unless an
open issue or pull request carries it; then it names the label and keeps it. It sends
nothing unless given `--apply`, and running it twice changes nothing more. The names of the required
checks and of the CLA branch are read from the workflow files.

Rulesets and code scanning need `main` on GitHub, and once the rulesets exist nobody can push to
`main` directly, an admin included. So the order for a new repository is:

1. `bun scripts/repo-settings.ts --apply` with no `main` yet: everything except the rulesets and code
   scanning, which it reports as skipped.
2. An organisation admin pushes the first commit of `main` (see below). No ruleset exists yet, so
   nothing blocks the push.
3. `bun scripts/repo-settings.ts --apply` again: it finds `main` and creates the rulesets for `main`
   and `release/*`, for CodeQL results on `main`, for version tags, for canary tags and for the
   `cla-signatures` branch, and turns on CodeQL.
4. From now on `main` changes only through pull requests.

Should `main` ever have to be pushed directly again, an admin sets the ruleset **main: history and
checks** to disabled in Settings, Rules, pushes, and runs step 3 to make it active again.

## The first public commit

The repository is published from one commit without the earlier history.
`bun scripts/snapshot.ts` lists what that commit would hold and stops on anything that must not be
published: files of secrets, keys and tokens, files over 1 MB, local paths, and every text given
with `--block <text>` (names of private folders and repositories, which the script itself does not
carry). Names and emails of people from the history, the home folder and its name, and texts given
with `--forbid <text>` are listed for review. `evals/results/` is left out: eval records carry the
paths and transcripts of the machine that ran them. The commit is authored and committed by
`DuckDock <duckdock-ai@users.noreply.github.com>`, so no person's address is published; `--author
"Name <email>"` changes it. `--apply --out <empty folder>` makes the commit in a new repository there;
it has no remote and the script never pushes.

```sh
bun scripts/snapshot.ts --block <private folder> --block <private repository>
```
