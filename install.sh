#!/bin/sh
set -eu

RELEASES="${DUCKDOCK_RELEASES:-https://github.com/duckdock-ai/duckdock/releases}"
DOWNLOAD="${DUCKDOCK_DOWNLOAD_URL:-}"
DIR="${DUCKDOCK_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/duckdock}"
BIN_DIR="${DUCKDOCK_BIN_DIR:-$HOME/.local/bin}"
VERSION=""
LINK=1
EDIT_PATH=1
BUNDLE="DuckDock-source.tar.gz"
SUMS="SHA256SUMS"
LAUNCHER_MARK="DUCKDOCK_LAUNCHER=1"
BUN_NEEDED_MAJOR=1
BUN_NEEDED_MINOR=3
KEEP_VERSIONS=2

say() { printf '%s\n' "$1"; }
step() { printf '→ %s\n' "$1"; }
fail() { printf 'DuckDock was not installed: %s\n' "$1" >&2; [ -z "${2:-}" ] || printf 'Next step: %s\n' "$2" >&2; exit 1; }

usage() {
  say "Install or update DuckDock."
  say ""
  say "  --version <vX.Y.Z>  Which release to install (default: the newest stable release)"
  say "  --dir <folder>      Where to keep DuckDock (default: ~/.local/share/duckdock, or DUCKDOCK_DIR)"
  say "  --bin-dir <folder>  Where to put the duckdock command (default: ~/.local/bin, or DUCKDOCK_BIN_DIR)"
  say "  --no-link           Do not put the duckdock command on PATH"
  say "  --no-modify-path    Do not add the folder of the command to the shell's startup file"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) [ $# -ge 2 ] || fail "--version takes a value"; VERSION="$2"; shift 2 ;;
    --dir) [ $# -ge 2 ] || fail "--dir takes a folder"; DIR="$2"; shift 2 ;;
    --bin-dir) [ $# -ge 2 ] || fail "--bin-dir takes a folder"; BIN_DIR="$2"; shift 2 ;;
    --no-link) LINK=0; shift ;;
    --no-modify-path) EDIT_PATH=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option $1" "sh install.sh --help" ;;
  esac
done

case "$(uname -s)" in
  Darwin|Linux) ;;
  MINGW*|MSYS*|CYGWIN*) fail "this is the installer for macOS and Linux." "in PowerShell: irm https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.ps1 | iex" ;;
  *) fail "DuckDock runs on macOS, Linux and Windows; this is $(uname -s)." ;;
esac

if command -v curl >/dev/null 2>&1; then
  fetch() { curl -fsSL --retry 2 -o "$2" "$1"; }
  latest() { curl -fsSLI -o /dev/null -w '%{url_effective}' "$1"; }
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget -q -O "$2" "$1"; }
  latest() { wget -q -S --spider "$1" 2>&1 | sed -n 's/^ *[Ll]ocation: *//p' | tail -n 1 | tr -d '\r'; }
else
  fail "neither curl nor wget is found." "install curl, then run this again"
fi
command -v tar >/dev/null 2>&1 || fail "tar is not found." "install tar, then run this again"
if command -v sha256sum >/dev/null 2>&1; then digest() { sha256sum "$1" | cut -d ' ' -f 1; }
elif command -v shasum >/dev/null 2>&1; then digest() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
else fail "neither sha256sum nor shasum is found: the download cannot be checked."
fi

bun_fits() {
  v="$("$1" --version 2>/dev/null)" || return 1
  major="${v%%.*}"; rest="${v#*.}"; minor="${rest%%.*}"
  [ "$major" -gt "$BUN_NEEDED_MAJOR" ] || { [ "$major" -eq "$BUN_NEEDED_MAJOR" ] && [ "$minor" -ge "$BUN_NEEDED_MINOR" ]; }
}

BUN="$(command -v bun 2>/dev/null || true)"
[ -n "$BUN" ] || { [ -x "${BUN_INSTALL:-$HOME/.bun}/bin/bun" ] && BUN="${BUN_INSTALL:-$HOME/.bun}/bin/bun"; } || true
if [ -z "$BUN" ]; then
  step "Installing Bun, which DuckDock runs on"
  command -v bash >/dev/null 2>&1 || fail "Bun is not found, and its installer needs bash." "install Bun from https://bun.sh, then run this again"
  command -v unzip >/dev/null 2>&1 || fail "Bun is not found, and its installer needs unzip." "install unzip, then run this again"
  curl -fsSL https://bun.sh/install | bash >/dev/null || fail "the Bun installer failed." "install Bun from https://bun.sh, then run this again"
  BUN="${BUN_INSTALL:-$HOME/.bun}/bin/bun"
  [ -x "$BUN" ] || fail "Bun was installed but is not at $BUN." "install Bun from https://bun.sh, then run this again"
elif ! bun_fits "$BUN"; then
  step "Upgrading Bun to the version DuckDock needs"
  "$BUN" upgrade >/dev/null || fail "Bun $("$BUN" --version) is too old: DuckDock needs $BUN_NEEDED_MAJOR.$BUN_NEEDED_MINOR or newer." "bun upgrade"
