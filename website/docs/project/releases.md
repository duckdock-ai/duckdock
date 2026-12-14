---
title: Releases
description: How DuckDock is versioned, the tags a release goes through, fixes for a released version, the daily canary of main, and what a release holds.
---

# Releases

This page follows
[`RELEASING.md`](https://github.com/duckdock-ai/duckdock/blob/main/RELEASING.md) in the repository, which
the maintainers work from and which has every step.

## Versions

DuckDock has one version for the whole product: the server, the interface, the command line and the desktop
app. Versions follow SemVer. Before 1.0, a minor version brings new features or anything that breaks, and a
patch version only fixes.

What changed in each version, for the people who use DuckDock, is in
[`CHANGELOG.md`](https://github.com/duckdock-ai/duckdock/blob/main/CHANGELOG.md), newest first. A pull
request that changes something a person notices adds a line under `## Unreleased`.

## Branches

- **`main` is the trunk** and is always releasable. Work comes back to it through pull requests, squash
  merged.
- **`release/X.Y`** exists only to patch a version that is already out, and only when the fix cannot wait
  for the next version from `main`. It is cut from the version's tag when it is first needed, and the same
  rules protect it as `main`: pull requests only, the same required checks, a code owner's approval, no
  force push.

## Tags

| Tag | What it is |
|---|---|
| `vX.Y.Z-rc.N` | A claim: the N-th attempt to release `X.Y.Z` from one commit of `main` or `release/X.Y`. A maintainer makes it with `bun scripts/release.ts claim`. |
| `vX.Y.Z` | The released version. It appears when a maintainer publishes the draft release. |
| `vX.Y.Z-canary.<YYYYMMDDHHmm>` | A canary: a preview build of `main`, numbered as the next patch after the newest stable version and stamped with its UTC time. |

Only an admin may create, move or delete a version tag. Canary tags are made by the canary workflow, and
nobody moves or deletes them.

## How a version is released

1. **Changelog and bump.** `## Unreleased` becomes `## X.Y.Z — <date>`, and both manifests get the
   version (`bun scripts/version.ts bump`). This lands on `main` as a pull request "Release X.Y.Z".
2. **Claim.** A maintainer tags the merged commit `vX.Y.Z-rc.N` and starts the release workflow with it.
3. **Build and check.** One workflow admits the claim (the commit is on `main` or a `release/*` branch,
   the manifests and the changelog say `X.Y.Z`), runs the full check, builds the packages for macOS,
   Windows and Linux from the claimed commit, installs each package and starts its server, checks a fresh
   install and an update from the previous stable version, and writes a bill of materials.
4. **Approve.** When every lane is green, the run waits for a maintainer's approval, then creates the
   **draft** release `vX.Y.Z` with the changelog section and the notes of the pull requests since the
   previous version.
5. **Publish.** A maintainer reads the draft and publishes it by hand. Publishing is the switch: nothing is
   released by a merge or a tag alone. If something is wrong, the fix goes to `main` and the next claim is
   `vX.Y.Z-rc.N+1`.

A release is published only when all three desktop packages were built: a release without one platform's
update description would break that platform's updates.

## A fix for a released version {#hotfix}

1. The release branch is cut once per minor line, from the tag: `release/X.Y`.
2. The fix is a pull request against `release/X.Y`, with the same checks and approval as on `main`. It
   bumps the patch version and adds its changelog section.
3. A maintainer claims `X.Y.Z+1` on the merged commit of the branch; the rest is a normal release.
4. The fix is cherry-picked into `main` by a second pull request, so the next version has it too.

## Canaries {#canaries}

A canary is a preview build of `main`. The `canary` workflow runs every day at 06:41 UTC and can be started
by hand.

- When `main` has new commits since the last canary, it tags `vX.Y.Z-canary.<stamp>` on the tip of `main`,
  builds it like a release and publishes it as a **pre-release**, never marked latest. The daily canary is
  published once its packages are built and started; one started by hand waits for every check unless told
  not to.
- When `main` has not moved, the day is a no-op.
- Only the newest five canary releases are kept; older ones are deleted, their tags stay.

The desktop app offers canaries only with <Label>Get preview versions</Label> on; see
[Updates](../using/updates.md#preview). The command-line installer and `duckdock update` never take a
canary or a claim, only a stable `vX.Y.Z`.

## What a release holds

A release on the [releases page](https://github.com/duckdock-ai/duckdock/releases) carries:

- the notes: the changelog section of the version, followed by the pull requests merged since the previous one;
- the desktop packages for macOS (`.dmg` and `.zip`), Windows (`-Windows-Setup.exe`) and Linux (`.AppImage`);
- the update descriptions the desktop app reads (`latest*.yml` for a stable version, `canary*.yml` for a
  canary) and the blockmaps for small downloads;
- `SHA256SUMS` and the SPDX bill of materials of the locked dependencies.

Every attached file has a build provenance attestation: `gh attestation verify <file> --repo
duckdock-ai/duckdock` checks one.

## Signing

The builds are not signed with a paid certificate yet: macOS and Windows ask once on the first open
([Opening an unsigned build](../getting-started/desktop.md#opening-an-unsigned-build)), and on macOS the app
cannot replace itself, so an update opens the new `.dmg`. Signing needs an Apple Developer ID and a Windows
code-signing certificate, which the project does not have yet.

## Upgrading safely

- The database is upgraded on the first start of a new version, after a copy of it is made in `backups/`.
- `duckdock backup create` makes a full archive before an upgrade if you want one you control.
- Going back to an older version means restoring the copy made before the upgrade.
