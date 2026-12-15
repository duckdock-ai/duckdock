---
title: Install
description: Install DuckDock as a desktop app on macOS, Windows or Linux, or from the command line on macOS and Linux.
---

# Install

DuckDock runs on your own machine. There are two ways to get it:

| Way | Systems | What you get |
|---|---|---|
| **The desktop app** | macOS, Windows, Linux | One window with DuckDock inside. The server ships in the app; nothing else to install. |
| **The command line** | macOS, Linux | The `duckdock` command and the interface in your browser, with an optional background service. |

Both run the same DuckDock. Pick the app if you want to start quickly, the command line if you want DuckDock
to run as a service of the system or on a machine without a screen.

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

## The command line

The installer needs **git** and [**Bun**](https://bun.sh) 1.3 or newer. It refuses any system other than
macOS and Linux.

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh
duckdock setup
```

The installer:

1. Checks that git and Bun are present and that Bun is 1.3 or newer.
2. Clones DuckDock into `~/.duckdock/app`, or fetches into it when it is already there.
3. Takes the newest stable release tag (`vX.Y.Z`, never a release candidate or a canary), or `main` when
   there is no release yet.
4. Runs `bun install --frozen-lockfile` and builds the interface.
5. Links the `duckdock` command into Bun's folder of programs.

It ends by naming the next step: [`duckdock setup`](./setup.md), which checks the machine, starts DuckDock
and opens the interface.

### Opening the interface in a browser

The interface does not let a browser in just because it runs on the same machine: task agents run there too.
`duckdock setup` opens it with a sign-in link, and later `duckdock dashboard` does the same. The link signs you
in once, and the browser stays signed in after that. A browser opened at the plain address, such as
`http://127.0.0.1:4401`, shows <Label>Open DuckDock</Label>: it opens the interface, signed in, in your
default browser. <Label>Another way</Label> shows the `duckdock dashboard` command and a field for the
contents of the file `local.key` in the data folder (`~/.duckdock`). `duckdock dashboard --no-open` only prints
the link, for a browser you open yourself. The desktop app signs its window in by itself. Settings › People
lists the browsers signed in on this machine and signs any of them out.

### Installer options

Pass options after `sh -s --` when you pipe the script, or run `sh install.sh` from a download.

| Option | What it does |
|---|---|
| `--version <tag\|branch>` | What to install. Default: the newest stable release, or `main` when there is none. |
| `--dir <folder>` | Where to keep DuckDock. Default: `~/.duckdock/app`, or the `DUCKDOCK_DIR` variable. |
| `--bin-dir <folder>` | Where to put the `duckdock` command. Default: Bun's folder of programs. |
| `--no-link` | Do not put the `duckdock` command on PATH. |
| `-h`, `--help` | Print the options. |

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh -s -- --dir ~/tools/duckdock
```

Two environment variables change the defaults: `DUCKDOCK_DIR` (the folder) and `DUCKDOCK_REPO` (the address the
installer clones from).

The installer stops without changing anything when the folder exists and is not a DuckDock checkout, or when
the checkout has changes of its own.

## From a clone

To run DuckDock from a clone of the repository:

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

  `duckdock update` takes the newest stable release (or the new commits of the branch the checkout follows), installs
  dependencies, builds the interface and restarts the background service when one is running.
  `duckdock update status` only says whether there is something to update to. See the
  [CLI reference](../reference/cli.md#update).

The database is upgraded on the first start of a new version, after a copy of it is put into `backups/`. See
[Upgrades of the database](../reference/configuration.md#upgrades-of-the-database).

## Uninstall

- **macOS app:** choose <Label>Quit DuckDock</Label> in the menu bar and move the app from Applications to the Bin.
- **Windows:** choose <Label>Quit DuckDock</Label> in the tray and remove it in *Settings → Apps* of Windows.
- **Linux AppImage:** choose <Label>Quit DuckDock</Label> in the tray and delete the file.
- **Command line:** `duckdock server uninstall` removes the background service; then delete `~/.duckdock/app`.

Your data stays in place in every case. It is in the app's data folder (see
[Where the data lives](./desktop.md#where-the-data-lives)) or in `~/.duckdock`; delete that folder too to remove
everything, after a [backup](../reference/cli.md#backup) if you may want it back.

## Next

- Desktop app: [the introduction](./introduction.md).
- Command line: [`duckdock setup`](./setup.md).
