#!/usr/bin/env node
import { installSkills } from '../src/skill.mjs';

function main() {
  if (process.env.STACK_NO_AUTO_SKILL === '1' || process.env.CI === 'true') {
    return;
  }
  try {
    installSkills({ quiet: true });
  } catch {
    // Postinstall must never fail npm install
  }
}

main();
