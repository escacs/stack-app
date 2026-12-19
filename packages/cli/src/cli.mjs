import fs from 'node:fs';
import path from 'node:path';
import { getPackageVersion, readConfig, requireStackPath, resolveStackPath, updateConfig } from './config.mjs';
import { cleanTags, parseFrontmatter } from './meta.mjs';
import { createUi, sanitizeDeep, sanitizeText } from './ui.mjs';

const VALUE_FLAGS = new Set([
  'stack',
  'project',
  'kind',
  'to',
  'ref',
  'file',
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
  'color',
  'name',
  'summary',
  'tags',
  'status',
  'message',
  'body',
  'slug',
  'init',
  'connect',
]);

const VALID_COLOR_MODES = new Set(['auto', 'always', 'never']);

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

function usageError(msg) {
  const err = new Error(msg);
  err.exitCode = 2;
  return err;
}

function classifyExitCode(err) {
  if (err && typeof err.exitCode === 'number') return err.exitCode;
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/^Forbidden:/i.test(msg)) return 77;
  if (/^Usage:/i.test(msg)) return 2;
  if (/not found/i.test(msg)) return 4;
  if (/\bconflict/i.test(msg)) return 3;
  return 1;
}

const COMMAND_HELP = {
  setup: 'Usage: stack setup [--init [dir] | --connect <target> [--dir <path>]] [--defaults] [--skip-marketplaces] [--skip-skills] [--json]',
  onboard: 'Usage: stack setup [--init [dir] | --connect <target> [--dir <path>]] [--defaults] [--skip-marketplaces] [--skip-skills] [--json]',
  doctor: 'Usage: stack doctor [--stack <path>] [--project <dir>] [--strict] [--json]',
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
  auth: 'Usage: stack auth status [--stack <dir>] [--json]',
  repo: 'Usage: stack repo <init <dir> | connect <target> [--dir <path>] | pull | info | curate <source> [--kind <k>] [--name <slug>] [--summary <text>] [--tags a,b] [--dry-run] | update-entry <id> [--summary <text>] [--tags a,b] [--status active|experimental|deprecated] | remove-entry <id> | publish [--message <msg>] [--body <text>] [--branch <name>] [--pr] [--draft]> [--json]',
  marketplace: 'Usage: stack marketplace <list | add <name> <url|repo> [--type claude-skills|shadcn|github|skills.sh] | remove <name> | search <query> | install <source> [--to <dir>] [--dry-run]> [--json]',
  t3: 'Usage: stack t3 <status | register [--title <t>] | inject <id> [--thread <id>|--new] [--prompt <text>] [--worktree <ref>] [--branch <name>] [--provider <p>] [--model <m>] [--inline|--workspace] | sync-worktrees> [--project <dir>] [--json]',
  skill: 'Usage: stack skill <install [--all] [--harness <name>] [--force] [--quiet] | status | uninstall [--harness <name>]> [--json]',
};

