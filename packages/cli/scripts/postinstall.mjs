#!/usr/bin/env node
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installSkills } from '../src/skill.mjs';

/**
 * Decide whether the npm `postinstall` hook may auto-install the stack
 * SKILL.md into detected agent harnesses. It only runs for a global install
 * by a regular user, and never in CI or when the user opted out.
 */
export function shouldAutoInstall(env = process.env, proc = process) {
  if (env.npm_config_global !== 'true') return { run: false, reason: 'not a global install' };
  if (env.CI === 'true' || env.CI === '1') return { run: false, reason: 'CI' };
  if (env.STACK_NO_AUTO_SKILL === '1') return { run: false, reason: 'STACK_NO_AUTO_SKILL=1' };
  if (typeof proc.getuid === 'function' && proc.getuid() === 0) return { run: false, reason: 'root' };
  if (env.SUDO_USER) return { run: false, reason: 'sudo' };
  return { run: true, reason: null };
}

function main() {
  try {
    if (!shouldAutoInstall().run) return;
    // quiet: never overwrites a user-edited SKILL.md
    installSkills({ quiet: true });
  } catch {
    // Postinstall must never fail npm install
  }
}

function invokedDirectly() {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
