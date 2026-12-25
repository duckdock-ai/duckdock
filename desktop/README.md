# DuckDock desktop

The desktop app is an Electron shell around the DuckDock server. On start it runs the server
executable that ships inside the app on a loopback port, with its own data folder, waits
until the server answers and opens a window on it. The port is kept in `desktop-port.json` in the
data folder and used again on the next launch, so the window keeps one origin and what the interface
keeps in the browser storage (panel widths and the like) survives a restart. The server binds the port
itself and writes the port it got to `listening.json` in the data folder; when the kept port is taken
(`EADDRINUSE`) or reserved by Windows (`EACCES`, the port ranges Hyper-V and WinNAT exclude) it ends with
its own exit code, 75, and the app starts it again on port 0, so the system picks a free port, which
the app keeps instead (`src/app/serverPort.ts`, `src/app/serverProcess.ts`). The app never looks for a free
port itself and hands it over later, so no other program can take it in between. The server serves the built interface itself
(`DUCKDOCK_WEB_DIST`, `server/src/routes/interface.ts`), so the window, the API and the event
stream share one origin. Before the window opens, the app signs it in with a browser credential of its
own; a server that answers but cannot do that is a failed start too. A failed start, whatever the cause,
shows *DuckDock did not start* with the reason and the last lines the server wrote, writes the same to
`logs/desktop.log` and ends the app: it never stays running without a window. Closing the window leaves
DuckDock running in the menu bar (macOS) or the tray (Windows, Linux); **Quit** in that menu, or
starting the app again with `--quit`, stops the server. The menu bar icon on macOS is a monochrome
template image the system tints; Windows gets a coloured `.ico` with every size the taskbar asks for, and
Linux a coloured image (`TRAY_ICONS` in `src/app/bridge.ts`). On macOS the
Dock icon goes away only when the window is closed: a minimised, hidden or covered window keeps it
(macOS reports such a window to the app as hidden, so the app never reads that report as a close).
Only one copy runs at a time, and `duckdock://<path>` links open that path in the running app.

**Quitting.** Before it quits, the app asks the server what the agents are doing (the read command
`agent.working`: tasks with a running agent and answers the lead agents are writing). When something
runs, it shows the window and asks: *DuckDock is still working on N tasks. Quitting stops the agents
mid-task.* — **Keep running** or **Quit anyway**. Installing an update does not ask. The quit is held
only while there is a server process to stop (`src/app/quitGuard.ts`). The server runs in a process
group of its own (on Windows, as a process tree), and stopping it stops the agents and helpers it
started too: SIGTERM to the group (on Windows, closing the server's input, which runs the server's own
stop: it ends what it started and closes the database), up to 5 seconds for it to end, then SIGKILL
(on Windows, `taskkill /T /F` on its process tree) and up to 1 more second;
after that the app stops waiting and quits. Each step is written to `logs/desktop.log`
(`src/app/serverProcess.ts`).

**When the server stops by itself**, the window shows a page of the app's own instead of the dead
interface: *DuckDock's server stopped*, the last lines the server wrote, **Restart** (starts the
server again on the same port and opens the interface) and **Open log** (opens the `logs` folder).

