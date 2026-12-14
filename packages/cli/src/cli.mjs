import { getPackageVersion, requireStackPath, resolveStackPath } from './config.mjs';
import {
  getEntryPath,
  listEntries,
  listPresets,
  searchEntries,
  showEntry,
  showPreset,
  tryDelegateToStackCli,
} from './catalog.mjs';
import {
  applyPreset,
  importEntry,
  initProject,
  refreshGitignore,
  removeEntry,
  restoreProject,
  statusProject,
  syncProject,
  updateProject,
} from './project.mjs';
import { repoConnect, repoInfo, repoInit, repoPull } from './repo.mjs';
import {
  marketplaceAdd,
  marketplaceInstall,
  marketplaceList,
  marketplaceRemove,
  marketplaceSearch,
} from './marketplace.mjs';
import { t3Inject, t3Register, t3Status, t3SyncWorktrees } from './t3.mjs';
import { installSkills, skillStatus, uninstallSkills } from './skill.mjs';

const VALUE_FLAGS = new Set([
  'stack',
  'project',
  'kind',
  'to',
  'ref',
  'dir',
  'type',
  'marketplace',
  'thread',
  'prompt',
  'title',
  'worktree',
  'branch',
  'provider',
  'model',
  'harness',
]);

export function parseArgs(argv) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (arg === '-v' || arg === '-V') {
      flags.version = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        const key = arg.slice(2, eq);
        flags[key] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        if (VALUE_FLAGS.has(key) && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
          flags[key] = argv[++i];
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    positionals.push(arg);
  }

  return { positionals, flags };
}

const HELP_ROOT = `stack — standalone CLI for reusable skills, components, styles, presets & T3 Code

Usage:
  stack <command> [options]

Catalog & Project Commands:
  list [--kind <kind>]               List entries in the configured stack repo
  search <query> [--kind <kind>]     Search entries by name, summary, or tags
  show <id>                          Show manifest, files, and docs for an entry
  path <id>                          Print filesystem path for an entry
  preset <list|show|apply> [...]     List, inspect, or apply curated presets
  init                               Initialize stack.toml in the current project
  import <id> [--to <dir>] [--ref]   Import an entry into the current project
  status                             Show status of imported entries
  update [id] [--dry-run]            Update imported entries from the stack repo
  remove <id> [--force]              Remove an imported entry (protects edits)
  sync [--restore] [--dry-run]       Restore missing imported files from stack.toml

Repository Commands:
  repo init <dir>                    Scaffold a new standalone stack repository
  repo connect <url|owner/repo|dir>  Clone or point config to a stack repository
  repo pull                          Pull latest changes (git pull --ff-only)
  repo info                          Show configured stack repo path & counts

Marketplace Commands:
  marketplace list                   List configured external marketplaces
  marketplace add <name> <source>    Add a Claude Skills, shadcn, or GitHub marketplace
  marketplace remove <name>          Remove a configured marketplace
  marketplace search <query>         Search configured marketplaces
  marketplace install <source>       Install a skill or component from a marketplace

T3 Code Commands:
  t3 status                          Show T3 CLI status, worktrees, and threads
  t3 register [--title <title>]      Register the project with T3 Code
  t3 inject <id> [options]           Inject a stack entry into a T3 Code thread
  t3 sync-worktrees                  Sync stack.toml across all git/T3 worktrees

Agent Skill Auto-Discovery:
  skill install [--all] [--harness]  Install the stack SKILL.md into agent harnesses
  skill status                       Check detected harnesses and installation state
  skill uninstall [--harness <name>] Remove installed stack SKILL.md files

Global Options:
  --stack <path>                     Override stack repository path
  --project <dir>                    Target project directory (default: cwd)
  --json                             Emit machine-readable JSON on stdout
  --help, -h                         Show help for root or any subcommand
  --version, -v                      Show CLI version
`;

