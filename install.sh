#!/bin/sh
set -eu

REPO="${DUCKDOCK_REPO:-https://github.com/duckdock-ai/duckdock.git}"
DIR="${DUCKDOCK_DIR:-$HOME/.duckdock/app}"
VERSION=""
BIN_DIR=""
LINK=1
BUN_NEEDED_MAJOR=1
BUN_NEEDED_MINOR=3

say() { printf '%s\n' "$1"; }
step() { printf '→ %s\n' "$1"; }
fail() { printf 'DuckDock was not installed: %s\n' "$1" >&2; [ -z "${2:-}" ] || printf 'Next step: %s\n' "$2" >&2; exit 1; }

usage() {
  say "Install or update DuckDock."
  say ""
  say "  --version <tag|branch>  What to install (default: the newest release, or main when there is none)"
  say "  --dir <folder>          Where to keep DuckDock (default: ~/.duckdock/app, or DUCKDOCK_DIR)"
  say "  --bin-dir <folder>      Where to put the duckdock command (default: Bun's folder of programs)"
  say "  --no-link               Do not put the duckdock command on PATH"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) [ $# -ge 2 ] || fail "--version takes a value"; VERSION="$2"; shift 2 ;;
    --dir) [ $# -ge 2 ] || fail "--dir takes a folder"; DIR="$2"; shift 2 ;;
    --bin-dir) [ $# -ge 2 ] || fail "--bin-dir takes a folder"; BIN_DIR="$2"; shift 2 ;;
    --no-link) LINK=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) fail "unknown option $1" "sh install.sh --help" ;;
  esac
done

case "$(uname -s)" in
  Darwin|Linux) ;;
  *) fail "DuckDock runs on macOS and Linux; this is $(uname -s)." ;;
esac

command -v git >/dev/null 2>&1 || fail "git is not found." "install git, then run this again"
command -v bun >/dev/null 2>&1 || fail "Bun is not found." "install it from https://bun.sh, then run this again"

BUN_VERSION="$(bun --version)"
BUN_MAJOR="${BUN_VERSION%%.*}"
BUN_REST="${BUN_VERSION#*.}"
BUN_MINOR="${BUN_REST%%.*}"
if [ "$BUN_MAJOR" -lt "$BUN_NEEDED_MAJOR" ] || { [ "$BUN_MAJOR" -eq "$BUN_NEEDED_MAJOR" ] && [ "$BUN_MINOR" -lt "$BUN_NEEDED_MINOR" ]; }; then
  fail "Bun $BUN_VERSION is too old: DuckDock needs $BUN_NEEDED_MAJOR.$BUN_NEEDED_MINOR or newer." "bun upgrade"
fi

if [ -d "$DIR/.git" ]; then
  [ -z "$(git -C "$DIR" status --porcelain)" ] || fail "$DIR has changes of its own; an update would mix with them." "git -C $DIR status"
  step "Fetching DuckDock into $DIR"
  git -C "$DIR" fetch --quiet --tags origin
elif [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  fail "$DIR exists and is not a DuckDock checkout." "choose another folder with --dir"
else
  step "Cloning DuckDock into $DIR"
  git clone --quiet "$REPO" "$DIR"
fi

if [ -z "$VERSION" ]; then
  VERSION="$(git -C "$DIR" tag --list 'v[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)"
  [ -n "$VERSION" ] || VERSION="main"
fi

step "Taking $VERSION"
if git -C "$DIR" rev-parse --verify --quiet "refs/tags/$VERSION" >/dev/null; then
  git -C "$DIR" checkout --quiet --detach "refs/tags/$VERSION"
elif git -C "$DIR" rev-parse --verify --quiet "refs/remotes/origin/$VERSION" >/dev/null; then
  git -C "$DIR" checkout --quiet -B "$VERSION" "origin/$VERSION"
else
  fail "there is no release or branch named $VERSION."
fi

step "Installing dependencies"
(cd "$DIR" && bun install --frozen-lockfile)
step "Building the interface"
(cd "$DIR" && bun run --filter @duckdock/web build)

if [ "$LINK" -eq 1 ]; then
  if [ -n "$BIN_DIR" ]; then (cd "$DIR" && bun duckdock link --dir "$BIN_DIR"); else (cd "$DIR" && bun duckdock link); fi
  say ""
  say "DuckDock $VERSION is in $DIR."
  say "Next step: duckdock setup"
else
  say ""
  say "DuckDock $VERSION is in $DIR."
  say "Next step: cd $DIR && bun duckdock setup"
fi
