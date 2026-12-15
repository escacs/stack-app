# Updates

Stack checks for desktop app updates automatically and verifies every download with a cryptographic signature before installing.

## Desktop app updates

### How in-app updates work

1. At startup, Stack checks [GitHub Releases](https://github.com/escacs/stack-app/releases/latest) in the background (`latest.json`).
2. When a newer version is available, a notification dot appears on your **Account** avatar in the top-right header, with **Install update…** in the menu.
3. You can also check anytime in **Settings › General** by clicking **Check for app updates** (or running **Check for app updates** in the Command palette).
4. Stack downloads the signed release, verifies its signature against the public key built into the app, installs it, and offers **Relaunch**.

### Platform support

| Platform / Package | In-app updates | Notes |
| --- | --- | --- |
| **macOS** (`.dmg` / `.app`) | Yes | Updates the app bundle and relaunches |
| **Windows** (`.exe` installer) | Yes | Updates in place per-user and relaunches |
| **Linux** (AppImage) | Yes | Replaces the AppImage file in place and relaunches |
| **Linux** (`.deb` / `.rpm`) | Manual | Download the new package from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest) and install with `apt` or `dnf` |

Development builds (`npm run dev:app`) can check for updates but do not replace themselves in place.

---

## Stable vs. Nightly builds

- **Stable releases** (for example `v0.4.1`) are published as the `latest` release on GitHub and receive automatic in-app update prompts for every new stable release.
- **Nightly builds** (`vX.Y.Z+nightly.N`) are published as GitHub **pre-releases** from `main`. They display a `nightly` badge next to the `stack` brand mark and use `Stack Nightly` as the window title.
  - Nightly installs poll the same stable release feed, so a nightly build stays on its build until the next stable release ships — then updates to it automatically.
  - To move from one nightly build to a newer nightly build, download the new pre-release from [GitHub Releases](https://github.com/escacs/stack-app/releases).

---

## Updating the `stack` CLI

Update `@escacs/stack-cli` using the same channel you installed it with:

- **npm:** `npm update -g @escacs/stack-cli`
- **pnpm:** `pnpm add -g @escacs/stack-cli@latest`
- **bun:** `bun add -g @escacs/stack-cli@latest`
- **Install script (macOS / Linux):**
  ```sh
  curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh | sh
  ```
- **Install script (Windows PowerShell):**
  ```powershell
  irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 | iex
  ```

CLI releases are tagged separately (`cli-v*`) so they never trigger false desktop app update prompts.

---

## For maintainers: cutting a release

<details>
<summary>Desktop &amp; CLI release workflows</summary>

- **Desktop release (`vX.Y.Z`):** Set the matching version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, commit on `main`, and push a `vX.Y.Z` tag (or `vX.Y.Z+nightly.N` for a nightly pre-release — `+` is required instead of `-` for RPM compatibility). [`.github/workflows/release.yml`](../.github/workflows/release.yml) runs all checks, builds signed bundles for macOS (`aarch64` and `x86_64`), Windows, and Linux (`ubuntu-22.04`), and publishes `latest.json` using `TAURI_SIGNING_PRIVATE_KEY`.
- **CLI release (`cli-vX.Y.Z`):** Bump `version` in `packages/cli/package.json` and push a `cli-vX.Y.Z` tag. [`.github/workflows/cli-release.yml`](../.github/workflows/cli-release.yml) tests the CLI, publishes to npm with provenance, and creates a GitHub Release (`--latest=false`) with the tarball, `.sha256`, `install.sh`, and `install.ps1`.

</details>
