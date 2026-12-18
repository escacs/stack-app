#!/bin/sh
# Desktop app installer for Stack on macOS (downloads Stack.app directly from
# GitHub Releases into /Applications without a browser quarantine flag).
#
# NOTE: This installs the Stack DESKTOP APP (Stack.app), not the standalone
# terminal CLI (@escacs/stack-cli). For the CLI, use install.sh instead.
#
#   curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/scripts/install-macos-app.sh | sh
#
# Environment overrides:
#   STACK_APP_VERSION   release version to install (default: latest release)
#   STACK_APP_DIR       target Applications folder (default: /Applications,
#                       or ~/Applications if /Applications is not writable)
set -eu

REPO="escacs/stack-app"

say() { printf '%s\n' "Stack app: $*"; }
warn() { printf '%s\n' "Stack app: warning: $*" >&2; }
die() { printf '%s\n' "Stack app: error: $*" >&2; exit 1; }

have() { command -v "$1" >/dev/null 2>&1; }

# 1. Confirm macOS
OS=$(uname -s 2>/dev/null || echo "")
[ "$OS" = "Darwin" ] || die "this installer is for macOS only (detected: ${OS:-unknown})."

have curl || die "curl is required to download Stack.app."
have tar || die "tar is required to unpack Stack.app."

# 2. Detect native architecture (handle Rosetta 2 on Apple Silicon)
RAW_ARCH=$(uname -m 2>/dev/null || echo "")
IS_ROSETTA=$(sysctl -n sysctl.proc_translated 2>/dev/null || echo "0")
if [ "$RAW_ARCH" = "arm64" ] || [ "$IS_ROSETTA" = "1" ]; then
  ASSET="Stack_aarch64.app.tar.gz"
  ARCH_LABEL="Apple Silicon (arm64)"
elif [ "$RAW_ARCH" = "x86_64" ]; then
  ASSET="Stack_x64.app.tar.gz"
  ARCH_LABEL="Intel (x64)"
else
  die "unsupported macOS architecture: ${RAW_ARCH:-unknown}"
fi

# 3. Resolve release URL
VERSION="${STACK_APP_VERSION:-}"
VERSION=${VERSION#v}
case "$VERSION" in
  '' )
    URL="https://github.com/$REPO/releases/latest/download/$ASSET"
    LABEL="latest"
    ;;
  *[!0-9A-Za-z.+-]* )
    die "invalid STACK_APP_VERSION: $VERSION"
    ;;
  * )
    URL="https://github.com/$REPO/releases/download/v$VERSION/$ASSET"
    LABEL="v$VERSION"
    ;;
esac

# 4. Pick writable Applications directory
if [ -n "${STACK_APP_DIR:-}" ]; then
  APP_DIR="$STACK_APP_DIR"
elif [ -d "/Applications" ] && [ -w "/Applications" ]; then
  APP_DIR="/Applications"
else
  APP_DIR="$HOME/Applications"
fi
mkdir -p "$APP_DIR" || die "cannot create $APP_DIR (set STACK_APP_DIR to another folder)."

TMP_DIR=$(mktemp -d -t stack-app-macos)
trap 'rm -rf "$TMP_DIR"' EXIT
trap 'exit 130' INT TERM

# 5. Download and extract Stack.app
say "downloading Stack desktop app ($LABEL, $ARCH_LABEL)..."
curl -fsSL --proto '=https' --tlsv1.2 --retry 2 --connect-timeout 15 -o "$TMP_DIR/$ASSET" "$URL" \
  || die "download failed ($URL)."

tar -xzf "$TMP_DIR/$ASSET" -C "$TMP_DIR" || die "could not unpack $ASSET."
[ -d "$TMP_DIR/Stack.app" ] || die "archive did not contain Stack.app."

# 6. Install into Applications and clear any quarantine attributes
TARGET="$APP_DIR/Stack.app"
BACKUP=""
if [ -e "$TARGET" ]; then
  BACKUP="$TMP_DIR/Stack.prev.app"
  mv "$TARGET" "$BACKUP" || die "could not replace existing $TARGET (close Stack first and retry)."
fi

if ! mv "$TMP_DIR/Stack.app" "$TARGET"; then
  if [ -n "$BACKUP" ] && [ -e "$BACKUP" ]; then
    mv "$BACKUP" "$TARGET" 2>/dev/null || true
  fi
  die "failed to move Stack.app into $APP_DIR."
fi

if have xattr; then
  xattr -cr "$TARGET" 2>/dev/null || true
fi

APP_VER=""
if [ -f "$TARGET/Contents/Info.plist" ] && have /usr/libexec/PlistBuddy; then
  APP_VER=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$TARGET/Contents/Info.plist" 2>/dev/null || true)
fi

say "installed Stack${APP_VER:+ v$APP_VER} to $TARGET"
say "open it from Applications, Spotlight, or run: open \"$TARGET\""