const COMMAND_HELP = {
  list: 'Usage: stack list [--kind skill|component|style|worker|template|library] [--stack <path>] [--json]',
  search: 'Usage: stack search <query> [--kind <kind>] [--stack <path>] [--json]',
  show: 'Usage: stack show <id> [--stack <path>] [--json]',
  path: 'Usage: stack path <id> [--stack <path>] [--json]',
  preset: 'Usage: stack preset <list | show <name> | apply <name> [--dry-run] [--force]> [--project <dir>] [--json]',
  init: 'Usage: stack init [--project <dir>] [--json]',
  import: 'Usage: stack import <id> [--to <dir>] [--ref <git-ref>] [--dry-run] [--force] [--project <dir>] [--json]',
  status: 'Usage: stack status [--project <dir>] [--stack <path>] [--json]',
  update: 'Usage: stack update [id] [--dry-run] [--keep-mine] [--take-upstream|--force] [--project <dir>] [--json]',
  remove: 'Usage: stack remove <id> [--force] [--project <dir>] [--json]',
  sync: 'Usage: stack sync [--restore] [--dry-run] [--project <dir>] [--json]',
  repo: 'Usage: stack repo <init <dir> | connect <target> [--dir <path>] | pull | info> [--json]',
  marketplace: 'Usage: stack marketplace <list | add <name> <url|repo> [--type claude-skills|shadcn|github] | remove <name> | search <query> | install <source> [--to <dir>] [--dry-run]> [--json]',
  t3: 'Usage: stack t3 <status | register [--title <t>] | inject <id> [--thread <id>|--new] [--prompt <text>] [--worktree <ref>] [--branch <name>] [--provider <p>] [--model <m>] [--inline|--workspace] | sync-worktrees> [--project <dir>] [--json]',
  skill: 'Usage: stack skill <install [--all] [--harness <name>] [--force] | status | uninstall [--harness <name>]> [--json]',
};

const DELEGATABLE_COMMANDS = new Set([
  'list',
  'search',
  'show',
  'path',
  'preset',
  'init',
  'import',
  'status',
  'update',
  'remove',
  'sync',
]);

