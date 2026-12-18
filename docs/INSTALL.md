# Installing Stack

Stack runs on **macOS**, **Windows**, and **Linux**, with a companion terminal CLI (`@escacs/stack-cli`) for scripts and headless environments.

Download the latest desktop installer from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest).

| Platform | Download | Notes |
| --- | --- | --- |
| **macOS** (Apple Silicon) | `Stack_<version>_aarch64.dmg` | M1 / M2 / M3 / M4 Macs |
| **macOS** (Intel) | `Stack_<version>_x64.dmg` | Intel Macs |
| **Windows** | `Stack_<version>_x64-setup.exe` | One-click per-user installer |
| **Linux** (portable) | `Stack_<version>_amd64.AppImage` | Supports in-app updates |
| **Linux** (Debian / Ubuntu) | `stack-app_<version>_amd64.deb` | System package |
| **Linux** (Fedora / RHEL) | `stack-app-<version>-1.x86_64.rpm` | System package |

## Prerequisites

- **Desktop app (Windows, macOS, Linux releases):** Bundles its own private **Node.js 22 LTS** runtime, so no separate Node.js installation is required.
- **Git** on `PATH` — used to clone or sync Git-backed stack repositories.
- **Node.js 22 or newer** on `PATH` — required for the standalone `@escacs/stack-cli` and local source builds. Get it from [nodejs.org](https://nodejs.org) or your version manager (`nvm`, `fnm`, `mise`, `volta`).
- **GitHub CLI (`gh`)** *(optional)* — sign in with `gh auth login` if you want to clone private stack repositories or publish edits and pull requests directly from the app.

<details>
<summary>Linux runtime &amp; contributor build dependencies</summary>

- **Running the AppImage** requires **FUSE 2** and the **WebKitGTK 4.1 runtime**:

| Distro | FUSE 2 | WebKitGTK 4.1 runtime |
| --- | --- | --- |
| Debian / Ubuntu | `sudo apt install libfuse2` | `sudo apt install libwebkit2gtk-4.1-0` |
| Fedora | `sudo dnf install fuse-libs` | `sudo dnf install webkit2gtk4.1` |
| Arch | `sudo pacman -S fuse2` | `sudo pacman -S webkit2gtk-4.1` |

- **Building from source** additionally requires Rust stable and the Tauri 2 system libraries ([Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)):

| Distro | Build packages |
| --- | --- |
| Debian / Ubuntu | `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf` |
| Fedora | `sudo dnf group install "c-development"` then `sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libxdo-dev libappindicator-gtk3-devel librsvg2-devel patchelf` |
| Arch | `sudo pacman -S webkit2gtk-4.1 base-devel curl wget file openssl xdotool libayatana-appindicator librsvg patchelf` |

</details>

---

## macOS

### Recommended: one-line desktop app install (avoids Gatekeeper prompt)

Because macOS releases are not yet Apple-notarized, downloading the `.dmg` in a browser on Apple Silicon can trigger macOS Gatekeeper's *"Stack is damaged and can't be opened"* warning. Installing via `curl` avoids the browser quarantine flag:

```sh
curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/scripts/install-macos-app.sh | sh
```

This installs **Stack.app** into `/Applications` (or `~/Applications` if `/Applications` is not writable). It is separate from `install.sh`, which installs the standalone `@escacs/stack-cli` terminal tool.

### Manual `.dmg` download

1. Download the `.dmg` for your Mac (`aarch64` for Apple Silicon or `x64` for Intel) from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest).
2. Open the `.dmg` and drag **Stack** into your **Applications** folder.
3. If macOS says **"Stack is damaged and can't be opened"**, clear the browser quarantine attribute once in Terminal:
   ```sh
   xattr -cr /Applications/Stack.app
   ```
4. Launch **Stack** from Applications or Spotlight. Release builds bundle a private Node.js 22 LTS runtime, so no separate Node.js setup is needed.

---

## Windows

1. Download `Stack_<version>_x64-setup.exe` from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest).
2. Run the installer. It installs per-user with no UAC elevation prompt and adds **Stack** to your Start Menu and Desktop.
3. Launch **Stack**. (Windows 10 and 11 include Microsoft Edge WebView2 automatically, and the installer bundles a private Node.js 22 LTS runtime.)

---

## Linux

### AppImage (recommended for in-app updates)

1. Install **FUSE 2** and **WebKitGTK 4.1** from the [Prerequisites](#prerequisites) table above.
2. Download `Stack_<version>_amd64.AppImage` from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest).
3. Run it directly:
   ```sh
   chmod +x Stack_*_amd64.AppImage
   ./Stack_*_amd64.AppImage
   ```

Or, from a checkout of this repository, install it into `~/.local/bin` with desktop menu integration and icons:

```sh
scripts/install-appimage.sh <Stack_x.y.z_amd64.AppImage> --icons src-tauri/icons
```

The AppImage replaces itself in place when you install an update inside the app.

### Debian / Ubuntu (`.deb`)

```sh
sudo apt install ./stack-app_*_amd64.deb
```

### Fedora / RHEL (`.rpm`)

```sh
sudo dnf install ./stack-app-*.x86_64.rpm
```

