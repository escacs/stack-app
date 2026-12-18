#!/usr/bin/env node
// Downloads the official Node.js 22 LTS binary for a target platform into
// src-tauri/runtime/ so Tauri bundles a private Node runtime with the app.
//
// Usage:
//   node scripts/fetch-node-runtime.mjs [--target <rust-triple>] [--out <dir>]
//
// Supported targets:
//   x86_64-unknown-linux-gnu   -> node-v22.24.0-linux-x64.tar.xz
//   aarch64-unknown-linux-gnu  -> node-v22.24.0-linux-arm64.tar.xz
//   aarch64-apple-darwin       -> node-v22.24.0-darwin-arm64.tar.gz
//   x86_64-apple-darwin        -> node-v22.24.0-darwin-x64.tar.gz
//   x86_64-pc-windows-msvc     -> node-v22.24.0-win-x64.zip
//
// Without --target, infers the host platform/arch. Archives are verified
// against pinned SHA-256 digests before extracting only the node executable
// and LICENSE file.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NODE_VERSION = '22.24.0';

export const TARGETS = {
  'x86_64-unknown-linux-gnu': {
    file: `node-v${NODE_VERSION}-linux-x64.tar.xz`,
    root: `node-v${NODE_VERSION}-linux-x64`,
    innerBin: 'bin/node',
    outBin: 'node',
    sha256: 'd97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2',
    isZip: false,
  },
  'aarch64-unknown-linux-gnu': {
    file: `node-v${NODE_VERSION}-linux-arm64.tar.xz`,
    root: `node-v${NODE_VERSION}-linux-arm64`,
    innerBin: 'bin/node',
    outBin: 'node',
    sha256: '2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152',
    isZip: false,
  },
  'aarch64-apple-darwin': {
    file: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
    root: `node-v${NODE_VERSION}-darwin-arm64`,
    innerBin: 'bin/node',
    outBin: 'node',
    sha256: '3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b',
    isZip: false,
  },
  'x86_64-apple-darwin': {
    file: `node-v${NODE_VERSION}-darwin-x64.tar.gz`,
    root: `node-v${NODE_VERSION}-darwin-x64`,
    innerBin: 'bin/node',
    outBin: 'node',
    sha256: 'c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741',
    isZip: false,
  },
  'x86_64-pc-windows-msvc': {
    file: `node-v${NODE_VERSION}-win-x64.zip`,
    root: `node-v${NODE_VERSION}-win-x64`,
    innerBin: 'node.exe',
    outBin: 'node.exe',
    sha256: '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366',
    isZip: true,
  },
};

export function hostTarget(platform = process.platform, arch = process.arch) {
  if (platform === 'linux' && arch === 'x64') return 'x86_64-unknown-linux-gnu';
  if (platform === 'linux' && arch === 'arm64') return 'aarch64-unknown-linux-gnu';
  if (platform === 'darwin' && arch === 'arm64') return 'aarch64-apple-darwin';
  if (platform === 'darwin' && arch === 'x64') return 'x86_64-apple-darwin';
  if (platform === 'win32' && arch === 'x64') return 'x86_64-pc-windows-msvc';
  throw new Error(`Unsupported host platform/arch: ${platform}/${arch}`);
}

function parseArgs(argv) {
  let target = '';
  let outDir = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') {
      target = argv[++i] ?? '';
    } else if (a.startsWith('--target=')) {
      target = a.slice('--target='.length);
    } else if (a === '--out') {
      outDir = argv[++i] ?? '';
    } else if (a.startsWith('--out=')) {
      outDir = a.slice('--out='.length);
    } else if (a === '-h' || a === '--help') {
      console.log('Usage: node scripts/fetch-node-runtime.mjs [--target <rust-triple>] [--out <dir>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return { target, outDir };
}

async function downloadFile(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status} ${res.statusText}): ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractEntries(archivePath, tmpDir, spec) {
  const binEntry = `${spec.root}/${spec.innerBin}`;
  const licenseEntry = `${spec.root}/LICENSE`;
  const tarCmd = process.platform === 'win32' ? 'tar.exe' : 'tar';
  try {
    execFileSync(tarCmd, ['-xf', archivePath, '-C', tmpDir, binEntry, licenseEntry], {
      stdio: 'inherit',
    });
    return;
  } catch (err) {
    if (!spec.isZip || process.platform !== 'win32') throw err;
  }
  // Fallback for Windows environments where tar.exe cannot unpack zip entries.
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit' },
  );
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { target: rawTarget, outDir: rawOut } = parseArgs(process.argv.slice(2));
  const target = rawTarget.trim() || hostTarget();
  const spec = TARGETS[target];
  if (!spec) {
    throw new Error(`Unsupported target '${target}'. Expected one of: ${Object.keys(TARGETS).join(', ')}`);
  }

  const outDir = path.resolve(rawOut || path.join(repoRoot, 'src-tauri', 'runtime'));
  fs.mkdirSync(outDir, { recursive: true });

  // Remove any stale binary from a different target so we never bundle both
  // `node` and `node.exe` or an outdated architecture.
  for (const stale of ['node', 'node.exe', 'NODE-LICENSE']) {
    fs.rmSync(path.join(outDir, stale), { force: true });
  }

  const url = `https://nodejs.org/dist/v${NODE_VERSION}/${spec.file}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-node-runtime-'));
  try {
    console.log(`Fetching Node.js v${NODE_VERSION} for ${target}...`);
    const archivePath = path.join(tmpDir, spec.file);
    const bytes = await downloadFile(url, archivePath);
    const actual = sha256Hex(bytes);
    if (actual !== spec.sha256) {
      throw new Error(`SHA-256 mismatch for ${spec.file}: expected ${spec.sha256}, got ${actual}`);
    }
    console.log(`Verified SHA-256 (${actual.slice(0, 12)}…)`);

    extractEntries(archivePath, tmpDir, spec);

    const extractedBin = path.join(tmpDir, spec.root, spec.innerBin);
    if (!fs.existsSync(extractedBin)) {
      throw new Error(`Extracted archive did not contain ${spec.root}/${spec.innerBin}`);
    }
    const destBin = path.join(outDir, spec.outBin);
    fs.copyFileSync(extractedBin, destBin);
    if (!spec.isZip) {
      fs.chmodSync(destBin, 0o755);
    }

    // Official Linux Node binaries include ~16-18 MiB of unstripped debug/symbol
    // tables (.debug_*, .symtab, .strtab). Stripping unneeded symbols preserves
    // .dynsym/.dynstr for runtime execution while cutting installer & AppImage size.
    const rawSize = fs.statSync(destBin).size;
    if (process.platform === 'linux' && target === hostTarget()) {
      try {
        execFileSync('strip', ['--strip-unneeded', destBin], { stdio: 'ignore' });
      } catch {
        // Non-fatal: keep the unstripped binary if strip is unavailable.
      }
    }

    const extractedLicense = path.join(tmpDir, spec.root, 'LICENSE');
    if (fs.existsSync(extractedLicense)) {
      fs.copyFileSync(extractedLicense, path.join(outDir, 'NODE-LICENSE'));
    }

    const finalSize = fs.statSync(destBin).size;
    const sizeMb = (finalSize / (1024 * 1024)).toFixed(1);
    const savedNote =
      finalSize < rawSize ? ` (stripped -${((rawSize - finalSize) / (1024 * 1024)).toFixed(1)} MiB)` : '';
    console.log(`Installed ${path.relative(repoRoot, destBin)} (${sizeMb} MiB)${savedNote}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().catch((err) => {
    console.error(`fetch-node-runtime: ${err?.message ?? err}`);
    process.exit(1);
  });
}
