#!/usr/bin/env node
// Keep this file free of modern syntax and static imports so the version
// guard runs before any module that may need a newer Node.
const MIN_NODE_MAJOR = 22;
const major = Number(String(process.versions.node || '0').split('.')[0]);
if (!Number.isFinite(major) || major < MIN_NODE_MAJOR) {
  process.stderr.write(
    `stack-cli requires Node.js >= ${MIN_NODE_MAJOR} (found v${process.versions.node}).\n` +
      'Upgrade Node (https://nodejs.org) or use a version manager such as fnm, nvm, or volta.\n',
  );
  process.exit(1);
}

const { main } = await import('../src/cli.mjs');
const code = await main(process.argv.slice(2));
if (typeof code === 'number' && code !== 0) {
  process.exitCode = code;
}