Release `.deb`, `.rpm`, and AppImage bundles are built on Ubuntu 22.04 and work on any distribution with **glibc 2.35 or newer** (Debian 12+, Ubuntu 22.04+, Fedora 36+, current Arch).

### Flatpak

A draft Flatpak manifest exists in [flatpak/README.md](../flatpak/README.md), though it is not yet published as a release artifact.

---

## Installing the `stack` CLI

[`@escacs/stack-cli`](../packages/cli/README.md) gives you the full Stack catalog, project workflows, marketplaces, and T3 Code integration from any terminal. It has zero runtime dependencies and requires Node.js 22+.

### Quick install scripts

**macOS & Linux:**

```sh
curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 | iex
```

Both scripts verify the release tarball's SHA-256 checksum, install into `~/.local/share/stack-cli` (or `%LOCALAPPDATA%\stack-cli` on Windows), link `stack-cli` (and `stack` if no other `stack` binary is on `PATH`), and register the bundled Stack skill with detected coding agents.

### Package managers & zero-install runners

| Method | Command |
| --- | --- |
| **npm** | `npm install -g @escacs/stack-cli` |
| **pnpm** | `pnpm add -g @escacs/stack-cli` |
| **bun** | `bun add -g @escacs/stack-cli` |
| **yarn (v1)** | `yarn global add @escacs/stack-cli` |
| **npx** *(no install)* | `npx @escacs/stack-cli@0 list` |
| **bunx** *(no install)* | `bunx @escacs/stack-cli list` |
| **Homebrew** *(from checkout)* | `brew install --formula ./Formula/stack-cli.rb` |

If you already have Haskell's `stack` on `PATH`, run `stack-cli` — both binaries are identical.

> **Note for `pnpm`, `bun`, and `yarn` users:** Those package managers skip `postinstall` scripts by default. Run `stack skill install` once after installing to register the Stack skill with your coding agents.

---

## First-run Stack setup

When you open the Stack desktop app for the first time, it checks for **Node.js 22+** and a **stack repository** (a Git repository containing your skills, components, styles, and presets):

1. **Create a new local stack** — scaffolds a fresh standalone Git-backed stack repo in the folder you choose (`skills/`, `components/`, `styles/`, `presets/`, `catalog.json`, `tools/stack/cli.mjs`, and an initial commit).
2. **Clone repository** — enter an `owner/repo` slug (for example `escacs/stack`) or Git URL (`https://…`, `ssh://…`, or `git@…`). Stack uses your existing `gh` login or SSH agent — it never asks for or stores passwords.
3. **Pick existing folder…** — point Stack at a repository you already cloned.

You can also point Stack at a repository anytime via **Settings › Stack**, or by setting `STACK_DIR` (or `ESCACS_STACK`) in your environment. To provision from the command line, run `scripts/provision-stack.sh` or `stack repo connect <owner/repo>`.

Once your stack repository is connected, you can optionally link the `stack` command from **Settings › Integrations** so `stack` is ready in your terminal too.

---

## Uninstalling

- **macOS:** Quit Stack and move **Stack.app** from Applications to the Trash.
- **Windows:** Uninstall **Stack** from **Settings › Apps › Installed apps**.
- **Linux (`.deb` / `.rpm`):** `sudo apt remove stack-app` or `sudo dnf remove stack-app`.
- **Linux (AppImage):** Delete the `.AppImage` file, or if installed via `scripts/install-appimage.sh`, run:
  ```sh
  scripts/uninstall-stack-app.sh            # keeps app settings
  scripts/uninstall-stack-app.sh --config   # also removes ~/.config/codes.escacs.stack
  ```
- **CLI:**
  - If installed via npm/pnpm/bun/yarn: `npm uninstall -g @escacs/stack-cli`
  - If installed via `install.sh`: remove `~/.local/share/stack-cli`, `~/.local/bin/stack-cli`, and `~/.local/bin/stack` (if symlinked by Stack)
  - If installed via `install.ps1`: remove `%LOCALAPPDATA%\stack-cli`

Uninstalling the app or CLI never deletes your stack repository or any project files you imported.

---

## Troubleshooting

- **"node was not found on PATH" / "node 22+ is required"** — Install Node.js 22+ from [nodejs.org](https://nodejs.org) and relaunch the app. On macOS/Linux, ensure your GUI session can see the directory containing `node`.
- **Linux AppImage does nothing when launched** — If you manually downloaded or replaced the AppImage, restore its executable bit (`chmod +x ~/.local/bin/stack-app.AppImage`, or `chmod +x Stack_*_amd64.AppImage`). Desktop launchers hide `Permission denied` errors when `Terminal=false`.
- **Linux AppImage fails to mount** — Install FUSE 2 (`libfuse2` / `fuse-libs` / `fuse2`).
- **Linux AppImage fails with missing `libwebkit2gtk-4.1.so`** — Install the WebKitGTK 4.1 runtime for your distro (see [Prerequisites](#prerequisites)).
- **Clone fails during setup** — Check that `gh auth status` succeeds or that your SSH key is loaded (`ssh-add -l`), then click **Re-check** or **Clone repository** again.