The app writes how it ends to `logs/desktop.log` in its data folder, next to the server's log: the
start, the reason for a quit (**Quit** in the menu, or the app menu, the system or an update), the
server process exiting with its code or signal, a window or helper process that went away, an
uncaught error, the server failing to start, a window opening, every line the server writes to its
error output (so a crash of the server's runtime says why) and a second copy handing over to the running
one, each line with its time (`src/app/endings.ts`).

## Build

The build needs Bun 1.5.0 or newer. From the repository root:

```sh
bun install
bun run desktop:build
```

The build compiles the server with `bun build --compile` for the current platform, builds the
interface, bundles the main process and preload, and packages the app with electron-builder.
Next to the server executable (`Resources/server`) it stages the files the server reads at run
time: the built-in skills (`skills/`), the Claude Code program of the Agent SDK
(`node_modules/@anthropic-ai/claude-agent-sdk-<platform>-<arch>`) and the Playwright MCP server
with its packages (`node_modules/@playwright/mcp`, `playwright`, `playwright-core`). The app tells
the server where they are with `DUCKDOCK_SERVER_FILES`; started from source, the server finds them
in `server/` and its installed packages (`server/src/platform/serverFiles.ts`). A data file the server's own code needs, such as the model catalog, is imported (`with { type: 'json' }`) so the compiled executable carries it: a file read beside the source by `import.meta.url` is missing from the executable. For the same reason the Linux sandbox runner is not a script beside the executable: the executable runs it itself when started with `bwrap-run`. `server/test/compiledServer.test.ts` compiles the server, starts it and runs it in that mode as part of `bun run check`. Agents start the
Claude Code program by its path (`pathToClaudeCodeExecutable`), and the agents' browser runs the
server's own executable as Bun (`BUN_BE_BUN=1`) on Playwright's `cli.js`.
Packages land in `desktop/release/`:

| Platform | Package |
|---|---|
| macOS | `DuckDock-macOS-<arch>.dmg` and `DuckDock-macOS-<arch>.zip` |
| Windows | `DuckDock-Windows-Setup.exe` (NSIS) |
| Linux | `DuckDock-Linux.AppImage` |

Build each platform on that platform: the server executable and the agent runtime binary are
native. Nothing is published or uploaded by the build.

`bun run desktop:dev` runs the unpackaged app against the server started from source, with free
ports and the data folder `DUCKDOCK_HOME` (by default a folder in the system temp directory).

## Where the data lives

`DuckDock/data` in the system app-data folder: `~/Library/Application Support/DuckDock/data` on
macOS, `%APPDATA%\DuckDock\data` on Windows, `~/.config/DuckDock/data` on Linux. Setting
`DUCKDOCK_HOME` when starting the app uses that folder instead.

## Opening an unsigned build for the first time

The builds are not signed with a paid certificate, so the system asks once.

**macOS.** Open the `.dmg` and drag DuckDock into Applications. The first time, right-click
DuckDock in Applications and choose **Open**, then **Open** again in the dialog. If macOS only
offers to move it to the Bin: open **System Settings → Privacy & Security**, scroll to the note
about DuckDock and press **Open Anyway**. After that DuckDock opens normally.

**Windows.** Run the installer. When SmartScreen says "Windows protected your PC", press
**More info**, then **Run anyway**.

**Linux.** Make the AppImage executable (`chmod +x DuckDock-*.AppImage`) and run it.

## Updates

The app looks for new versions in the newest published release of `duckdock-ai/duckdock` on GitHub
(`src/app/feed.ts`, electron-updater's `github` provider, which reads `releases/latest` and the
release's `latest.yml`, `latest-mac.yml` or `latest-linux.yml`). `DUCKDOCK_UPDATE_URL` replaces it with
a plain folder of those files when starting the app (the `generic` provider), for trying a build
against a local feed. An app run from source (`desktop:dev`) reports updates as not configured.
`desktop:build --feed=<channel>` writes the update descriptions of that channel for a GitHub release:
`latest*.yml` for `--feed=latest`, `canary*.yml` for `--feed=canary` (electron-builder's
`publish.channel`; its github provider writes only the channel it is given). The release workflow builds
this way and attaches them to the release. `bun desktop/src/tools/smoke.ts`
checks a finished build: the packages are there and the packaged server answers `/healthz`, serves
the interface and signs a window in. With `--installed` it also installs the package the way a person does (the `.app` copied
out of the `.dmg` on macOS, the NSIS installer run silently with `/S` on Windows, the AppImage
extracted on Linux) and starts the installed server on a throwaway data folder; CI runs it this way on
every platform. On Windows it then runs `desktop/src/tools/appSmoke.ts`, which starts the installed
app itself on a throwaway data folder: with its kept port taken by another listener, and with it in a
range Windows excludes (`netsh int ipv4 show excludedportrange`, a range Windows set itself, not one an
administrator added: those still bind), the window must open on a free port, and after
`--quit`, or after the app is killed, no `duckdock-server.exe` may be left and nothing the app started may
still hold the data folder.

When it checks (`src/app/updates.ts`, the rules in `src/app/updatePlan.ts`):

- by itself, when **Check automatically** is on (the setting `desktop_update_check`, on by default):
  10 seconds after the interface first reports its settings, then every hour while the app runs, and
  when a window comes to the front and an hour has passed since the last check;
- whenever the person chooses **Check for updates** in *Settings → General → Updates* or in the menu
  bar or tray menu.

Every finished check leaves a line in `logs/desktop.log` of the data folder: where updates are read
from, the version found or that this one is the newest, and the whole error when a check fails. The
interface says only "Couldn't check for updates"; the reason is in that log.

**Get preview versions** (the setting `desktop_update_preview`, off by default) chooses the versions
offered (`updaterChannelOf` in `src/app/updatePlan.ts`). Off, the updater reads only `releases/latest`,
which GitHub never points at a draft or a pre-release, and its `latest*.yml`. On, it reads pre-releases
too (`allowPrerelease`) on the channel `canary`: the newest published canary `vX.Y.Z-canary.<stamp>` and
its `canary*.yml`. An older version is never offered (`allowDowngrade` stays off), so turning it off
keeps a canary until a newer stable version is out.

- **Windows and Linux (AppImage):** a new version downloads in the background; the app then offers
  **Restart to update**, and otherwise installs it on the next quit.
- **macOS:** an app without an Apple Developer ID cannot replace itself. The app shows that a new
  version is available with a **Download** button that opens the new `.dmg` of that release; the
  person installs it over the old copy, as on the first install.

The interface shows the state in *Settings → General → Updates* and, when a version is ready or
available, a notice in the lower right corner with the action and **Later** (put away until the next
version). The menu bar or tray menu shows the same state.

## Window

The window has no system title bar. In its place the interface draws one title strip, 40 px tall
and the same on every system: the duck and the name on a strip in the window's background colour,
with the content starting below it. The whole strip drags the window; double-clicking it zooms or
maximises as the system does.

- **macOS:** `titleBarStyle: 'hidden'` with `trafficLightPosition` centred in the strip; the
  traffic lights sit at its left and the strip leaves 86 px for them.
- **Windows and Linux:** `titleBarStyle: 'hidden'` with `titleBarOverlay` as tall as the strip: the
  system draws minimise, maximise and close at its right in the strip's colours, the strip leaves
  138 px for them, and the interface sends new colours when the theme changes.
- In full screen the window controls are hidden and so is the strip.

The interface marks the root element with `data-desktop="mac" | "win" | "linux"`,
`data-desktop-full` in full screen, `data-title-strip` while the strip shows, and the variables
`--title-strip` (its height) and `--desktop-inset` (the room for the window controls)
(`web/src/platform/desktop.tsx`); the rules are at the end of `web/src/styles/shell.css`, and screens
that cover the window (the boot screen, a diagram or a change shown full size) start below the strip.
In a browser none of this is set and nothing changes.

## What the shell gives the interface

The preload puts one object on `window.duckdockDesktop` (types in `src/app/bridge.ts`). It is there
only inside the app, so the interface checks for it before using it.

| Member | What it does |
|---|---|
| `platform` | `'mac'`, `'win'` or `'linux'` |
| `titleBar.side`, `titleBar.inset`, `titleBar.strip`, `titleBar.fullScreen` | Where the window controls are (`left` on macOS, `right` elsewhere), how much width they need in the title strip in CSS pixels, the strip's height (both 0 in full screen) and whether the window is in full screen |
| `titleBar.current()` | The title bar as it is now |
| `titleBar.watch(listener)` | Calls `listener` with the new title bar when the window enters or leaves full screen; returns a function that stops it |
| `titleBar.setColors({ color, symbolColor })` | Repaints the Windows/Linux window controls to match the strip; colours as `#hex` or `rgb()`; does nothing on macOS |
| `version()` | The app version |
| `update.state()` | The update state (below) |
| `update.check()` | Checks the feed now and returns the new state |
| `update.apply()` | macOS: opens the download; Windows/Linux: restarts into the downloaded version |
| `update.configure({ automatic, prerelease })` | Passes the update settings; the first call starts the checks the app makes by itself |
| `update.watch(listener)` | Calls `listener` on every state change; returns a function that stops it |
| `chooseFolder()` | The system folder picker; the chosen path, or `null` |
| `server.restart()`, `server.openLog()` | Only for the page about the stopped server: start the server again, open the logs folder |

The update state is one of `unconfigured`, `idle`, `checking`, `current { version, checkedAt }`,
`available { version, download }` (macOS), `downloading { version, percent }`,
`ready { version }` and `failed { message }`.

Calls are answered only for the page served by the app's own server; `server.*` only for the
page about the stopped server while the server is down.
