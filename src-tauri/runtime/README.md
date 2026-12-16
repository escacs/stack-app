# Bundled Node.js runtime

Release builds populate this directory with the platform's official Node.js 22
LTS executable (`node` on macOS/Linux, `node.exe` on Windows) via:

```sh
node scripts/fetch-node-runtime.mjs
```

The downloaded binary is gitignored so local development and `cargo test` work
without fetching a ~100 MB executable; when no bundled binary is present here,
the app falls back to `node` on `PATH`.
