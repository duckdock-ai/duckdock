---
title: Releases
description: How DuckDock is versioned, what a release holds, where the changelog is and how the desktop app learns about a new version.
---

# Releases

This page follows
[`RELEASING.md`](https://github.com/duckdock-ai/duckdock/blob/main/RELEASING.md) in the repository, which
the maintainers work from.

## Versions

DuckDock has one version for the whole product: the server, the interface, the command line and the desktop
app. Versions follow SemVer. Before 1.0, a minor version brings new features or anything that breaks, and a
patch version only fixes.

Each version is a tag `vX.Y.Z` on a commit of `main`, or of a release branch `release/X.Y` when an older
version gets a fix. Before it, a maintainer claims the version with a tag `vX.Y.Z-rc.N`; the claim is built and
checked, and is never published.

A **canary** `vX.Y.Z-canary.<YYYYMMDDHHmm>` is a preview build of `main`, the next patch after the newest
stable version, cut about once a day and published as a pre-release. The newest five are kept.

What changed in each version, for the people who use DuckDock, is in
[`CHANGELOG.md`](https://github.com/duckdock-ai/duckdock/blob/main/CHANGELOG.md), newest first.

## What a release holds

A release on the [releases page](https://github.com/duckdock-ai/duckdock/releases) carries:

- the notes: the changelog section of the version, followed by the pull requests merged since the previous one;
- the desktop packages for macOS (`.dmg` and `.zip`), Windows (`-Windows-Setup.exe`) and Linux (`.AppImage`);
- the update descriptions the desktop app reads (`latest.yml`, `latest-mac.yml`, `latest-linux.yml`) and the
  blockmaps for small downloads.

The packages are built by CI on each system from the claimed commit, after the full check passed. A release is
created as a draft after a maintainer's approval and published by a maintainer by hand; nothing is published by
a merge or a tag alone. A canary carries the same files, with `canary.yml`, `canary-mac.yml` and
`canary-linux.yml` instead of the `latest` ones.

The command-line installer and `duckdock update` take the newest stable version, never a claim or a canary.

## Updates of the desktop app

The app reads the newest published release that is not a pre-release; with **Get preview versions** on, the
newest canary. Windows and Linux download it and install
it on quit or on **Restart to update**; macOS, unsigned, shows the new version and opens its `.dmg`. See
[Updates](../getting-started/desktop.md#updates).

## Signing

The builds are not signed with a paid certificate yet: macOS and Windows ask once on the first open
([Opening an unsigned build](../getting-started/desktop.md#opening-an-unsigned-build)). Signing needs an
Apple Developer ID and a Windows code-signing certificate, which the project does not have yet.

## Upgrading safely

- The database is upgraded on the first start of a new version, after a copy of it is made in `backups/`.
- `duckdock backup create` makes a full archive before an upgrade if you want one you control.
- Going back to an older version means restoring the copy made before the upgrade.
