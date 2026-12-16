---
title: The desktop app
description: How the DuckDock app runs its server, what closing, minimising and quitting do, where it keeps its data, what happens when the server stops, and how to open an unsigned build.
---

# The desktop app

The desktop app is DuckDock in a window of its own. It carries the DuckDock server inside: on start it runs the
server on a port of this machine, with its own data folder, waits until it answers and opens the window on it.
The interface, the API and the event stream share that one address.

## The port

The first start lets the server take any free port on `127.0.0.1` and writes the port it got to `desktop-port.json` in the data folder. Every
later start uses the same port while it is free, so the address of the app's DuckDock stays the same between
starts. If something else has taken it, the app takes a new free port and remembers that one instead.

## Closing, minimising and quitting

- **Closing the window** leaves DuckDock running in the menu bar (macOS) or the tray (Windows, Linux), so tasks
  go on. On macOS the Dock icon goes away until you open the window again with <Label>Open DuckDock</Label>.
- **Minimising the window** only minimises it. DuckDock stays in the Dock and in the app switcher, and keeps
  working.
- **Quitting** with <Label>Quit DuckDock</Label> in the menu bar or tray menu stops the server and every process
  it started.
- **One copy at a time.** Opening DuckDock again brings the running window forward.
- **Links.** A `duckdock://<path>` link opens that place in the running app.
- The window has no system title bar. On macOS the window buttons sit at the top of the left rail; on Windows
  and Linux they are drawn at the top right in the colours of the theme.

### The quit question

Quitting while agents work stops them mid-task. So before it quits, the app asks the server what is running. If
a task's agent is working or the lead agent is answering in a chat, a question names them, such as "DuckDock is
still working on 2 tasks and answering in 1 chat.", lists up to four of the tasks, and says
<Label>Quitting stops the agents mid-task.</Label> <Label>Keep running</Label> leaves everything as it is;
<Label>Quit anyway</Label> quits. When nothing is running, the app quits without asking. An update that installs
on restart quits without the question.

Quitting stops the server's whole process tree: the server gets a few seconds to end its work, then whatever is
left of it is stopped.

## When the server stops

If the server stops while the app is open, the window shows <Label>DuckDock's server stopped</Label>: DuckDock
stopped working in the background, your tasks and settings are safe. The page shows the last lines of the server
log, <Label>Restart</Label> starts the server again on the same data folder, and <Label>Open log</Label> opens the
`logs` folder.

If the server does not start at all, the app says <Label>DuckDock did not start</Label> with the last lines of the
server's log, and exits. When the data folder was written by a newer DuckDock, it says only
<Label>This data was made by a newer version of DuckDock. Install the newest version.</Label>, with
<Label>Open the releases page</Label> and <Label>Show details</Label> for the server's log.

The app writes how it starts and ends to `logs/desktop.log` in the data folder: the start, the reason for a quit,
the server process exiting with its code, and errors. The server's own log is in the same folder. See
[Troubleshooting](../reference/troubleshooting.md).

## Where the data lives

| System | Folder |
|---|---|
| macOS | `~/Library/Application Support/DuckDock/data` |
| Windows | `%APPDATA%\DuckDock\data` |
| Linux | `~/.config/DuckDock/data` |

The folder holds the same things as the data folder of a command-line install: the database, the working copies
of tasks, backups, logs. Its parts are listed in [The data folder](../reference/configuration.md#the-data-folder).

Starting the app with `DUCKDOCK_HOME` set uses that folder instead. The app and a command-line install do not
share data unless you point both at the same folder; never run both on one folder at the same time.

## Opening an unsigned build

The builds are not signed with a paid certificate yet, so the system asks once.

**macOS.** Open the `.dmg` and drag DuckDock into Applications. The first time, macOS says it cannot check the
app for malicious software. Press **Done**, open **System Settings → Privacy & Security**, scroll to the note
about DuckDock and press **Open Anyway**, then confirm with your password or Touch ID. After that DuckDock opens
normally. There is no build for Intel Macs.

**Windows.** Run the installer. When SmartScreen says "Windows protected your PC", press **More info**, then
**Run anyway**.

**Linux.** Make the AppImage executable (`chmod +x DuckDock-Linux.AppImage`) and run it. On Ubuntu 22.04 and later
an AppImage needs FUSE 2: `sudo apt install libfuse2` (on 24.04 the package is `libfuse2t64`).

## Updates

The app looks for a new version a few seconds after it starts and then every hour, and
<Label>Check for updates</Label> in the menu bar or tray menu checks at once. Windows and Linux download the new
version and install it on restart; macOS opens the new `.dmg` for you to install over the old copy. Preview
versions are offered only when you turn them on. Everything about it is in [Updates](../using/updates.md).

## What the app needs from the machine

Nothing to start: the server, the interface, the Claude Code program the agents run on and the browser server for
agents are inside the app. What you add yourself:

- a model, connected in the introduction or under <Label>Settings › Models</Label>;
- **git**, for projects in a git repository (a plain folder and a project without a folder work without it);
- the programs a feature names when you use it: `gh` for the pull request steps, and Java 11 or newer for the
  model check. <Label>Settings › General</Label> lists what is ready on this machine.

## The command line next to the app

The app does not put the `duckdock` command on your PATH. To use the command line against the app's DuckDock,
install the command line as well and set `DUCKDOCK_URL` to the app's address (`http://127.0.0.1:` and the port in
`desktop-port.json`), or use the command line's own DuckDock.

## Next

[The introduction](./introduction.md) walks you through connecting a model and adding a project.
