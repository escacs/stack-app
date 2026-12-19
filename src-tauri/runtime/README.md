# Bundled runtime & CLI resources

Release builds populate this directory with the platform's official Node.js 22
LTS executable (`node` on macOS/Linux, `node.exe` on Windows) via:

```sh
node scripts/fetch-node-runtime.mjs
```

`src-tauri/tauri.conf.json` bundles `runtime/*` alongside `packages/cli`
(`stack-cli/`) so the desktop app runs standalone without requiring a system
Node.js or global `@escacs/stack-cli` installation.

The downloaded `node` binary is gitignored so local development and `cargo test`
work without fetching a ~100 MB executable; when no bundled binary is present
here, the app falls back to `node` on `PATH` and standard version-manager/OS
bin folders.