fi
bun_fits "$BUN" || fail "Bun $("$BUN" --version) is too old: DuckDock needs $BUN_NEEDED_MAJOR.$BUN_NEEDED_MINOR or newer." "bun upgrade"

if [ -z "$DOWNLOAD" ]; then
  if [ -z "$VERSION" ]; then
    VERSION="$(latest "$RELEASES/latest" | sed -n 's#.*/tag/##p')"
    [ -n "$VERSION" ] || fail "there is no stable release to install yet." "pass --version vX.Y.Z"
  fi
  DOWNLOAD="$RELEASES/download/$VERSION"
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT INT TERM
step "Downloading DuckDock ${VERSION:-from $DOWNLOAD}"
fetch "$DOWNLOAD/$SUMS" "$WORK/$SUMS" || fail "the checksums could not be downloaded from $DOWNLOAD."
fetch "$DOWNLOAD/$BUNDLE" "$WORK/$BUNDLE" || fail "DuckDock could not be downloaded from $DOWNLOAD."
EXPECTED="$(awk -v name="$BUNDLE" '{ file = $2; sub(/^\*/, "", file); if (file == name) print $1 }' "$WORK/$SUMS")"
[ -n "$EXPECTED" ] || fail "the release lists no checksum for $BUNDLE."
[ "$(digest "$WORK/$BUNDLE")" = "$EXPECTED" ] || fail "the download does not match the checksum the release published." "run this again; if it repeats, report it"
step "The download matches the release checksum"

mkdir -p "$DIR/versions"
INCOMING="$DIR/versions/.incoming-$$"
rm -rf "$INCOMING"
mkdir -p "$INCOMING"
tar -xzf "$WORK/$BUNDLE" -C "$INCOMING"
RELEASE="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$INCOMING/package.json" | head -n 1)"
[ -n "$RELEASE" ] || { rm -rf "$INCOMING"; fail "the download has no version in package.json."; }
TARGET="$DIR/versions/$RELEASE"
if [ -d "$TARGET" ] && [ "$(readlink "$DIR/current" 2>/dev/null || true)" = "versions/$RELEASE" ]; then
  rm -rf "$INCOMING"
  say "DuckDock $RELEASE is already installed in $DIR."
else
  rm -rf "$TARGET"
  mv "$INCOMING" "$TARGET"
  step "Installing dependencies"
  (cd "$TARGET" && "$BUN" install --frozen-lockfile >/dev/null)
  step "Building the interface"
  (cd "$TARGET" && "$BUN" run --filter @duckdock/web build >/dev/null)
  ln -sfn "versions/$RELEASE" "$DIR/current.next"
  mv -f "$DIR/current.next" "$DIR/current" 2>/dev/null || { rm -f "$DIR/current"; mv "$DIR/current.next" "$DIR/current"; }
fi

for old in $(ls -t "$DIR/versions" 2>/dev/null | tail -n "+$((KEEP_VERSIONS + 1))"); do
  [ "$old" = "$RELEASE" ] || rm -rf "${DIR:?}/versions/$old"
done

if [ "$LINK" -eq 1 ]; then
  COMMAND="$BIN_DIR/duckdock"
  if [ -e "$COMMAND" ] && ! grep -q "$LAUNCHER_MARK" "$COMMAND" 2>/dev/null; then
    fail "$COMMAND already exists and is not the launcher DuckDock writes." "remove it, or choose another folder with --bin-dir"
  fi
  mkdir -p "$BIN_DIR"
  printf '#!/bin/sh\n%s exec "%s" "%s" "$@"\n' "$LAUNCHER_MARK" "$BUN" "$DIR/current/cli/bin/duckdock.mjs" > "$COMMAND"
  chmod 755 "$COMMAND"
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *)
      if [ "$EDIT_PATH" -eq 1 ]; then
        case "${SHELL:-}" in */zsh) RC="$HOME/.zshrc" ;; */bash) RC="$HOME/.bashrc" ;; *) RC="$HOME/.profile" ;; esac
        LINE="export PATH=\"$BIN_DIR:\$PATH\""
        grep -qsF "$LINE" "$RC" || printf '\n%s\n' "$LINE" >> "$RC"
        say "Added $BIN_DIR to PATH in $RC; open a new terminal for it to take effect."
      else
        say "Add $BIN_DIR to PATH to run duckdock from anywhere."
      fi
      ;;
  esac
  FOUND="$(command -v duckdock 2>/dev/null || true)"
  [ -z "$FOUND" ] || [ "$FOUND" = "$COMMAND" ] || say "Note: $FOUND comes first on PATH; remove it to use this install."
  say ""
  say "DuckDock $RELEASE is installed in $DIR."
  say "Next step: duckdock"
else
  say ""
  say "DuckDock $RELEASE is installed in $DIR."
  say "Next step: $BUN $DIR/current/cli/bin/duckdock.mjs"
fi
