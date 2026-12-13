# DuckDock desktop

The desktop app is an Electron shell around the DuckDock server. On start it runs the server
executable that ships inside the app on one free loopback port, with its own data folder, waits
until the server answers and opens a window on it. The server serves the built interface itself
(`DUCKDOCK_WEB_DIST`, `server/src/routes/interface.ts`), so the window, the API and the event
stream share one origin. Closing the window leaves DuckDock running in the
menu bar (macOS) or the tray (Windows, Linux); **Quit** in that menu stops the server. Only one copy
runs at a time, and `duckdock://<path>` links open that path in the running app.

## Build

From the repository root:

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
in `server/` and its installed packages (`server/src/platform/serverFiles.ts`). Agents start the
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

The update feed is `UPDATE_FEED_URL` in `src/app/feed.ts` (empty for now: the app reports updates
as not configured). `DUCKDOCK_UPDATE_URL` overrides it when starting the app. When the feed is set,
`desktop:build` also writes the update descriptions (`latest.yml`, `latest-mac.yml`,
`latest-linux.yml`) next to the packages; they go on the feed together with the packages. With the
feed empty, `bun desktop/src/tools/build.ts --feed-files` writes them anyway, describing the files
of a GitHub release of this repository; the release workflow builds this way and attaches them to
the draft release, so the feed can later serve the same files. `bun desktop/src/tools/smoke.ts`
checks a finished build: the packages are there and the packaged server answers `/healthz` and serves
the interface. With `--installed` it also installs the package the way a person does (the `.app` copied
out of the `.dmg` on macOS, the NSIS installer run silently with `/S` on Windows, the AppImage
extracted on Linux) and starts the installed server on a throwaway data folder; CI runs it this way on
every platform.

- **Windows and Linux (AppImage):** the app checks on start and from the tray menu, downloads a new
  version in the background and offers **Restart to update**; it also installs on the next quit.
- **macOS:** an app without an Apple Developer ID cannot replace itself. The app checks the feed
  and shows "An update is available" with a **Download** button that opens the new `.dmg`; the
  person installs it over the old copy, as on the first install.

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
| `update.watch(listener)` | Calls `listener` on every state change; returns a function that stops it |
| `chooseFolder()` | The system folder picker; the chosen path, or `null` |

The update state is one of `unconfigured`, `idle`, `checking`, `current { version }`,
`available { version, download }` (macOS), `downloading { version, percent }`,
`ready { version }` and `failed { message }`.

Calls are answered only for the page served by the app's own server.
