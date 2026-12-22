---
title: Install
description: Install DuckDock in one line from the command line on macOS, Linux or Windows, or as a desktop app.
---

# Install

DuckDock runs on your own machine. There are two ways to get it:

| Way | Systems | What you get |
|---|---|---|
| **The command line** | macOS, Linux, Windows | The `duckdock` command and the interface in your browser, started when you log in if you want. |
| **The desktop app** | macOS, Windows, Linux | One window with DuckDock inside. The server ships in the app. |

Both run the same DuckDock. The command line is the main way: one line installs it, `duckdock` starts it and
opens it in the browser, and it runs on a machine without a screen too. Pick the app if you prefer a window of
its own.

## Before you start

You need a model for the agents to think with. Any of these works, and you can add it after the install:

- **Claude Code** signed in on this machine (`claude`), including a Claude subscription;
- **Codex** signed in on this machine (`codex`);
- an **API key** from Anthropic or OpenAI;
- **OpenRouter**, **DeepSeek**, **Z.ai** or **Moonshot** with a key;
- an **OpenAI-compatible server**: vLLM, Groq, Mistral, Gemini, Azure OpenAI or another one;
- a **local model server**: Ollama or LM Studio.

[Providers and local models](../guides/providers-and-local-models.md) says what each needs, including the
context window a local model must have.

## The command line

One line installs DuckDock. Pick the block for your system.

**macOS and Linux:**

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh
```

**Windows** (PowerShell; no administrator rights needed):

```powershell
irm https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.ps1 | iex
```

Then start it:

```sh
duckdock
```

The installer:

1. Finds [Bun](https://bun.sh) 1.5 or newer, which DuckDock runs on, and installs it with Bun's own installer
   when it is missing (or upgrades an older one).
2. Downloads the newest stable release (`DuckDock-source.tar.gz`) and the release's `SHA256SUMS`, and stops
   without changing anything when the download does not match its checksum.
3. Unpacks it into a folder of its version, `versions/<version>`, installs its dependencies, builds the
   interface and points `current` at it. Two versions are kept, so the one that runs now stays until the
   next update.
4. Puts the `duckdock` command on PATH: `~/.local/bin/duckdock` on macOS and Linux, added to the startup file
   of your shell when that folder is not on PATH yet; `%LOCALAPPDATA%\DuckDock\bin\duckdock.cmd` on Windows,
   added to your user PATH. Open a new terminal for the change to take effect.

| System | DuckDock is kept in |
|---|---|
| macOS, Linux | `~/.local/share/duckdock` |
| Windows | `%LOCALAPPDATA%\DuckDock` |

Your data is not there: it is in `~/.duckdock` on every system (see [Configuration](../reference/configuration.md)).

### The first run

`duckdock` with no arguments does the rest, the first time and whenever something is still missing:

1. It checks the machine: Bun, git, the `claude` program and the data folder.
2. When DuckDock does not run yet, it asks whether to start it now and whenever you log in. Yes installs the
   background service (see [Start at login](./setup.md#start-at-login)); no runs DuckDock in this terminal
   until you press Ctrl+C.
3. It lists the setup steps without sending a request to the model; `duckdock setup` checks the agent connection
   with a real request.
4. It opens the interface in your browser, signed in, at the [introduction](./introduction.md).

Once everything is set up, `duckdock` in a terminal talks to the lead agent of the project in that folder, and
`duckdock dashboard` opens the interface. [`duckdock setup`](./setup.md) runs the first-run steps again with
options.

### Opening the interface in a browser

The interface does not let a browser in just because it runs on the same machine: task agents run there too.
The first run of `duckdock` opens it with a sign-in link, and later `duckdock dashboard` does the same. The link signs you
in once, and the browser stays signed in after that. A browser opened at the plain address, such as
`http://127.0.0.1:4401`, shows <Label>Open DuckDock</Label>: it opens the interface, signed in, in your
default browser. <Label>Another way</Label> shows the `duckdock dashboard` command and a field for the
contents of the file `local.key` in the data folder (`~/.duckdock`). `duckdock dashboard --no-open` only prints
the link, for a browser you open yourself. The desktop app signs its window in by itself. Settings › People
lists the browsers signed in on this machine and signs any of them out.

### Installer options