function formatHuman(result) {
  if (!result || typeof result !== 'object') return String(result ?? '');

  switch (result.command) {
    case 'list':
    case 'search': {
      if (!result.entries.length) return 'No entries found.';
      return result.entries
        .map((e) => `${e.id.padEnd(28)} ${e.summary || ''}`.trimEnd())
        .join('\n');
    }
    case 'show': {
      const lines = [
        `${result.id} (${result.usage})`,
        result.manifest?.summary ? result.manifest.summary : null,
        `Files (${result.files.length}): ${result.files.map((f) => f.path).join(', ')}`,
      ].filter(Boolean);
      return lines.join('\n');
    }
    case 'path':
      return result.path;
    case 'preset': {
      if (result.action === 'list') {
        if (!result.presets.length) return 'No presets found.';
        return result.presets
          .map((p) => `${p.name.padEnd(20)} ${p.description} (${p.imports.length} imports)`.trimEnd())
          .join('\n');
      }
      if (result.action === 'show') {
        const p = result.preset;
        const lines = [`Preset: ${p.name}`, p.description || '', 'Imports:'];
        for (const imp of p.imports) {
          lines.push(`  - ${imp.id}${imp.to ? ` -> ${imp.to}` : ''}`);
        }
        return lines.filter(Boolean).join('\n');
      }
      if (result.action === 'apply') {
        const prefix = result.dryRun ? '[dry-run] ' : '';
        return `${prefix}Applied preset ${result.preset}: ${result.imported.length} imported, ${result.already.length} already present.`;
      }
      break;
    }
    case 'init':
      return `Initialized ${result.path} (${result.entries} entries, .gitignore ${result.gitignore}).`;
    case 'import': {
      const prefix = result.dryRun ? '[dry-run] ' : '';
      const parts = [];
      if (result.imported.length) {
        parts.push(`imported ${result.imported.map((i) => `${i.id} -> ${i.path}`).join(', ')}`);
      }
      if (result.already.length) {
        parts.push(`already imported: ${result.already.join(', ')}`);
      }
      if (result.conflicts?.length) {
        parts.push(`conflicts: ${result.conflicts.join(', ')}`);
      }
      return `${prefix}${parts.join('; ') || 'Nothing to import.'}`;
    }
    case 'status': {
      if (!result.rows.length) return 'No stack imports in this project.';
      return result.rows
        .map((r) => `${r.id.padEnd(28)} ${r.state.padEnd(18)} ${r.path}`)
        .join('\n');
    }
    case 'update': {
      if (result.upToDate) return 'All imports are up to date.';
      const lines = [];
      for (const u of result.updated) lines.push(`updated ${u.id} (${u.changed} file(s))`);
      for (const c of result.conflicts) lines.push(`conflict: ${c}`);
      for (const g of result.gone) lines.push(`gone upstream: ${g}`);
      return lines.join('\n') || 'Update complete.';
    }
    case 'remove': {
      const keptNote = result.kept.length ? ` (kept locally edited: ${result.kept.join(', ')})` : '';
      return `Removed ${result.removed}${keptNote}.`;
    }
    case 'sync':
    case 'restore': {
      const parts = [];
      if (result.restored.length) parts.push(`restored: ${result.restored.join(', ')}`);
      if (result.kept.length) parts.push(`kept: ${result.kept.join(', ')}`);
      if (result.skipped.length) parts.push(`skipped: ${result.skipped.join(', ')}`);
      return parts.join('; ') || 'Sync complete.';
    }
    case 'repo': {
      if (result.action === 'init') {
        return `Initialized stack repo at ${result.path}${result.commit ? ` (${result.commit.slice(0, 7)})` : ''}.`;
      }
      if (result.action === 'connect') {
        return `${result.cloned ? 'Cloned and connected' : 'Connected'} stack repo at ${result.path}.`;
      }
      if (result.action === 'pull') {
        return result.updated
          ? `Updated ${result.path}: ${result.before.slice(0, 7)} -> ${result.after.slice(0, 7)}`
          : `Already up to date (${result.path}).`;
      }
      if (result.action === 'info') {
        if (!result.configured) return 'No stack repository configured.';
        const countsStr = Object.entries(result.counts)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
        return [
          `Path:    ${result.path} (${result.source})`,
          `Remote:  ${result.remote || '(none)'}`,
          `Commit:  ${result.commit ? result.commit.slice(0, 12) : '(not a git repo)'}`,
          `Entries: ${result.totalEntries}${countsStr ? ` (${countsStr})` : ''}`,
          `Presets: ${result.presets}`,
        ].join('\n');
      }
      break;
    }
    case 'marketplace': {
      if (result.action === 'list') {
        if (!result.marketplaces.length) return 'No marketplaces configured.';
        return result.marketplaces
          .map((m) => `${m.name.padEnd(20)} [${m.type}] ${m.source}`)
          .join('\n');
      }
      if (result.action === 'add') {
        return `Added marketplace "${result.marketplace.name}" (${result.marketplace.type}): ${result.marketplace.source}`;
      }
      if (result.action === 'remove') {
        return `Removed marketplace "${result.removed}".`;
      }
      if (result.action === 'search') {
        if (!result.results.length) return 'No marketplace results found.';
        return result.results
          .map((r) => `[${r.marketplace}] ${r.id.padEnd(28)} ${r.summary || ''}`.trimEnd())
          .join('\n');
      }
      if (result.action === 'install') {
        const prefix = result.dryRun ? '[dry-run] ' : '';
        return `${prefix}Installed ${result.id} -> ${result.path} (${result.files.length} file(s))`;
      }
      break;
    }
    case 't3': {
      if (result.action === 'status') {
        const lines = [
          `T3 CLI:    ${result.t3Available ? result.t3Version || 'available' : `unavailable (${result.t3Error})`}`,
          `Main Root: ${result.mainRoot}`,
          `Worktrees: ${result.worktrees.length}`,
          `Threads:   ${result.threads.length}`,
        ];
        return lines.join('\n');
      }
      if (result.action === 'register') {
        return `Registered ${result.projectRoot} with T3 Code.`;
      }
      if (result.action === 'inject') {
        return `Injected ${result.id} (${result.mode}) into thread ${result.threadId}${result.link ? ` (${result.link})` : ''}.`;
      }
      if (result.action === 'sync-worktrees') {
        return [
          `Synced ${result.synced} worktree(s), skipped ${result.skipped}, failed ${result.failed}.`,
          ...result.rows.map((r) => `  [${r.status}] ${r.label}: ${r.detail}`),
        ].join('\n');
      }
      break;
    }
    case 'skill': {
      if (result.action === 'status') {
        return result.harnesses
          .map((h) => {
            const det = h.detected ? 'detected' : 'not-found';
            const inst = h.installed ? (h.current ? 'installed (current)' : 'installed (outdated)') : 'not-installed';
            return `${h.id.padEnd(10)} ${h.name.padEnd(22)} ${det.padEnd(10)} ${inst}`;
          })
          .join('\n');
      }
      if (result.action === 'install') {
        const lines = [];
        for (const x of result.installed) lines.push(`installed: ${x.name} -> ${x.path}`);
        for (const x of result.upToDate) lines.push(`up-to-date: ${x.name} (${x.path})`);
        for (const x of result.errors) lines.push(`error: ${x.name} (${x.error})`);
        if (!lines.length) return 'No agent harnesses detected. Use --all to install into ~/.agents and ~/.claude.';
        return lines.join('\n');
      }
      if (result.action === 'uninstall') {
        if (!result.removed.length) return 'No installed stack skill files found.';
        return result.removed.map((x) => `removed: ${x.name} (${x.path})`).join('\n');
      }
      break;
    }
  }

  return JSON.stringify(result, null, 2);
}

