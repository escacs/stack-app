#!/bin/sh
# Installer for @escacs/stack-cli.
#
#   curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh | sh
#
# Environment overrides:
#   STACK_CLI_VERSION    version to install (default: latest on npm)
#   STACK_INSTALL_DIR    install root (default: $HOME/.local/share/stack-cli)
#   STACK_BIN_DIR        where to link executables (default: $HOME/.local/bin)
#   STACK_NO_AUTO_SKILL  set to 1 to skip `stack-cli skill install --quiet`
#   STACK_NO_NPM_FALLBACK set to 1 to fail instead of falling back to npm
set -eu

REPO="escacs/stack-app"
PKG="@escacs/stack-cli"
MIN_NODE_MAJOR=22
INSTALL_DIR="${STACK_INSTALL_DIR:-$HOME/.local/share/stack-cli}"
BIN_DIR="${STACK_BIN_DIR:-$HOME/.local/bin}"

say() { printf '%s\n' "stack-cli: $*"; }
warn() { printf '%s\n' "stack-cli: warning: $*" >&2; }
die() { printf '%s\n' "stack-cli: error: $*" >&2; exit 1; }

have() { command -v "$1" >/dev/null 2>&1; }

download() {
  # download <url> <dest>
  if have curl; then
    curl -fsSL --proto '=https' --tlsv1.2 --retry 2 --connect-timeout 15 -o "$2" "$1"
  elif have wget; then
    wget -q --https-only -O "$2" "$1"
  else
    die "need curl or wget to download $1"
  fi
}

sha256_of() {
  if have sha256sum; then
    sha256sum "$1" | awk '{print $1}'
  elif have shasum; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif have openssl; then
    openssl dgst -sha256 "$1" | awk '{print $NF}'
  else
    echo ""
  fi
}

# 1. Node.js >= 22
have node || die "Node.js >= $MIN_NODE_MAJOR is required (https://nodejs.org)."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
case "$NODE_MAJOR" in
  '' | *[!0-9]*) NODE_MAJOR=0 ;;
esac
if [ "$NODE_MAJOR" -lt "$MIN_NODE_MAJOR" ]; then
  die "Node.js >= $MIN_NODE_MAJOR is required (found $(node --version 2>/dev/null || echo unknown))."
fi

TMP_DIR=$(mktemp -d 2>/dev/null || mktemp -d -t stack-cli)
trap 'rm -rf "$TMP_DIR"' EXIT
trap 'exit 130' INT TERM

# 2. Resolve the version
VERSION="${STACK_CLI_VERSION:-}"
if [ -z "$VERSION" ]; then
  if download "https://registry.npmjs.org/@escacs/stack-cli/latest" "$TMP_DIR/latest.json" 2>/dev/null; then
    VERSION=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$TMP_DIR/latest.json" | head -n 1)
  fi
fi
VERSION=${VERSION#v}
case "$VERSION" in
  '' | *[!0-9A-Za-z.+-]*) VERSION="" ;;
esac

npm_fallback() {
  if [ "${STACK_NO_NPM_FALLBACK:-}" = "1" ]; then
    die "$1"
  fi
  warn "$1"
  have npm || die "npm is not available for the fallback install. Install Node.js with npm, or set STACK_CLI_VERSION."
  say "falling back to: npm install -g $PKG${VERSION:+@$VERSION}"
  npm install -g "$PKG${VERSION:+@$VERSION}"
  STACK_CLI_BIN=$(command -v stack-cli || true)
  [ -n "$STACK_CLI_BIN" ] || die "npm install finished but stack-cli is not on PATH (check \`npm prefix -g\`)."
  finish "$STACK_CLI_BIN"
  exit 0
}

finish() {
  # finish <path-to-stack-cli>
  if [ "${STACK_NO_AUTO_SKILL:-}" != "1" ]; then
    "$1" skill install --quiet || warn "skill install failed; run \`stack-cli skill install\` later."
  fi
  say "installed $("$1" --version 2>/dev/null || echo "$PKG")"
  say "run \`stack-cli setup\` to get started (or \`stack-cli --help\`)."
}

[ -n "$VERSION" ] || npm_fallback "could not determine the latest $PKG version"

# 3. Download the release tarball (+ optional .sha256)
TARBALL="escacs-stack-cli-$VERSION.tgz"
BASE_URL="https://github.com/$REPO/releases/download/cli-v$VERSION"
say "downloading $PKG $VERSION"
if ! download "$BASE_URL/$TARBALL" "$TMP_DIR/$TARBALL"; then
  npm_fallback "release asset $BASE_URL/$TARBALL is unavailable"
fi

if download "$BASE_URL/$TARBALL.sha256" "$TMP_DIR/$TARBALL.sha256" 2>/dev/null; then
  EXPECTED=$(awk '{print $1; exit}' "$TMP_DIR/$TARBALL.sha256")
  ACTUAL=$(sha256_of "$TMP_DIR/$TARBALL")
  if [ -z "$ACTUAL" ]; then
    warn "no sha256 tool found; skipping checksum verification"
  elif [ "$EXPECTED" != "$ACTUAL" ]; then
    die "checksum mismatch for $TARBALL (expected $EXPECTED, got $ACTUAL)"
  else
    say "checksum verified"
  fi
else
  warn "no .sha256 published for $TARBALL; skipping checksum verification"
fi

# 4. Install into $INSTALL_DIR/package (replace any previous copy)
mkdir -p "$INSTALL_DIR" "$TMP_DIR/extract"
tar -xzf "$TMP_DIR/$TARBALL" -C "$TMP_DIR/extract"
[ -f "$TMP_DIR/extract/package/bin/stack.mjs" ] || die "unexpected tarball layout (missing package/bin/stack.mjs)"
chmod 755 "$TMP_DIR/extract/package/bin/stack.mjs"
rm -rf "$INSTALL_DIR/package.new"
mv "$TMP_DIR/extract/package" "$INSTALL_DIR/package.new"
rm -rf "$INSTALL_DIR/package"
mv "$INSTALL_DIR/package.new" "$INSTALL_DIR/package"
ENTRY="$INSTALL_DIR/package/bin/stack.mjs"

# 5. Link executables. `stack` is only linked when it would not shadow another
#    tool such as Haskell Stack.
mkdir -p "$BIN_DIR"
ln -sf "$ENTRY" "$BIN_DIR/stack-cli"

is_ours() {
  # is_ours <path>: true when <path> resolves into $INSTALL_DIR
  _target=$(readlink "$1" 2>/dev/null || true)
  case "$_target" in
    "$INSTALL_DIR"/*) return 0 ;;
  esac
  return 1
}

if [ -e "$BIN_DIR/stack" ] || [ -L "$BIN_DIR/stack" ]; then
  if is_ours "$BIN_DIR/stack"; then
    ln -sf "$ENTRY" "$BIN_DIR/stack"
  else
    warn "$BIN_DIR/stack already exists and is not stack-cli; leaving it alone. Use \`stack-cli\`."
  fi
else
  EXISTING=$(command -v stack 2>/dev/null || true)
  if [ -n "$EXISTING" ] && ! is_ours "$EXISTING"; then
    warn "another \`stack\` is on PATH ($EXISTING); only \`stack-cli\` was linked."
  else
    ln -sf "$ENTRY" "$BIN_DIR/stack"
  fi
fi

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) warn "$BIN_DIR is not on your PATH. Add: export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac

finish "$BIN_DIR/stack-cli"