| `install.sh` | `install.ps1` | What it does |
|---|---|---|
| `--version <vX.Y.Z>` | `-Version <vX.Y.Z>` | Which release to install. Default: the newest stable release. |
| `--dir <folder>` | `-Dir <folder>` | Where to keep DuckDock. Default: the folder in the table above, or the `DUCKDOCK_DIR` variable. |
| `--bin-dir <folder>` | | Where to put the `duckdock` command. Default: `~/.local/bin`, or `DUCKDOCK_BIN_DIR`. |
| `--no-link` | | Do not put the `duckdock` command on PATH. |
| `--no-modify-path` | `-NoModifyPath` | Do not change the shell's startup file or the user PATH. |
| `-h`, `--help` | | Print the options. |

Pass options after `sh -s --` when you pipe the script:

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh -s -- --version v0.1.7
```

In PowerShell, download the script first to pass options:
`& ([scriptblock]::Create((irm https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.ps1))) -Version v0.1.7`.

`DUCKDOCK_DOWNLOAD_URL` makes the installer take `DuckDock-source.tar.gz` and `SHA256SUMS` from another folder
or server instead of the releases of the repository, for example a mirror inside your network.

## The desktop app

1. Download the package for your system from the
   [releases of the repository](https://github.com/duckdock-ai/duckdock/releases):

   | System | Package |
   |---|---|
   | macOS (Apple silicon) | `DuckDock-macOS-arm64.dmg` |
   | Windows | `DuckDock-Windows-Setup.exe` |
   | Linux | `DuckDock-Linux.AppImage` |

2. Install it:
   - **macOS:** open the `.dmg` and drag DuckDock into Applications.
   - **Windows:** run the installer. It installs for your user only and needs no administrator rights.
   - **Linux:** make the file executable (`chmod +x DuckDock-Linux.AppImage`) and run it.
3. Open DuckDock. The builds are not signed with a paid certificate yet, so the system asks once the first
   time: [Opening an unsigned build](./desktop.md#opening-an-unsigned-build) says what to press.

The app starts its server on a port of this machine, keeps that port for the next start, and opens the
[introduction](./introduction.md). Where it keeps its data and what it does when you close or quit it is in
[The desktop app](./desktop.md).

To build the app yourself from a clone, run `bun run desktop:build` (see `desktop/README.md` in the
repository).

## From a clone

To run DuckDock from a clone of the repository you need [Bun](https://bun.sh) 1.5.0 or newer and git:

```sh
git clone https://github.com/duckdock-ai/duckdock.git
cd duckdock
bun install
bun duckdock setup
```

In a clone every command is `bun duckdock …`. `bun duckdock link` puts `duckdock` on your PATH as a link to
that clone, and `duckdock link --remove` takes it away. To work on DuckDock itself, see
[Contributing](../project/contributing.md).

## Update

- **The desktop app** checks for a new version itself: see [Updates](../using/updates.md).
- **The command line:** run the installer again, or

  ```sh
  duckdock update
  ```

  `duckdock update` downloads the newest stable release, checks it against the release checksums, installs it
  next to the running version, switches `current` to it and restarts the background service when one is running.
  In a clone it takes the new commits of the branch the clone follows instead.
  `duckdock update status` only says whether there is something to update to. See the
  [CLI reference](../reference/cli.md#update).

The database is upgraded on the first start of a new version, after a copy of it is put into `backups/`. See
[Upgrades of the database](../reference/configuration.md#upgrades-of-the-database).

## Uninstall

- **macOS app:** choose <Label>Quit DuckDock</Label> in the menu bar and move the app from Applications to the Bin.
- **Windows:** choose <Label>Quit DuckDock</Label> in the tray and remove it in *Settings → Apps* of Windows.
- **Linux AppImage:** choose <Label>Quit DuckDock</Label> in the tray and delete the file.
- **Command line:** `duckdock service uninstall` stops DuckDock starting at login; then delete the folder DuckDock
  is kept in (`~/.local/share/duckdock`, or `%LOCALAPPDATA%\DuckDock` on Windows) and the `duckdock` command
  (`~/.local/bin/duckdock`; on Windows the `bin` folder goes with the rest).

Your data stays in place in every case. It is in the app's data folder (see
[Where the data lives](./desktop.md#where-the-data-lives)) or in `~/.duckdock`; delete that folder too to remove
everything, after a [backup](../reference/cli.md#backup) if you may want it back.

## Next

- Command line: run `duckdock`, then follow [the introduction](./introduction.md).
- Desktop app: [the introduction](./introduction.md).
