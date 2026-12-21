---
title: Updates
description: How the desktop app finds and installs a new version, the preview channel, and how a server installed from the command line is updated.
---

# Updates

DuckDock has one version for the whole product. The desktop app looks for a new one on the
[releases page](https://github.com/duckdock-ai/duckdock/releases) of the repository; a server installed
from the command line is updated with `duckdock update`.

## Coming from 0.1.0

DuckDock 0.1.0 was built without an update address: it reports that it gets no updates and never finds
0.1.1. Download 0.1.1 by hand from the [releases page](https://github.com/duckdock-ai/duckdock/releases)
and install it over 0.1.0, as described in [Install](../getting-started/install.md). Your projects, tasks
and settings stay: they live in the data folder, not in the app. From 0.1.1 on the app finds new versions
itself.

A few things change once with 0.1.1:

- Browsers signed in before must sign in again. Open DuckDock with <Label>Open DuckDock</Label> on the sign-in
  screen or with `duckdock dashboard`.
- Claude Code agents no longer reach ports of this machine, and sandboxed runs reach no unix socket unless it is
  listed. See [Allowed hosts](../concepts/isolation.md#allowed-hosts) and
  [Unix sockets](../concepts/isolation.md#unix-sockets).
- The daily token caps of connections are gone; set a budget on the connection in <Label>Settings › Models</Label>
  instead.
- Claude Code 2.1.327 or newer is needed. The app ships one; a server run from a checkout gets it with
  `duckdock update`.

The [changelog](https://github.com/duckdock-ai/duckdock/blob/main/CHANGELOG.md) lists everything else.

## Where to see the version

- In the sidebar, under the screens, a download mark appears as soon as a newer version is found. Its
  label says <Label>DuckDock 0.1.2 is available</Label> (or ready, on Windows and Linux), and pressing it shows
  the next step: <Label>Download</Label> or <Label>Restart to update</Label>. It stays until you update.
- At the bottom of the settings home, a line such as <Label>DuckDock 0.1.1</Label> shows the version of this app.
  When a newer one is found, a button next to it says so and opens <Label>Settings › General</Label>.
- <Label>Settings › General</Label> has the group <Label>Updates</Label>: the version, the state of the
  last check, and the button for the next step.
- The menu bar (macOS) or tray (Windows, Linux) menu has <Label>Check for updates</Label>, and shows the
  same state: <Label>Checking for updates…</Label>, <Label>DuckDock is up to date</Label>, a download in
  progress, or <Label>Restart to update to 0.1.2</Label>.

## How the app updates

The app reads the GitHub releases of DuckDock. It never sees a draft, and it never offers an older
version than the one it runs.

1. **It checks.** With <Label>Check automatically</Label> on (the default), the app checks a few seconds
   after it starts, then every hour while it runs; it also checks when its window comes forward and an
   hour has passed since the last check. <Label>Check for updates</Label> checks at once, whatever the setting.
2. **It gets the new version.** What happens next depends on the system:
   - **Windows and Linux** download the new version by themselves. The row shows the progress, then
     <Label>Version 0.1.2 is downloaded and installs on restart</Label>. Press
     <Label>Restart to update</Label>, or just quit: the update installs when DuckDock closes.
   - **macOS.** The builds are not signed yet, so the app cannot replace itself. It shows
     <Label>DuckDock 0.1.2 is available: download it and install it over this one</Label>;
     <Label>Download</Label> opens the `.dmg` of the new version in your browser. Install it as the first
     time: drag DuckDock into Applications over the old one. If macOS then will not open it, run the line
     the app shows under <Label>Opening an unsigned version</Label> in Terminal:

     ```sh
     xattr -dr com.apple.quarantine /Applications/DuckDock.app
     ```
3. **It tells you.** A small notice in the corner of the window says that a version is available or ready.
   <Label>Later</Label> puts it away for that version; the mark in the sidebar and the row in Settings stay.

Restarting to update does not ask whether to stop the work in progress, as a normal quit does: the
update installs, and the server starts again with the new version. Tasks that were running are stopped,
as on any quit. Pick a calm moment.

If the check fails, the row says <Label>Couldn't check for updates</Label>, and the app tries again on the next
hour. The whole error is in `logs/desktop.log` of the data folder, next to a line for every check. A build made from source says <Label>This build gets no updates: it was built from source</Label>.

## Preview versions {#preview}

<Label>Get preview versions</Label> is off by default. Turned on, the app also takes the canary builds of
`main`: a new one about once a day, published as a pre-release and tested less than a stable version.
Turning it on checks again at once.

- With it off, the app reads only the newest stable release, so a canary never reaches you.
- With it on, the app reads the newest canary and its own update description (`canary*.yml`).
- Turning it off again does not take you back: the app keeps the canary it has until a stable version
  newer than it is out.

How canaries are made is on [Releases](../project/releases.md#canaries). Report what breaks in a canary as
an issue, with its version from the settings home.

Both switches are settings of the server: <Setting>desktop_update_check</Setting> and
<Setting>desktop_update_preview</Setting> (see [Configuration](../reference/configuration.md#settings)).

## A server installed from the command line

A DuckDock installed with `install.sh` or `install.ps1` has no update button. <Label>Settings › General</Label> shows
<Label>How to update</Label> with the command to run on the machine DuckDock runs on:

```sh
duckdock update
```

It takes the newest stable version (`vX.Y.Z`), never a candidate or a canary, checks the download against
the release's `SHA256SUMS`, installs it next to the running version with its dependencies and interface,
switches to it and restarts the service. `duckdock update --dry-run` says what it would do. See
[`duckdock update`](../reference/cli.md#update).

## Before you update

- The database is upgraded on the first start of the new version, after a copy of it is made in
  `backups/` ([Upgrades of the database](../reference/configuration.md#upgrades-of-the-database)).
- Going back to an older version means restoring that copy.
