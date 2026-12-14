# Releasing DuckDock

How code reaches `main`, how a version is cut and what the workflows in `.github/workflows` do.

## Branches

- **`main` is the only long-lived branch** and is always releasable. Work happens on short branches
  (`fix/…`, `feature/…`, `docs/…`) and comes back through a pull request.
- **Squash merge only**, so `main` has one commit per pull request and a linear history. The pull
  request title becomes the commit subject: say what changed for the person, in one sentence.
- Nobody pushes to `main` directly, and `main` is never force-pushed or deleted. A pull request needs
  the checks **All checks pass**, **Commit messages** and **CLA Check**, and a code owner's approval.
- A fix for a released version goes to `main` and ships in the next version. There are no release
  branches; one is cut from a tag only when an older version must be patched.

## Checks

`.github/WORKFLOWS.md` describes every workflow: when it runs, what it does and whether a pull request
needs it. Three checks are required on `main`: **All checks pass**, **Commit messages** and **CLA Check**.

A server test file that fails in CI is run once more. If it passes then, the run stays green and the
file is reported as **flaky** in the run summary and as a warning on the file: find the cause, the
rerun is not a fix. A file that fails twice fails the check. Locally, `bun run check` does not rerun.

## Version

There is one version for the product: `version` in the root `package.json`. `desktop/package.json`
carries the same value because the app's installer reads it; `bun run check` fails when they differ.
Versions follow SemVer. Before 1.0, a minor version brings new features or anything that breaks, a
patch version only fixes.

Each version has a tag `vX.Y.Z` on a commit of `main`. A release candidate is `vX.Y.Z-rc.N` on a commit
whose manifests already say `X.Y.Z`; the build stamps the candidate's full version into the app.

`CHANGELOG.md` says what changed for the people who use DuckDock, newest first. Pull requests that
change something a person notices add a line under `## Unreleased`. Its first section starts with
the first public commit; history before it is not published.

## Cutting a version

1. **Changelog.** `## Unreleased` describes the version. Read it as a user would.
2. **Bump.** `bun scripts/version.ts bump patch` (or `minor`, `major`, or an exact `0.2.0`) shows what
   it would write; add `--apply` to move `## Unreleased` under `## X.Y.Z — <date>` and set the version
   in both manifests. Open a pull request "Release X.Y.Z" and merge it.
3. **Candidate, if wanted.** `git tag -a vX.Y.Z-rc.1 -m "DuckDock X.Y.Z-rc.1"` on the merged commit and
   push the tag. The release workflow builds a draft **pre-release**. Install the packages and try them.
4. **Version.** `git tag -a vX.Y.Z -m "DuckDock X.Y.Z"` on that commit of `main` and push the tag.
5. **Draft.** The `release` workflow admits the tag (on `main`, matching the manifests and the
   changelog), runs `check` and the three desktop builds, writes an SPDX bill of materials of the
   locked dependencies, waits for an approval in the `release` environment and creates a **draft**
   release: the changelog section as notes, followed by notes generated from the pull requests since
   the previous version, and every package, blockmap and update description (`latest.yml`,
   `latest-mac.yml`, `latest-linux.yml`), the bill of materials and `SHA256SUMS` attached. Every
   attached file has a build provenance attestation; `gh attestation verify <file> --repo
   duckdock-ai/duckdock` checks one. Running it again for the same tag refreshes the draft's files; a
   published release is never changed.
6. **Publish.** Read the draft, then publish it by hand. Nothing is published by a merge or a tag.

`bun scripts/version.ts verify vX.Y.Z` runs the release workflow's admission locally and prints the
notes; `bun scripts/version.ts notes X.Y.Z` prints only the notes.

## Desktop updates

The app looks for updates in the newest published GitHub release of this repository
(`desktop/src/app/feed.ts`): electron-updater reads `releases/latest`, which serves only the newest
published release that is not a pre-release, and the `latest*.yml` attached to it. A draft is never
offered: **publishing the draft is the switch**. A published release candidate (`--prerelease`) is
offered only to apps whose *Versions to offer* is set to pre-release (`desktop_update_channel`), and
never becomes `latest`. Windows and Linux download the new version and install it on restart or quit;
macOS, unsigned, shows the new version and opens its `.dmg` (see `desktop/README.md`).

To try a build against a local feed, serve a folder with a newer `latest-mac.yml` (or `latest.yml`,
`latest-linux.yml`) and its packages, and start the packaged app with `DUCKDOCK_UPDATE_URL` set to it.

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
workflows), labels, the `release` environment, the rulesets and CodeQL's default setup. It sends
nothing unless given `--apply`, and running it twice changes nothing more. The names of the required
checks and of the CLA branch are read from the workflow files.

Rulesets and code scanning need `main` on GitHub, and once the rulesets exist nobody can push to
`main` directly, an admin included. So the order for a new repository is:

1. `bun scripts/repo-settings.ts --apply` with no `main` yet: everything except the rulesets and code
   scanning, which it reports as skipped.
2. An organisation admin pushes the first commit of `main` (see below). No ruleset exists yet, so
   nothing blocks the push.
3. `bun scripts/repo-settings.ts --apply` again: it finds `main` and creates the rulesets for `main`,
   for version tags and for the `cla-signatures` branch, and turns on CodeQL.
4. From now on `main` changes only through pull requests. `cla.yml` runs from `main`, so the
   **CLA Check** status appears on pull requests opened after step 2.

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