function formatRootHelp(ui, { configured = true } = {}) {
  const version = getPackageVersion();
  const blocks = [
    ui.section('stack', `skills, components, styles & presets  v${version}`),
    '',
    `  ${ui.c.muted('Usage:')}  stack <command> [options]`,
    '',
    ui.section('Getting Started'),
    ui.table([
      [ui.c.cyan('setup'), 'Guided first-time setup (stack repo, marketplaces, skills)'],
      [ui.c.cyan('doctor'), 'Check Node, Git, GitHub auth, stack repo & agent skills'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('Catalog & Project'),
    ui.table([
      [ui.c.cyan('list [--kind <kind>]'), 'List entries in the configured stack repo'],
      [ui.c.cyan('search <query> [--kind]'), 'Search entries by name, summary, or tags'],
      [ui.c.cyan('show <id>'), 'Show manifest, files, and docs for an entry'],
      [ui.c.cyan('path <id>'), 'Print filesystem path for an entry'],
      [ui.c.cyan('preset <list|show|apply>'), 'List, inspect, or apply curated presets'],
      [ui.c.cyan('init'), 'Initialize stack.toml in the current project'],
      [ui.c.cyan('import <id> [--to <dir>]'), 'Import an entry into the current project'],
      [ui.c.cyan('status'), 'Show status of imported entries'],
      [ui.c.cyan('update [id] [--dry-run]'), 'Update imported entries from the stack repo'],
      [ui.c.cyan('remove <id> [--force]'), 'Remove an imported entry (protects edits)'],
      [ui.c.cyan('sync [--restore]'), 'Restore missing imported files from stack.toml'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('Repository & Curation'),
    ui.table([
      [ui.c.cyan('repo init <dir>'), 'Scaffold a new standalone stack repository'],
      [ui.c.cyan('repo connect <target>'), 'Clone or point config to a stack repository'],
      [ui.c.cyan('repo pull'), 'Pull latest changes (git pull --ff-only)'],
      [ui.c.cyan('repo info'), 'Show configured stack repo path & counts'],
      [ui.c.cyan('repo curate <source>'), 'Curate a marketplace item into the stack repo'],
      [ui.c.cyan('repo update-entry <id>'), 'Update summary, tags, or status of an entry'],
      [ui.c.cyan('repo remove-entry <id>'), 'Remove an entry from the stack repo'],
      [ui.c.cyan('repo publish [--pr]'), 'Commit and push or open a PR for repo edits'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('GitHub Auth & Permissions'),
    ui.table([
      [ui.c.cyan('auth status'), 'Show GitHub identity, role, branch rules & workflow'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('Marketplaces'),
    ui.table([
      [ui.c.cyan('marketplace list'), 'List configured external marketplaces'],
      [ui.c.cyan('marketplace add <n> <src>'), 'Add a Claude Skills, skills.sh, shadcn, or GitHub source'],
      [ui.c.cyan('marketplace remove <name>'), 'Remove a configured marketplace'],
      [ui.c.cyan('marketplace search <q>'), 'Search configured marketplaces'],
      [ui.c.cyan('marketplace install <src>'), 'Install a skill or component from a marketplace'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('T3 Code & Agent Skills'),
    ui.table([
      [ui.c.cyan('t3 status'), 'Show T3 CLI status, worktrees, and threads'],
      [ui.c.cyan('t3 register [--title]'), 'Register the project with T3 Code'],
      [ui.c.cyan('t3 inject <id> [opts]'), 'Inject a stack entry into a T3 Code thread'],
      [ui.c.cyan('t3 sync-worktrees'), 'Sync stack.toml across all git/T3 worktrees'],
      [ui.c.cyan('skill status'), 'Check detected harnesses and install state'],
      [ui.c.cyan('skill install [--all]'), 'Install the stack SKILL.md into harnesses'],
      [ui.c.cyan('skill uninstall'), 'Remove installed stack SKILL.md files'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.section('Global Options'),
    ui.table([
      [ui.c.muted('--stack <path>'), 'Override stack repository path'],
      [ui.c.muted('--project <dir>'), 'Target project directory (default: cwd)'],
      [ui.c.muted('--color=auto|always|never'), 'Control ANSI color output'],
      [ui.c.muted('--json'), 'Emit machine-readable JSON on stdout'],
      [ui.c.muted('--help, -h'), 'Show help for root or any subcommand'],
      [ui.c.muted('--version, -v'), 'Show CLI version'],
    ], null, { indent: '  ', gap: 3 }),
    '',
    ui.hint(
      configured
        ? 'Run stack <cmd> --help for command-specific options.'
        : 'New here? Run stack setup for guided first-time setup, or stack doctor to check your environment.',
    ),
  ];
  return blocks.join('\n');
}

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

function kindBadge(kind, ui) {
  switch (kind) {
    case 'skill': return ui.badge('skill', 'cyan');
    case 'component': return ui.badge('component', 'accent');
    case 'style': return ui.badge('style', 'amber');
    case 'worker': return ui.badge('worker', 'green');
    case 'template': return ui.badge('template', 'info');
    case 'library': return ui.badge('library', 'muted');
    default: return ui.badge(kind || 'entry', 'muted');
  }
}

function statusBadge(status, ui) {
  switch (status) {
    case 'active': return ui.badge('active', 'green');
    case 'experimental': return ui.badge('experimental', 'amber');
    case 'deprecated': return ui.badge('deprecated', 'red');
    default: return ui.badge(status || 'active', 'muted');
  }
}

function roleBadge(role, ui) {
  switch (role) {
    case 'admin': return ui.badge('admin', 'green');
    case 'maintainer': return ui.badge('maintainer', 'green');
    case 'contributor': return ui.badge('contributor', 'cyan');
    case 'local-owner': return ui.badge('local-owner', 'cyan');
    case 'reader': return ui.badge('reader', 'amber');
    default: return ui.badge(role || 'unknown', 'muted');
  }
}

function workflowBadge(workflow, ui) {
  switch (workflow) {
    case 'direct-push': return ui.badge('direct-push', 'green');
    case 'pull-request': return ui.badge('pull-request', 'accent');
    case 'fork-pr': return ui.badge('fork-pr', 'cyan');
    case 'read-only': return ui.badge('read-only', 'amber');
    default: return ui.badge(workflow || 'unknown', 'muted');
  }
}

function formatImportState(state, ui) {
  switch (state) {
    case 'up-to-date':
      return `${ui.c.green(ui.glyph('ok'))} ${ui.c.green('Up to date')}`;
    case 'update-available':
    case 'outdated':
      return `${ui.c.amber(ui.glyph('warn'))} ${ui.c.amber('Update available')}`;
    case 'edited':
    case 'locally-edited':
    case 'modified':
    case 'conflict':
      return `${ui.c.cyan(ui.glyph('dot'))} ${ui.c.cyan('Edited')}`;
    case 'missing':
    case 'gone':
    case 'gone-upstream':
      return `${ui.c.red(ui.glyph('err'))} ${ui.c.red('Missing/Gone')}`;
    default:
      return `${ui.c.muted(ui.glyph('dot'))} ${state}`;
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatHuman(rawResult, ui = createUi()) {
  if (!rawResult || typeof rawResult !== 'object') return sanitizeText(rawResult);
  // Every string in a result may come from an untrusted catalog, marketplace,
  // or git remote: strip terminal escapes before adding our own styling.
  const result = sanitizeDeep(rawResult);

  switch (result.command) {
    case 'list':
    case 'search': {
      const title = result.command === 'search'
        ? `Search "${result.query}"`
        : (result.kind ? `Catalog (${result.kind})` : 'Catalog');
      if (!result.entries.length) {
        return [
          ui.section(title, '0 entries'),
          `  ${ui.c.muted(ui.glyph('dot'))} No entries found.`,
          ui.hint('Try a broader query or run stack marketplace search <query>.'),
        ].join('\n');
      }
      const rows = result.entries.map((e) => {
        const tags = cleanTags(e.tags || [], { name: e.name, id: e.id, kind: e.kind });
        return [
          kindBadge(e.kind, ui),
          ui.c.bold(e.id),
          ui.c.muted(tags.slice(0, 3).join(', ')),
          e.summary || '',
        ];
      });
      const countLabel = `${result.entries.length} ${result.entries.length === 1 ? 'entry' : 'entries'}`;
      return [
        ui.section(title, countLabel),
        ui.table(rows, ['KIND', 'ENTRY', 'TAGS', 'SUMMARY']),
        ui.hint('Run stack show <id> to inspect, or stack import <id> to add to your project.'),
      ].join('\n');
    }

    case 'show': {
      if (typeof result.file === 'string') {
        return result.text ?? '';
      }
      const m = result.manifest || {};
      const tags = cleanTags(m.tags || [], { name: m.name, id: result.id, kind: m.kind });
      const targets = Array.isArray(m.targets)
        ? m.targets.filter((t) => String(t).toLowerCase() !== 'any')
        : [];
      const lines = [
        `${ui.c.bold(result.id)}  ${kindBadge(m.kind, ui)} ${statusBadge(m.status || 'active', ui)}`,
      ];
      if (m.summary) {
        lines.push(`  ${m.summary}`);
      }
      const pairs = [
        ['Usage', result.usage],
        ['Tags', tags.length ? tags.join(', ') : null],
        ['Targets', targets.length ? targets.join(', ') : null],
        ['Origin', m.origin && m.origin !== 'local' ? m.origin : null],
        ['Upstream', m.upstream?.source ? `${m.upstream.source}${m.upstream.curatedBy ? ` (curated by ${m.upstream.curatedBy})` : ''}` : null],
        ['Files', `${result.files.length} file(s)`],
      ];
      const kvBlock = ui.kv(pairs);
      if (kvBlock) {
        lines.push('', kvBlock);
      }
      if (result.files.length) {
        lines.push('', ui.section('Files', `${result.files.length}`));
        const fileRows = result.files.map((f) => [
          `${ui.c.muted(ui.glyph('bullet'))} ${f.path}`,
          ui.c.muted(formatBytes(f.size)),
        ]);
        lines.push(ui.table(fileRows, null, { indent: '  ', gap: 3 }));
      }
      if (result.doc) {
        const body = parseFrontmatter(result.doc).body.trim();
        if (body) {
          const preview = body.split(/\r?\n/).slice(0, 8);
          lines.push('', ui.section('Documentation'));
          for (const line of preview) {
            lines.push(`  ${ui.c.dim(line)}`);
          }
        }
      }
      lines.push('', ui.hint(`Run stack import ${result.id} to import into this project.`));
      return lines.join('\n');
    }

    case 'path':
      return result.path;

    case 'preset': {
      if (result.action === 'list') {
        if (!result.presets.length) {
          return [
            ui.section('Presets', '0 presets'),
            `  ${ui.c.muted(ui.glyph('dot'))} No presets found.`,
          ].join('\n');
        }
        const rows = result.presets.map((p) => [
          ui.c.bold(p.name),
          ui.c.cyan(`${p.imports.length} import(s)`),
          p.description || '',
        ]);
        return [
          ui.section('Presets', `${result.presets.length} preset(s)`),
          ui.table(rows, ['PRESET', 'IMPORTS', 'DESCRIPTION']),
          ui.hint('Run stack preset show <name> or stack preset apply <name>.'),
        ].join('\n');
      }
      if (result.action === 'show') {
        const p = result.preset;
        const lines = [ui.section(`Preset ${p.name}`, `${p.imports.length} import(s)`)];
        if (p.description) lines.push(`  ${p.description}`);
        lines.push('');
        for (const imp of p.imports) {
          const dest = imp.to ? ` ${ui.glyph('arrow')} ${imp.to}` : '';
          lines.push(`  ${ui.c.muted(ui.glyph('bullet'))} ${ui.c.bold(imp.id)}${ui.c.muted(dest)}`);
        }
        lines.push('', ui.hint(`Run stack preset apply ${p.name} to import all entries.`));
        return lines.join('\n');
      }
      if (result.action === 'apply') {
        const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
        const lines = [
          `${prefix}${ui.c.green(ui.glyph('ok'))} Applied preset ${ui.c.bold(result.preset)}`,
        ];
        for (const imp of result.imported || []) {
          lines.push(`  ${ui.c.green(ui.glyph('ok'))} ${imp.id} ${ui.c.muted(`${ui.glyph('arrow')} ${imp.path}`)}`);
        }
        for (const already of result.already || []) {
          lines.push(`  ${ui.c.muted(ui.glyph('bullet'))} ${already} ${ui.c.muted('(already present)')}`);
        }
        for (const conf of result.conflicts || []) {
          lines.push(`  ${ui.c.amber(ui.glyph('warn'))} ${conf} ${ui.c.amber('(conflict)')}`);
        }
        return lines.join('\n');
      }
      break;
    }

    case 'init':
      return [
        `${ui.c.green(ui.glyph('ok'))} Initialized ${ui.c.bold(result.path)}`,
        ui.kv([
          ['Entries', String(result.entries)],
          ['Gitignore', String(result.gitignore)],
        ]),
        ui.hint('Run stack list to browse entries or stack import <id> to add one.'),
      ].join('\n');

    case 'import': {
      const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
      const lines = [];
      for (const i of result.imported || []) {
        lines.push(`${prefix}${ui.c.green(ui.glyph('ok'))} Imported ${ui.c.bold(i.id)} ${ui.c.muted(`${ui.glyph('arrow')} ${i.path}`)}`);
      }
      for (const a of result.already || []) {
        lines.push(`${prefix}${ui.c.muted(ui.glyph('bullet'))} Already imported: ${a}`);
      }
      for (const conf of result.conflicts || []) {
        lines.push(`${prefix}${ui.c.amber(ui.glyph('warn'))} Conflict: ${conf}`);
      }
      if (!lines.length) {
        lines.push(`${prefix}${ui.c.muted(ui.glyph('bullet'))} Nothing to import.`);
      }
      return lines.join('\n');
    }

    case 'status': {
      if (!result.rows.length) {
        return [
          ui.section('Project Status', '0 imports'),
          `  ${ui.c.muted(ui.glyph('dot'))} No stack imports in this project.`,
          ui.hint('Run stack import <id> to import an entry.'),
        ].join('\n');
      }
      const rows = result.rows.map((r) => [
        ui.c.bold(r.id),
        formatImportState(r.state, ui),
        ui.c.muted(r.path),
      ]);
      const hasUpdates = result.rows.some((r) => r.state === 'update-available' || r.state === 'outdated');
      const hasMissing = result.rows.some((r) => r.state === 'missing' || r.state === 'gone');
      const nextHint = hasUpdates
        ? 'Run stack update to apply available upstream updates.'
        : hasMissing
          ? 'Run stack sync --restore to restore missing files.'
          : 'All tracked imports are accounted for.';
      return [
        ui.section('Project Status', `${result.rows.length} import(s)`),
        ui.table(rows, ['ENTRY', 'STATUS', 'PATH']),
        ui.hint(nextHint),
      ].join('\n');
    }

    case 'update': {
      if (result.upToDate) {
        return `${ui.c.green(ui.glyph('ok'))} All imports are up to date.`;
      }
      const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
      const lines = [];
      for (const u of result.updated || []) {
        lines.push(`${prefix}${ui.c.green(ui.glyph('ok'))} Updated ${ui.c.bold(u.id)} ${ui.c.muted(`(${u.changed} file(s))`)}`);
      }
      for (const conf of result.conflicts || []) {
        lines.push(`${prefix}${ui.c.amber(ui.glyph('warn'))} Conflict: ${conf}`);
      }
      for (const g of result.gone || []) {
        lines.push(`${prefix}${ui.c.red(ui.glyph('err'))} Gone upstream: ${g}`);
      }
      return lines.join('\n') || `${ui.c.green(ui.glyph('ok'))} Update complete.`;
    }

    case 'remove': {
      const lines = [`${ui.c.green(ui.glyph('ok'))} Removed ${ui.c.bold(result.removed)}`];
      if (result.kept?.length) {
        lines.push(`  ${ui.c.amber(ui.glyph('warn'))} Kept locally edited: ${result.kept.join(', ')}`);
      }
      return lines.join('\n');
    }

    case 'sync':
    case 'restore': {
      const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
      const lines = [];
      for (const r of result.restored || []) {
        lines.push(`${prefix}${ui.c.green(ui.glyph('ok'))} Restored ${ui.c.bold(r)}`);
      }
      for (const k of result.kept || []) {
        lines.push(`${prefix}${ui.c.muted(ui.glyph('bullet'))} Kept ${k}`);
      }
      for (const s of result.skipped || []) {
        lines.push(`${prefix}${ui.c.amber(ui.glyph('warn'))} Skipped ${s}`);
      }
      return lines.join('\n') || `${prefix}${ui.c.green(ui.glyph('ok'))} Sync complete.`;
    }

    case 'gitignore': {
      return `${ui.c.green(ui.glyph('ok'))} Refreshed .gitignore ${ui.c.muted(`(${result.status || 'updated'})`)}`;
    }

    case 'auth': {
      if (result.action === 'status') {
        const userDisplay = result.user?.name && result.user.name !== result.user.login
          ? `${result.user.login} (${result.user.name})`
          : (result.login || result.user?.login || 'local');
        const branchLabel = result.defaultBranch
          ? `${result.defaultBranch} ${result.defaultBranchProtected
            ? ui.c.amber(
              result.requiresPullRequest
                ? `(protected, PR required${result.requiredApprovals ? `, ${result.requiredApprovals} approval${result.requiredApprovals === 1 ? '' : 's'}` : ''})`
                : '(protected)',
            )
            : ui.c.muted('(unprotected)')}`
          : ui.c.muted('(none)');
        const cap = (ok, label) => ok
          ? ui.c.green(`${ui.glyph('ok')} ${label}`)
          : ui.c.muted(`${ui.glyph('err')} ${label}`);
        const capabilities = [
          cap(result.canPushDirect, 'push direct'),
          cap(result.canOpenPr, 'open PR'),
          cap(result.canMerge, 'merge PR'),
        ].join('   ');
        const lines = [
          ui.section('Auth Status', roleBadge(result.role, ui)),
          ui.kv([
            ['Identity', `${ui.c.bold(userDisplay)} ${ui.c.muted(`[${result.source}]`)}`],
            ['Role', `${roleBadge(result.role, ui)} ${ui.c.muted(`(${result.roleReason})`)}`],
            ['Repository', result.repoSlug || result.stackPath || ui.c.muted('(not configured)')],
            ['Default Branch', branchLabel],
            ['Capabilities', capabilities],
            ['Workflow', workflowBadge(result.recommendedWorkflow, ui)],
            ['Archived', result.archived ? ui.c.red('yes (read-only)') : null],
          ]),
        ];
        if (result.recommendedWorkflow === 'read-only') {
          lines.push(ui.hint('Permissions are managed on GitHub repository settings and branch protection rules.'));
        }
        return lines.join('\n');
      }
      break;
    }

    case 'repo': {
      if (result.action === 'init') {
        return [
          `${ui.c.green(ui.glyph('ok'))} Initialized stack repository at ${ui.c.bold(result.path)}`,
          ui.kv([
            ['Commit', result.commit ? result.commit.slice(0, 12) : '(none)'],
            ['Connected', result.connected ? 'yes' : 'no'],
          ]),
          ui.hint('Run stack list to inspect starter entries.'),
        ].join('\n');
      }
      if (result.action === 'connect') {
        const verb = result.cloned ? 'Cloned and connected' : 'Connected';
        return [
          `${ui.c.green(ui.glyph('ok'))} ${verb} stack repository`,
          ui.kv([
            ['Path', result.path],
            ['Remote', result.remote || ui.c.muted('(local)')],
          ]),
          ui.hint('Run stack list to browse entries, or stack init inside a project.'),
        ].join('\n');
      }
      if (result.action === 'pull') {
        if (result.updated) {
          return `${ui.c.green(ui.glyph('ok'))} Updated ${ui.c.bold(result.path)} ${ui.c.muted(`${result.before.slice(0, 7)} ${ui.glyph('arrow')} ${result.after.slice(0, 7)}`)}`;
        }
        return `${ui.c.green(ui.glyph('ok'))} Already up to date ${ui.c.muted(`(${result.path})`)}`;
      }
      if (result.action === 'info') {
        if (!result.configured) {
          return [
            `${ui.c.amber(ui.glyph('warn'))} No stack repository configured.`,
            ui.hint('Run stack repo init <dir> or stack repo connect <url-or-path>.'),
          ].join('\n');
        }
        const countsStr = Object.entries(result.counts || {})
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
        return [
          ui.section('Stack Repository', ui.badge(result.source || 'configured', 'cyan')),
          ui.kv([
            ['Path', result.path],
            ['Remote', result.remote || ui.c.muted('(local only)')],
            ['Commit', result.commit ? result.commit.slice(0, 12) : ui.c.muted('(not a git repo)')],
            ['Entries', `${result.totalEntries}${countsStr ? ` (${countsStr})` : ''}`],
            ['Presets', String(result.presets)],
          ]),
        ].join('\n');
      }
      if (result.action === 'curate') {
        const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
        return [
          `${prefix}${ui.c.green(ui.glyph('ok'))} Curated ${ui.c.bold(result.id)} ${ui.c.muted(`${ui.glyph('arrow')} ${result.path}`)}`,
          ui.kv([
            ['Kind', kindBadge(result.kind, ui)],
            ['Summary', result.summary || ui.c.muted('(none)')],
            ['Tags', result.tags?.length ? result.tags.join(', ') : null],
            ['Files', `${result.files.length} (${result.files.join(', ')})`],
            ['Upstream', result.upstream?.source],
            ['Curated By', result.upstream?.curatedBy],
          ]),
          ui.hint('Run stack repo publish to commit and share with your team.'),
        ].join('\n');
      }
      if (result.action === 'update-entry') {
        return [
          `${ui.c.green(ui.glyph('ok'))} Updated ${ui.c.bold(result.id)}`,
          ui.kv([
            ['Status', statusBadge(result.status, ui)],
            ['Summary', result.summary || ui.c.muted('(none)')],
            ['Tags', result.tags?.length ? result.tags.join(', ') : ui.c.muted('(none)')],
            ['Path', result.path],
          ]),
        ].join('\n');
      }
      if (result.action === 'remove-entry') {
        return `${ui.c.green(ui.glyph('ok'))} Removed ${ui.c.bold(result.id)} ${ui.c.muted(`(${result.path})`)}`;
      }
      if (result.action === 'publish') {
        if (result.nothingToPublish) {
          return `${ui.c.muted(ui.glyph('bullet'))} Nothing to publish — working tree is clean.`;
        }
        const lines = [
          `${ui.c.green(ui.glyph('ok'))} Published ${ui.c.bold(result.commit.slice(0, 7))} on ${ui.c.cyan(result.branch)}`,
          ui.kv([
            ['Mode', ui.badge(result.mode, result.mode === 'pr' ? 'accent' : 'green')],
            ['Message', result.message],
            ['Changes', `${result.filesChanged} file(s)`],
            ['Pushed', result.pushed ? ui.c.green('yes') : ui.c.muted('local commit only')],
            ['PR', result.prUrl || null],
          ]),
        ];
        if (result.mode === 'pr' && !result.prUrl && result.prCommand) {
          lines.push(ui.hint(`Create PR: ${result.prCommand}`));
        }
        return lines.join('\n');
      }
      break;
    }

    case 'marketplace': {
      if (result.action === 'list') {
        if (!result.marketplaces.length) {
          return [
            ui.section('Marketplaces', '0 configured'),
            `  ${ui.c.muted(ui.glyph('dot'))} No marketplaces configured.`,
            ui.hint('Run stack marketplace add <name> <url-or-repo> to add one.'),
          ].join('\n');
        }
        const rows = result.marketplaces.map((m) => [
          ui.c.bold(m.name),
          ui.badge(m.type, 'cyan'),
          ui.c.muted(m.source),
        ]);
        return [
          ui.section('Marketplaces', `${result.marketplaces.length} configured`),
          ui.table(rows, ['NAME', 'TYPE', 'SOURCE']),
          ui.hint('Run stack marketplace search <query> to discover items.'),
        ].join('\n');
      }
      if (result.action === 'add') {
        return [
          `${ui.c.green(ui.glyph('ok'))} Added marketplace ${ui.c.bold(result.marketplace.name)} ${ui.badge(result.marketplace.type, 'cyan')}`,
          ui.kv([['Source', result.marketplace.source]]),
        ].join('\n');
      }
      if (result.action === 'remove') {
        return `${ui.c.green(ui.glyph('ok'))} Removed marketplace ${ui.c.bold(result.removed)}`;
      }
      if (result.action === 'search') {
        const lines = [ui.section(`Marketplace Search "${result.query}"`, `${result.results.length} result(s)`)];
        if (!result.results.length) {
          lines.push(`  ${ui.c.muted(ui.glyph('dot'))} No marketplace results found.`);
        } else {
          const rows = result.results.map((r) => [
            ui.badge(r.marketplace, 'cyan'),
            ui.c.bold(r.format === 'skills.sh' && r.installRef ? r.installRef : r.id),
            r.summary || (r.format === 'skills.sh' && r.source
              ? `${r.source}${r.installs ? ` (${r.installs.toLocaleString()} installs)` : ''}`
              : ''),
          ]);
          lines.push(ui.table(rows, ['MARKETPLACE', 'ENTRY', 'SUMMARY']));
        }
        for (const e of result.errors || []) {
          lines.push(`  ${ui.c.amber(ui.glyph('warn'))} ${e.marketplace}: ${e.error}`);
        }
        lines.push(ui.hint('Install with stack marketplace install <marketplace>:<name> or curate with stack repo curate.'));
        return lines.join('\n');
      }
      if (result.action === 'install') {
        const prefix = result.dryRun ? `${ui.badge('dry-run', 'amber')} ` : '';
        const lines = [
          `${prefix}${ui.c.green(ui.glyph('ok'))} Installed ${ui.c.bold(result.id)} ${ui.c.muted(`${ui.glyph('arrow')} ${result.path}`)}`,
          ui.kv([
            ['Files', `${result.files.length} file(s)`],
            ['Source', result.source],
            ['Dependencies', result.dependencies?.length ? result.dependencies.join(', ') : null],
          ]),
        ];
        return lines.join('\n');
      }
      break;
    }

    case 't3': {
      if (result.action === 'status') {
        return [
          ui.section('T3 Code', result.t3Available ? ui.badge('available', 'green') : ui.badge('unavailable', 'amber')),
          ui.kv([
            ['T3 CLI', result.t3Available ? (result.t3Version || 'available') : `unavailable (${result.t3Error})`],
            ['Main Root', result.mainRoot],
            ['Worktrees', String(result.worktrees.length)],
            ['Threads', String(result.threads.length)],
          ]),
        ].join('\n');
      }
      if (result.action === 'register') {
        return `${ui.c.green(ui.glyph('ok'))} Registered ${ui.c.bold(result.projectRoot)} with T3 Code.`;
      }
      if (result.action === 'inject') {
        return [
          `${ui.c.green(ui.glyph('ok'))} Injected ${ui.c.bold(result.id)} ${ui.badge(result.mode, 'cyan')}`,
          ui.kv([
            ['Thread', result.threadId],
            ['Link', result.link || null],
          ]),
        ].join('\n');
      }
      if (result.action === 'sync-worktrees') {
        const lines = [
          ui.section('T3 Worktree Sync', `${result.synced} synced, ${result.skipped} skipped, ${result.failed} failed`),
        ];
        if (result.rows?.length) {
          const rows = result.rows.map((r) => {
            const g = r.status === 'synced'
              ? ui.c.green(ui.glyph('ok'))
              : r.status === 'failed'
                ? ui.c.red(ui.glyph('err'))
                : ui.c.muted(ui.glyph('bullet'));
            return [`${g} ${r.status}`, ui.c.bold(r.label), r.detail || ''];
          });
          lines.push(ui.table(rows, ['STATUS', 'WORKTREE', 'DETAIL']));
        }
        return lines.join('\n');
      }
      break;
    }

    case 'skill': {
      if (result.action === 'status') {
        const rows = result.harnesses.map((h) => [
          ui.c.bold(h.id),
          h.name,
          h.detected ? ui.c.green(`${ui.glyph('ok')} detected`) : ui.c.muted(`${ui.glyph('bullet')} not found`),
          h.installed
            ? (h.current
              ? ui.c.green(`${ui.glyph('ok')} installed`)
              : h.modified
                ? ui.c.cyan(`${ui.glyph('dot')} edited`)
                : ui.c.amber(`${ui.glyph('warn')} outdated`))
            : ui.c.muted('not installed'),
        ]);
        return [
          ui.section('Agent Harnesses', `${result.installedCount ?? 0} installed`),
          ui.table(rows, ['ID', 'HARNESS', 'DETECTED', 'SKILL']),
          ui.hint('Run stack skill install [--all] to install the stack SKILL.md.'),
        ].join('\n');
      }
      if (result.action === 'install') {
        const lines = [];
        for (const x of result.installed || []) {
          lines.push(`${ui.c.green(ui.glyph('ok'))} Installed ${ui.c.bold(x.name)} ${ui.c.muted(`${ui.glyph('arrow')} ${x.path}`)}`);
        }
        for (const x of result.upToDate || []) {
          lines.push(`${ui.c.muted(ui.glyph('bullet'))} Up to date: ${x.name} ${ui.c.muted(`(${x.path})`)}`);
        }
        for (const x of result.preserved || []) {
          lines.push(`${ui.c.amber(ui.glyph('warn'))} Kept your edited ${x.name} skill ${ui.c.muted(`(${x.path})`)}`);
        }
        if (result.preserved?.length) {
          lines.push(ui.hint('Run stack skill install --force to overwrite edited SKILL.md files.'));
        }
        for (const x of result.errors || []) {
          lines.push(`${ui.c.red(ui.glyph('err'))} Error: ${x.name} (${x.error})`);
        }
        if (!lines.length) {
          lines.push(
            `${ui.c.muted(ui.glyph('dot'))} No agent harnesses detected.`,
            ui.hint('Use stack skill install --all to install into ~/.agents and ~/.claude.'),
          );
        }
        return lines.join('\n');
      }
      if (result.action === 'uninstall') {
        if (!result.removed?.length) {
          return `${ui.c.muted(ui.glyph('dot'))} No installed stack skill files found.`;
        }
        return result.removed
          .map((x) => `${ui.c.green(ui.glyph('ok'))} Removed ${ui.c.bold(x.name)} ${ui.c.muted(`(${x.path})`)}`)
          .join('\n');
      }
      break;
    }

    case 'doctor': {
      const iconFor = (status) => {
        if (status === 'ok') return ui.c.green(ui.glyph('ok'));
        if (status === 'error') return ui.c.red(ui.glyph('err'));
        if (status === 'warn') return ui.c.amber(ui.glyph('warn'));
        return ui.c.muted(ui.glyph('bullet'));
      };
      const lines = [
        ui.section('Stack Doctor', result.ok ? ui.c.green('ready') : ui.c.amber('setup needed')),
        ...result.checks.map((c) => {
          const base = `  ${iconFor(c.status)} ${ui.c.bold(c.label.padEnd(18))} ${c.detail}`;
          return c.fix && c.status !== 'ok' && c.status !== 'info'
            ? `${base}\n    ${ui.c.muted(`${ui.glyph('arrow')} ${c.fix}`)}`
            : base;
        }),
      ];
      if (result.nextSteps?.length) {
        lines.push('', ui.hint(`Next: ${result.nextSteps[0]}`));
      }
      return lines.join('\n');
    }

    case 'setup': {
      const st = result.stack || {};
      const lines = [];
      if (st.action === 'init') {
        lines.push(`${ui.c.green(ui.glyph('ok'))} Created and connected local stack repository at ${ui.c.bold(st.path)}`);
      } else if (st.action === 'connect') {
        const verb = st.cloned ? 'Cloned and connected' : 'Connected';
        lines.push(`${ui.c.green(ui.glyph('ok'))} ${verb} stack repository at ${ui.c.bold(st.path)}`);
      } else if (st.path) {
        lines.push(`${ui.c.green(ui.glyph('ok'))} Using stack repository at ${ui.c.bold(st.path)}`);
      }
      if (result.marketplaces?.added?.length) {
        lines.push(`${ui.c.green(ui.glyph('ok'))} Added starter marketplaces: ${result.marketplaces.added.join(', ')}`);
      }
      if (result.skills?.installed?.length) {
        lines.push(`${ui.c.green(ui.glyph('ok'))} Installed Stack skill for: ${result.skills.installed.join(', ')}`);
      }
      if (result.nextSteps?.length) {
        lines.push(
          '',
          ui.section('Next Steps'),
          ui.table(
            result.nextSteps.map((s) =>
              typeof s === 'string'
                ? [s]
                : [ui.c.cyan(s.cmd), s.desc],
            ),
            null,
            { indent: '  ', gap: 3 },
          ),
        );
      }
      return lines.join('\n');
    }
  }

  // Fallback: render structured key-value lines (never raw JSON)
  const pairs = Object.entries(result)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => [k, typeof v === 'object' ? `${Array.isArray(v) ? `${v.length} item(s)` : Object.keys(v).join(', ')}` : String(v)]);
  return ui.kv(pairs) || `${ui.c.green(ui.glyph('ok'))} Done.`;
}

export async function main(argv, io = {}) {
  const stdin = io.stdin || process.stdin;
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  const cwd = io.cwd || process.cwd();

  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];
  const asJson = Boolean(flags.json);

  const colorMode = typeof flags.color === 'string' ? flags.color : 'auto';
  if (!VALID_COLOR_MODES.has(colorMode)) {
    const msg = `Invalid --color value "${colorMode}". Expected one of: auto, always, never.`;
    if (asJson) {
      stdout.write(JSON.stringify({ ok: false, error: msg, code: 2 }) + '\n');
    } else {
      stderr.write(`Error: ${msg}\n`);
    }
    return 2;
  }

  const ui = createUi({
    color: colorMode,
    isTTY: Boolean(stdout.isTTY),
    columns: stdout.columns,
    env,
    json: asJson,
  });

  if (flags.version && !cmd) {
    const version = getPackageVersion();
    if (asJson) stdout.write(JSON.stringify({ version }) + '\n');
    else stdout.write(`${version}\n`);
    return 0;
  }

  if (!cmd || (flags.help && !cmd)) {
    const configured = Boolean(resolveStackPath({ env }));
    const helpText = formatRootHelp(ui, { configured });
    if (asJson) {
      stdout.write(JSON.stringify({ version: getPackageVersion(), help: helpText }) + '\n');
    } else {
      stdout.write(helpText + '\n');
    }
    return 0;
  }

  if (flags.help && COMMAND_HELP[cmd]) {
    if (asJson) {
      stdout.write(JSON.stringify({ command: cmd, help: COMMAND_HELP[cmd] }) + '\n');
    } else {
      stdout.write(
        [
          ui.section(`stack ${cmd}`),
          `  ${COMMAND_HELP[cmd]}`,
        ].join('\n') + '\n',
      );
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
        const { tryDelegateToStackCli } = await import('./catalog.mjs');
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
      case 'setup':
      case 'onboard': {
        const { runSetup } = await import('./onboard.mjs');
        result = await runSetup({
          env,
          stdin,
          stdout,
          ui,
          json: asJson,
          stackPath: stackOpts.stackPath,
          init: flags.init,
          connect: flags.connect,
          dir: typeof flags.dir === 'string' ? flags.dir : undefined,
          defaults: Boolean(flags.defaults),
          skipMarketplaces: Boolean(flags['skip-marketplaces']),
          skipSkills: Boolean(flags['skip-skills']),
          ask: io.ask,
        });
        break;
      }
      case 'doctor': {
        const { runDoctor } = await import('./onboard.mjs');
        result = runDoctor({
          env,
          projectDir,
          stackPath: stackOpts.stackPath,
        });
        break;
      }
      case 'list': {
        const { listEntries } = await import('./catalog.mjs');
        const stackPath = requireStackPath(stackOpts);
        const kindArg = typeof flags.kind === 'string' ? flags.kind : (positionals[1] || null);
        result = listEntries(stackPath, { kind: kindArg });
        break;
      }
      case 'search': {
        const { searchEntries } = await import('./catalog.mjs');
        const stackPath = requireStackPath(stackOpts);
        result = searchEntries(stackPath, positionals.slice(1).join(' '), {
          kind: typeof flags.kind === 'string' ? flags.kind : null,
        });
        break;
      }
      case 'show': {
        const { showEntry, showEntryFile } = await import('./catalog.mjs');
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw usageError('Usage: stack show <id>');
        result =
          typeof flags.file === 'string'
            ? showEntryFile(stackPath, positionals[1], flags.file)
            : showEntry(stackPath, positionals[1]);
        break;
      }
      case 'path': {
        const { getEntryPath } = await import('./catalog.mjs');
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw usageError('Usage: stack path <id>');
        result = getEntryPath(stackPath, positionals[1]);
        break;
      }
      case 'preset': {
        const stackPath = requireStackPath(stackOpts);
        const sub = positionals[1] || 'list';
        if (sub === 'list') {
          const { listPresets } = await import('./catalog.mjs');
          result = listPresets(stackPath);
        } else if (sub === 'show') {
          if (!positionals[2]) throw usageError('Usage: stack preset show <name>');
          const { showPreset } = await import('./catalog.mjs');
          result = showPreset(stackPath, positionals[2]);
        } else if (sub === 'apply') {
          if (!positionals[2]) throw usageError('Usage: stack preset apply <name>');
          const { applyPreset } = await import('./project.mjs');
          result = applyPreset(stackPath, projectDir, positionals[2], {
            dryRun: Boolean(flags['dry-run']),
            force: Boolean(flags.force),
            ref: typeof flags.ref === 'string' ? flags.ref : undefined,
          });
        } else {
          throw usageError(`Unknown preset subcommand: ${sub}`);
        }
        break;
      }
      case 'init': {
        const { initProject } = await import('./project.mjs');
        result = initProject(projectDir);
        break;
      }
      case 'import': {
        const stackPath = requireStackPath(stackOpts);
        if (!positionals[1]) throw usageError('Usage: stack import <id> [--to <dir>] [--dry-run] [--ref <ref>]');
        const { importEntry } = await import('./project.mjs');
        let toOpt = typeof flags.to === 'string' ? flags.to : undefined;
        if (toOpt && path.isAbsolute(toOpt)) {
          const absProj = path.resolve(projectDir);
          const absTo = path.resolve(toOpt);
          const realProj = fs.existsSync(absProj) ? fs.realpathSync(absProj) : absProj;
          if (absTo === absProj || absTo === realProj) {
            throw new Error(
              `Unsafe path "${toOpt}": destination must be a subdirectory inside the project, not the project root`,
            );
          }
          const insideRel = (base) => {
            const rel = path.relative(base, absTo);
            if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
              return null;
            }
            return rel.split(path.sep).join('/');
          };
          const rel = insideRel(absProj) ?? insideRel(realProj);
          if (rel) {
            toOpt = rel;
          }
        }
        result = importEntry(stackPath, projectDir, positionals[1], {
          to: toOpt,
          dryRun: Boolean(flags['dry-run']),
          force: Boolean(flags.force),
          ref: typeof flags.ref === 'string' ? flags.ref : undefined,
        });
        break;
      }
      case 'status': {
        const { statusProject } = await import('./project.mjs');
        const resolved = resolveStackPath(stackOpts);
        result = statusProject(resolved ? resolved.path : null, projectDir);
        break;
      }
      case 'update': {
        const { updateProject } = await import('./project.mjs');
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
        if (!positionals[1]) throw usageError('Usage: stack remove <id> [--force]');
        const { removeEntry } = await import('./project.mjs');
        result = removeEntry(resolved ? resolved.path : null, projectDir, positionals[1], {
          force: Boolean(flags.force),
        });
        break;
      }
      case 'sync': {
        const { syncProject } = await import('./project.mjs');
        const stackPath = requireStackPath(stackOpts);
        result = syncProject(stackPath, projectDir, {
          dryRun: Boolean(flags['dry-run']),
          restore: Boolean(flags.restore),
          force: Boolean(flags.force),
        });
        break;
      }
      case 'restore': {
        const { restoreProject } = await import('./project.mjs');
        const stackPath = requireStackPath(stackOpts);
        result = restoreProject(stackPath, projectDir, positionals[1] || null, {
          dryRun: Boolean(flags['dry-run']),
          force: Boolean(flags.force),
        });
        break;
      }
      case 'gitignore': {
        const { refreshGitignore } = await import('./project.mjs');
        result = refreshGitignore(projectDir);
        break;
      }
      case 'auth': {
        const sub = positionals[1] || 'status';
        if (sub === 'status') {
          const { authStatus } = await import('./auth.mjs');
          result = authStatus(stackOpts);
        } else {
          throw usageError(COMMAND_HELP.auth);
        }
        break;
      }
      case 'repo': {
        const sub = positionals[1];
        const repo = await import('./repo.mjs');
        if (sub === 'init') {
          result = repo.repoInit(positionals[2], { env, connect: flags['no-connect'] ? false : undefined });
        } else if (sub === 'connect') {
          result = repo.repoConnect(positionals[2], {
            env,
            dir: typeof flags.dir === 'string' ? flags.dir : undefined,
          });
        } else if (sub === 'pull') {
          result = repo.repoPull(stackOpts);
        } else if (sub === 'info') {
          result = repo.repoInfo(stackOpts);
        } else if (sub === 'curate') {
          const stackPath = requireStackPath(stackOpts);
          result = await repo.repoCurate(stackPath, positionals[2], {
            env,
            kind: typeof flags.kind === 'string' ? flags.kind : undefined,
            name: typeof flags.name === 'string' ? flags.name : undefined,
            summary: typeof flags.summary === 'string' ? flags.summary : undefined,
            tags: typeof flags.tags === 'string' ? flags.tags : undefined,
            dryRun: Boolean(flags['dry-run']),
          });
        } else if (sub === 'update-entry') {
          const stackPath = requireStackPath(stackOpts);
          result = repo.repoUpdateEntry(stackPath, positionals[2], {
            env,
            summary: typeof flags.summary === 'string' ? flags.summary : undefined,
            tags: typeof flags.tags === 'string' ? flags.tags : undefined,
            status: typeof flags.status === 'string' ? flags.status : undefined,
          });
        } else if (sub === 'remove-entry') {
          const stackPath = requireStackPath(stackOpts);
          result = repo.repoRemoveEntry(stackPath, positionals[2], { env });
        } else if (sub === 'publish') {
          const stackPath = requireStackPath(stackOpts);
          result = repo.repoPublish(stackPath, {
            env,
            message: typeof flags.message === 'string' ? flags.message : undefined,
            body: typeof flags.body === 'string' ? flags.body : undefined,
            branch: typeof flags.branch === 'string' ? flags.branch : undefined,
            pr: Boolean(flags.pr),
            draft: Boolean(flags.draft),
            slug: typeof flags.slug === 'string' ? flags.slug : undefined,
          });
        } else {
          throw usageError(COMMAND_HELP.repo);
        }
        break;
      }
      case 'marketplace': {
        const sub = positionals[1];
        const mp = await import('./marketplace.mjs');
        if (sub === 'list') {
          result = mp.marketplaceList({ env });
        } else if (sub === 'add') {
          result = mp.marketplaceAdd(positionals[2], positionals[3], {
            env,
            type: typeof flags.type === 'string' ? flags.type : undefined,
          });
        } else if (sub === 'remove') {
          result = mp.marketplaceRemove(positionals[2], { env });
        } else if (sub === 'search') {
          result = await mp.marketplaceSearch(positionals.slice(2).join(' '), {
            env,
            marketplace: typeof flags.marketplace === 'string' ? flags.marketplace : undefined,
          });
        } else if (sub === 'install') {
          result = await mp.marketplaceInstall(positionals[2], {
            env,
            projectDir,
            to: typeof flags.to === 'string' ? flags.to : undefined,
            dryRun: Boolean(flags['dry-run']),
            force: Boolean(flags.force),
          });
        } else {
          throw usageError(COMMAND_HELP.marketplace);
        }
        break;
      }
      case 't3': {
        const sub = positionals[1];
        const t3 = await import('./t3.mjs');
        if (sub === 'status') {
          result = t3.t3Status({ projectDir });
        } else if (sub === 'register') {
          result = t3.t3Register({
            projectDir,
            title: typeof flags.title === 'string' ? flags.title : undefined,
          });
        } else if (sub === 'inject') {
          const stackPath = requireStackPath(stackOpts);
          result = t3.t3Inject(stackPath, positionals[2], {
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
          result = t3.t3SyncWorktrees(stackPath, {
            projectDir,
            dryRun: Boolean(flags['dry-run']),
            restore: Boolean(flags.restore),
          });
        } else {
          throw usageError(COMMAND_HELP.t3);
        }
        break;
      }
      case 'skill': {
        const sub = positionals[1] || 'status';
        const sk = await import('./skill.mjs');
        if (sub === 'install') {
          result = sk.installSkills({
            env,
            all: Boolean(flags.all),
            harness: typeof flags.harness === 'string' ? flags.harness : undefined,
            force: Boolean(flags.force),
          });
        } else if (sub === 'status') {
          result = sk.skillStatus({ env });
        } else if (sub === 'uninstall') {
          result = sk.uninstallSkills({
            env,
            harness: typeof flags.harness === 'string' ? flags.harness : undefined,
          });
        } else {
          throw usageError(COMMAND_HELP.skill);
        }
        break;
      }
      default:
        throw new Error(`Unknown command "${cmd}". Run \`stack --help\` for usage.`);
    }

    if (asJson) {
      stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else if (!(flags.quiet && cmd === 'skill' && !result.errors?.length)) {
      stdout.write(formatHuman(result, ui) + '\n');
    }
    if (!asJson && cmd !== 'skill' && cmd !== 'setup' && cmd !== 'doctor') {
      await maybeShowSkillHint({ env, stderr, ui });
    }
    if (cmd === 'doctor' && flags.strict && !result.ok) {
      return 1;
    }
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = classifyExitCode(err);
    if (asJson) {
      stdout.write(JSON.stringify({ ok: false, error: msg, code }) + '\n');
    } else {
      stderr.write(`${ui.c.red(ui.glyph('err'))} Error: ${sanitizeText(msg)}\n`);
    }
    return code;
  }
}

/**
 * One-time stderr hint for users whose package manager skipped `postinstall`
 * (pnpm, bun, `--ignore-scripts`): agent harnesses are present but no stack
 * SKILL.md is installed. Persisted as `skillHintShown: true` in config.json.
 */
export async function maybeShowSkillHint({ env = process.env, stderr = process.stderr, ui } = {}) {
  try {
    if (env.STACK_NO_AUTO_SKILL === '1' || env.CI === 'true' || env.CI === '1') return false;
    if (readConfig(env).skillHintShown === true) return false;
    const { skillStatus } = await import('./skill.mjs');
    const st = skillStatus({ env });
    if (!(st.detectedCount > 0 && st.installedCount === 0)) return false;
    updateConfig((c) => ({ ...c, skillHintShown: true }), env);
    const text = `Tip: ${st.detectedCount} agent harness(es) found without the stack skill. Run \`stack skill install\` to add it.`;
    stderr.write(`${ui ? ui.hint(text) : text}\n`);
    return true;
  } catch {
    return false;
  }
}
