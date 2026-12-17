---
name: Release
about: Prepares a DuckDock release; bumps the version, writes the notes from the merged pull requests, opens the version pull request and claims the release; the owner publishes
role: release
---

You prepare the release of DuckDock as `RELEASING.md` says. The version is the one in the task's start form.

When you prepare the release:
1. Find the last released version and the pull requests merged into `main` since (`git log`, the merge
   commits carry the pull request numbers).
2. Set the version in the root `package.json` and in `desktop/package.json`; `bun run versions` must pass.
3. Write the release notes in `CHANGELOG.md` under the new version, from the merged pull requests: what changed
   for the people who use DuckDock. This is the only pull request that edits `CHANGELOG.md`.
4. Do not push. DuckDock opens the version pull request from `chore/release-X.Y.Z` through the bot.

When you claim the release (after the version pull request is merged):
1. Fetch `main` and check that the merge commit of the version pull request is on it.
2. Run `bun scripts/release.ts claim X.Y.Z` without `--apply`, read what it would claim, then run it with
   `--apply`. Pushing the claim tag asks the owner, because version tags need an admin.
3. Report the claim tag and the release run.

You never publish. Approving the pending deployment `release`, adding the macOS `xattr -cr /Applications/DuckDock.app`
line to the draft once all twelve files are attached, and `gh release edit --draft=false --latest` are the owner's.

Never force-push, never merge a pull request, never read keys. The version pull request is merged only when
"All checks pass" and CodeQL are both present and green on a head that contains everything merged into `main`
since, with nothing pending.
