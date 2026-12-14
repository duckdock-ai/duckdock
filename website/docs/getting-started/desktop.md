---
title: The desktop app
description: How the DuckDock app runs its server, where it keeps its data, how to open an unsigned build the first time and how it updates.
---

# The desktop app

The desktop app is DuckDock in a window of its own. It carries the DuckDock server inside: on start it runs
the server on a free port of this machine, with its own data folder, waits until it answers and opens the
window on it. The interface, the API and the event stream share that one address.

## The window and the tray

- **Closing the window** leaves DuckDock running in the menu bar (macOS) or the tray (Windows, Linux), so
  tasks go on. **Quit** in that menu stops the server.
- **One copy at a time.** Opening DuckDock again brings the running window forward.
- **Links.** A `duckdock://<path>` link opens that place in the running app.
- The window has no system title bar. On macOS the window buttons sit at the top of the left rail; on Windows
  and Linux they are drawn at the top right in the colours of the theme.

## Where the data lives

| System | Folder |
|---|---|
| macOS | `~/Library/Application Support/DuckDock/data` |
| Windows | `%APPDATA%\DuckDock\data` |
| Linux | `~/.config/DuckDock/data` |

The folder holds the same things as the data folder of a command-line install: the database, the working
copies of tasks, backups, logs. Its parts are listed in [The data folder](../reference/configuration.md#the-data-folder).

Starting the app with `DUCKDOCK_HOME` set uses that folder instead. The app and a command-line install do not
share data unless you point both at the same folder; never run both on one folder at the same time.

If the server does not start, the app says "DuckDock did not start" and shows the last lines of the server's
log. The full log is in `logs/` inside the data folder; see [Troubleshooting](../reference/troubleshooting.md).

## Opening an unsigned build

The builds are not signed with a paid certificate yet, so the system asks once.

**macOS.** Open the `.dmg` and drag DuckDock into Applications. The first time, right-click DuckDock in
Applications and choose **Open**, then **Open** again in the dialog. If macOS only offers to move it to the
Bin: open **System Settings → Privacy & Security**, scroll to the note about DuckDock and press
**Open Anyway**. After that DuckDock opens normally.

**Windows.** Run the installer. When SmartScreen says "Windows protected your PC", press **More info**, then
**Run anyway**.

**Linux.** Make the AppImage executable (`chmod +x DuckDock-Linux.AppImage`) and run it. Some distributions need
the FUSE 2 library (`libfuse2`) to run an AppImage.

## Updates {#updates}

The app looks for a new version a few seconds after it starts and then once a day, while **Check
automatically** is on in *Settings → General → Updates*. **Check for updates** there, or in the menu bar or
tray menu, checks at once. The same place shows the version you run and how the check or the download is
going.

- **Windows and Linux (AppImage):** the new version downloads in the background, and the app offers
  **Restart to update**. Otherwise it installs on the next quit.
- **macOS:** an app without an Apple Developer ID cannot replace itself. The app says that a new version is
  available and **Download** opens its `.dmg`; install it over the old copy, as on the first install.

When a version is ready or available, a small notice in the corner offers the same action; **Later** puts it
away until the next version.

Only published stable versions are offered, never a draft. **Get preview versions** also offers the canary
builds of `main`, published about once a day as pre-releases and tested less. Turned off again, the app keeps
its preview version until a newer stable version is out. An app built from source says that it gets no updates;
`DUCKDOCK_UPDATE_URL` sets another feed when starting it.

DuckDock installed with the command line updates with `duckdock update`; its *Settings → General* says so.

## What the app needs from the machine

Nothing to start: the server, the interface, the Claude Code program the agents run on and the browser server
for agents are inside the app. What you add yourself:

- a model, connected in the introduction or under *Models*;
- **git**, for projects in a git repository (a plain folder and a project without a folder work without it);
- the programs a feature names when you use it: `gh` for the pull request steps, and Java 11 or newer for the
  model check (it tries every order of events and shows where the code breaks its own rules). *Settings →
  General* lists what is ready on this machine.

## The command line next to the app

The app does not put the `duckdock` command on your PATH. To use the command line against the app's
DuckDock, install the command line as well and set `DUCKDOCK_URL` to the address the app's server listens on,
or simply use the command line's own DuckDock.

## Next

[The introduction](./introduction.md) walks you through connecting a model and adding a project.