export async function main(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  const cwd = io.cwd || process.cwd();

  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];
  const asJson = Boolean(flags.json);

  if (flags.version && !cmd) {
    const version = getPackageVersion();
    if (asJson) stdout.write(JSON.stringify({ version }) + '\n');
    else stdout.write(`${version}\n`);
    return 0;
  }

  if (!cmd || (flags.help && !cmd)) {
    if (asJson) {
      stdout.write(JSON.stringify({ version: getPackageVersion(), help: HELP_ROOT }) + '\n');
    } else {
      stdout.write(HELP_ROOT + '\n');
    }
    return 0;
  }

  if (flags.help && COMMAND_HELP[cmd]) {
    if (asJson) {
      stdout.write(JSON.stringify({ command: cmd, help: COMMAND_HELP[cmd] }) + '\n');
    } else {
      stdout.write(COMMAND_HELP[cmd] + '\n');
    }
    return 0;
  }

  const stackOpts = { stackPath: typeof flags.stack === 'string' ? flags.stack : undefined, env };
  const projectDir = typeof flags.project === 'string' ? flags.project : cwd;

  try {
    // Auto-delegate catalog/project commands to `<stack>/tools/stack/cli.mjs` when present
    if (DELEGATABLE_COMMANDS.has(cmd) && !flags.native) {
      const resolved = resolveStackPath(stackOpts);
      if (resolved) {
        const delegated = tryDelegateToStackCli(resolved.path, argv, { cwd: projectDir, env });
        if (delegated.delegated) {
          if (delegated.stdout) stdout.write(delegated.stdout);
          if (delegated.stderr) stderr.write(delegated.stderr);
          return delegated.code;
        }
      }
    }

    let result;
    switch (cmd) {
      case 'list': {
        const stackPath = requireStackPath(stackOpts);
        result = listEntries(stackPath, { kind: typeof flags.kind === 'string' ? flags.kind : null });
        break;
      }
      case 'search': {
        const stackPath = requireStackPath(stackOpts);
        result = searchEntries(stackPath, positionals.slice(1).join(' '), {
          kind: typeof flags.kind === 'string' ? flags.kind : null,
        });
        break;
      }
      case 'show': {
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw new Error('Usage: stack show <id>');
        result = showEntry(stackPath, positionals[1]);
        break;
      }
      case 'path': {
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw new Error('Usage: stack path <id>');
        result = getEntryPath(stackPath, positionals[1]);
        break;
      }
      case 'preset': {
        const stackPath = requireStackPath(stackOpts);
        const sub = positionals[1] || 'list';
        if (sub === 'list') {
          result = listPresets(stackPath);
        } else if (sub === 'show') {
          if (!positionals[2]) throw new Error('Usage: stack preset show <name>');
          result = showPreset(stackPath, positionals[2]);
        } else if (sub === 'apply') {
          if (!positionals[2]) throw new Error('Usage: stack preset apply <name>');
          result = applyPreset(stackPath, projectDir, positionals[2], {
            dryRun: Boolean(flags['dry-run']),
            force: Boolean(flags.force),
            ref: typeof flags.ref === 'string' ? flags.ref : undefined,
          });
        } else {
          throw new Error(`Unknown preset subcommand: ${sub}`);
        }
        break;
      }
      case 'init': {
        result = initProject(projectDir);
        break;
      }
      case 'import': {
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw new Error('Usage: stack import <id> [--to <dir>] [--dry-run] [--ref <ref>]');
        result = importEntry(stackPath, projectDir, positionals[1], {
          to: typeof flags.to === 'string' ? flags.to : undefined,
          dryRun: Boolean(flags['dry-run']),
          force: Boolean(flags.force),
          ref: typeof flags.ref === 'string' ? flags.ref : undefined,
        });
        break;
      }
      case 'status': {
        const resolved = resolveStackPath(stackOpts);
        result = statusProject(resolved ? resolved.path : null, projectDir);
        break;
      }
      case 'update': {
        const stackPath = requireStackPath(stackOpts);
        result = updateProject(stackPath, projectDir, positionals[1] || null, {
          dryRun: Boolean(flags['dry-run']),
          force: Boolean(flags.force),
          takeUpstream: Boolean(flags['take-upstream']),
          keepMine: Boolean(flags['keep-mine']),
        });
        break;
      }
      case 'remove': {
        const resolved = resolveStackPath(stackOpts);
        if (!positionals[1]) throw new Error('Usage: stack remove <id> [--force]');
        result = removeEntry(resolved ? resolved.path : null, projectDir, positionals[1], {
          force: Boolean(flags.force),
        });
        break;
      }
      case 'sync': {
        const stackPath = requireStackPath(stackOpts);
        result = syncProject(stackPath, projectDir, {
          dryRun: Boolean(flags['dry-run']),
          restore: Boolean(flags.restore),
          force: Boolean(flags.force),
        });
        break;
      }
      case 'restore': {
        const stackPath = requireStackPath(stackOpts);
        result = restoreProject(stackPath, projectDir, positionals[1] || null, {
          dryRun: Boolean(flags['dry-run']),
          force: Boolean(flags.force),
        });
        break;
      }
      case 'gitignore': {
        result = refreshGitignore(projectDir);
        break;
      }
      case 'repo': {
        const sub = positionals[1];
        if (sub === 'init') {
          result = repoInit(positionals[2], { env, connect: flags['no-connect'] ? false : undefined });
        } else if (sub === 'connect') {
          result = repoConnect(positionals[2], {
            env,
            dir: typeof flags.dir === 'string' ? flags.dir : undefined,
          });
        } else if (sub === 'pull') {
          result = repoPull(stackOpts);
        } else if (sub === 'info') {
          result = repoInfo(stackOpts);
        } else {
          throw new Error(COMMAND_HELP.repo);
        }
        break;
      }
      case 'marketplace': {
        const sub = positionals[1];
        if (sub === 'list') {
          result = marketplaceList({ env });
        } else if (sub === 'add') {
          result = marketplaceAdd(positionals[2], positionals[3], {
            env,
            type: typeof flags.type === 'string' ? flags.type : undefined,
          });
        } else if (sub === 'remove') {
          result = marketplaceRemove(positionals[2], { env });
        } else if (sub === 'search') {
          result = await marketplaceSearch(positionals.slice(2).join(' '), {
            env,
            marketplace: typeof flags.marketplace === 'string' ? flags.marketplace : undefined,
          });
        } else if (sub === 'install') {
          result = await marketplaceInstall(positionals[2], {
            env,
            projectDir,
            to: typeof flags.to === 'string' ? flags.to : undefined,
            dryRun: Boolean(flags['dry-run']),
            force: Boolean(flags.force),
          });
        } else {
          throw new Error(COMMAND_HELP.marketplace);
        }
        break;
      }
      case 't3': {
        const sub = positionals[1];
        if (sub === 'status') {
          result = t3Status({ projectDir });
        } else if (sub === 'register') {
          result = t3Register({
            projectDir,
            title: typeof flags.title === 'string' ? flags.title : undefined,
          });
        } else if (sub === 'inject') {
          const stackPath = requireStackPath(stackOpts);
          result = t3Inject(stackPath, positionals[2], {
            projectDir,
            thread: typeof flags.thread === 'string' ? flags.thread : undefined,
            newThread: Boolean(flags.new),
            prompt: typeof flags.prompt === 'string' ? flags.prompt : undefined,
            title: typeof flags.title === 'string' ? flags.title : undefined,
            worktree: typeof flags.worktree === 'string' ? flags.worktree : undefined,
            branch: typeof flags.branch === 'string' ? flags.branch : undefined,
            provider: typeof flags.provider === 'string' ? flags.provider : undefined,
            model: typeof flags.model === 'string' ? flags.model : undefined,
            workspace: Boolean(flags.workspace),
            inline: Boolean(flags.inline),
            to: typeof flags.to === 'string' ? flags.to : undefined,
            force: Boolean(flags.force),
          });
        } else if (sub === 'sync-worktrees') {
          const stackPath = requireStackPath(stackOpts);
          result = t3SyncWorktrees(stackPath, {
            projectDir,
            dryRun: Boolean(flags['dry-run']),
            restore: Boolean(flags.restore),
          });
        } else {
          throw new Error(COMMAND_HELP.t3);
        }
        break;
      }
      case 'skill': {
        const sub = positionals[1] || 'status';
        if (sub === 'install') {
          result = installSkills({
            env,
            all: Boolean(flags.all),
            harness: typeof flags.harness === 'string' ? flags.harness : undefined,
            force: Boolean(flags.force),
          });
        } else if (sub === 'status') {
          result = skillStatus({ env });
        } else if (sub === 'uninstall') {
          result = uninstallSkills({
            env,
            harness: typeof flags.harness === 'string' ? flags.harness : undefined,
          });
        } else {
          throw new Error(COMMAND_HELP.skill);
        }
        break;
      }
      default:
        throw new Error(`Unknown command "${cmd}". Run \`stack --help\` for usage.`);
    }

    if (asJson) {
      stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      stdout.write(formatHuman(result) + '\n');
    }
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (asJson) {
      stdout.write(JSON.stringify({ ok: false, error: msg, code: 1 }) + '\n');
    } else {
      stderr.write(`Error: ${msg}\n`);
    }
    return 1;
  }
}
