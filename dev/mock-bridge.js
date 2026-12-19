// Dev-only mock of the Tauri bridge for app/. Loaded before the app bundle
// when verifying the UI in a plain browser (see ../README.md). Never imported
// by app code, never bundled. Invented fixture data only.
//
// Scenarios via location.hash: #empty, #populated (default), #no-node.
// (The richer app/dev/mock-app-bridge.js covers more scenarios and the full
// CLI surface; this one stays minimal but must match the same wire types.)
(() => {
  "use strict";
  const rawScenario = (location.hash || "#populated").slice(1).split(",")[0];
  const [scenario, ...flags] = rawScenario.split("+");
  const authState = flags.includes("offline")
    ? {
        signedIn: false,
        login: null,
        name: "Vikas",
        avatarUrl: null,
        role: "local-owner",
        publishMode: "push",
        source: "local-owner",
        repoSlug: null,
        defaultBranch: "main",
        defaultBranchProtected: false,
        requiresPullRequest: false,
        requiredApprovals: 0,
        enforceAdmins: false,
        allowForking: false,
        archived: false,
        canPushDirect: true,
        canOpenPr: false,
        canMerge: true,
        canManageSettings: true,
        recommendedWorkflow: "direct-push",
      }
    : flags.includes("readonly")
      ? {
          signedIn: true,
          login: "guest",
          name: "Guest",
          avatarUrl: "https://avatars.githubusercontent.com/u/3?v=4",
          role: "reader",
          publishMode: "pr",
          source: "github",
          repoSlug: "escacs/stack",
          defaultBranch: "main",
          defaultBranchProtected: true,
          requiresPullRequest: true,
          requiredApprovals: 1,
          enforceAdmins: false,
          allowForking: false,
          archived: false,
          canPushDirect: false,
          canOpenPr: false,
          canMerge: false,
          canManageSettings: false,
          recommendedWorkflow: "read-only",
        }
      : flags.includes("member")
        ? {
            signedIn: true,
            login: "alex",
            name: "Alex",
            avatarUrl: "https://avatars.githubusercontent.com/u/2?v=4",
            role: "contributor",
            publishMode: "pr",
            source: "github",
            repoSlug: "escacs/stack",
            defaultBranch: "main",
            defaultBranchProtected: true,
            requiresPullRequest: true,
            requiredApprovals: 1,
            enforceAdmins: false,
            allowForking: true,
            archived: false,
            canPushDirect: false,
            canOpenPr: true,
            canMerge: false,
            canManageSettings: false,
            recommendedWorkflow: "pull-request",
          }
        : {
            signedIn: true,
            login: "vikas",
            name: "Vikas",
            avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
            role: "admin",
            publishMode: "pr",
            source: "github",
            repoSlug: "escacs/stack",
            defaultBranch: "main",
            defaultBranchProtected: true,
            requiresPullRequest: true,
            requiredApprovals: 1,
            enforceAdmins: false,
            allowForking: true,
            archived: false,
            canPushDirect: true,
            canOpenPr: true,
            canMerge: true,
            canManageSettings: true,
            recommendedWorkflow: "pull-request",
          };

  const canContribute = () =>
    (authState.canPushDirect || authState.canOpenPr) && authState.recommendedWorkflow !== "read-only";

  const FULL = "b51359bfffffffffffffffffffffffffffffffff";

  const baseConfig = {
    recentProjects: [],
    stackPath: "/home/dev/escacs/stack",
    stackRepo: null,
    scanRoot: "/home/dev/projects",
    scanRoots: [],
    worker: "mel",
    project: null,
    notice: null,
  };

  const okStack = {
    path: "/home/dev/escacs/stack",
    valid: true,
    source: "settings",
    git: true,
    cli: true,
    node: { ok: true, version: "v22.14.0", major: 22, error: null },
    error: null,
  };

  const fixtures = {
    empty: {
      config: { ...baseConfig, scanRoot: null, worker: null },
      report: (path) => ({ path, valid: true, markers: [], errors: [] }),
      node: { ok: true, version: "v22.0.0", major: 22, error: null },
      stack: structuredClone(okStack),
      lock: [],
    },
    populated: {
      config: {
        ...baseConfig,
        recentProjects: ["/home/dev/projects/folio", "/home/dev/projects/auralis"],
        project: "/home/dev/projects/folio",
      },
      report: (path) => ({
        path,
        valid: true,
        markers: ["stack.toml", ".agents/skills", "package.json", ".git"],
        errors: [],
      }),
      node: { ok: true, version: "v22.14.0", major: 22, error: null },
      stack: structuredClone(okStack),
      lock: [
        { id: "skills/file-pr", commit: FULL, path: ".agents/skills/file-pr", local: [], upstream: [], gone: false },
      ],
    },
    noproject: {
      config: {
        ...baseConfig,
        recentProjects: ["/home/dev/projects/folio", "/home/dev/projects/sandbox"],
      },
      report: (path) => ({ path, valid: true, markers: [".git"], errors: [] }),
      node: { ok: true, version: "v22.14.0", major: 22, error: null },
      stack: structuredClone(okStack),
      lock: [],
    },
    "no-node": {
      config: { ...baseConfig },
      report: (path) => ({ path, valid: false, markers: [], errors: ["cannot resolve path"] }),
      node: {
        ok: false,
        version: null,
        major: null,
        error: "node was not found on PATH. Install Node.js 22 or newer, then relaunch the app.",
      },
      stack: {
        path: "/home/dev/escacs/stack", valid: false, source: "settings",
        git: true, cli: true,
        node: { ok: false, version: null, major: null, error: "node was not found on PATH." },
        error: "node was not found on PATH. Install Node.js 22 or newer, then relaunch the app.",
      },
      lock: [],
    },
  };

  const fx = fixtures[scenario] ?? fixtures.populated;
  const json = (v) => ({ stdout: JSON.stringify(v, null, 2), stderr: "", code: 0, truncated: false });
  const err = (stderr) => ({ stdout: "", stderr, code: 1, truncated: false });

  // The two workers, with their linked GitHub logins (stack.json "github").
  const WORKERS = [
    { name: "mel", summary: "How to work with Mel: semi-technical client who judges visible results.", tags: ["persona", "client"], github: ["9kdr"] },
    { name: "yuno", summary: "How to work with Yuno: technical owner who expects autonomous agent work.", tags: ["persona", "engineering"], github: ["skyyuno"] },
  ];
  const workerEntry = (w) => ({
    id: `workers/${w.name}`, kind: "worker", name: w.name, summary: w.summary, status: "experimental",
    origin: "custom", usage: "reference", doc: `workers/${w.name}/README.md`, tags: [...w.tags], targets: ["any"],
    github: [...w.github], committed: true, files: 2, bytes: 640, preview: null,
  });

  const stackRouter = ({ subcommand: sub, args = [] }) => {
    if (!fx.node.ok) return err("node 22+ is required (fixture: no-node scenario)");
    const positional = args.filter((a) => a !== "--json" && a !== "--");
    if (sub === "list" && positional[0] === "worker" && scenario !== "empty") {
      const entries = WORKERS.map(workerEntry);
      return json({ command: "list", kind: "worker", count: entries.length, entries, uncommitted: [] });
    }
    if (sub === "list" || sub === "search") {
      return json({ command: sub, kind: null, count: 0, entries: [], uncommitted: [] });
    }
    if (sub === "show") return err(`no entry "${positional[0]}"; search first, or list with \`stack list\``);
    if (sub === "preset") {
      const [action, name] = positional;
      if (action === "list") return json({ command: "preset", action: "list", count: 0, presets: [] });
      if (action === "show") return err(`no preset "${name}" (minimal fixture mock)`);
      if (action === "apply") return err(`cannot apply preset "${name}" (minimal fixture mock)`);
      return err(`unknown preset action "${action}" (minimal fixture mock)`);
    }
    if (sub === "status") return json({ command: "status", commit: FULL, rows: structuredClone(fx.lock) });
    if (sub === "init") {
      if (fx.lock.length) return err("stack.toml already tracks imports; nothing to do");
      return json({ command: "init", migrated: false, entries: 0, gitignore: "unchanged" });
    }
    if (sub === "sync") return json({ command: "sync", restored: [], kept: [], skipped: [] });
    if (sub === "gitignore") {
      return { stdout: "gitignore: managed block up to date (fixture)", stderr: "", code: 0, truncated: false };
    }
    return err(`unknown subcommand "${sub}" (minimal fixture mock)`);
  };

  const handlers = {
    pick_folder: async () => "/home/dev/projects/folio",
    // Adopt picker: the minimal mock has no catalog, so a pick would never
    // resolve; cancel quietly like a dismissed dialog.
    pick_adopt_folder: async () => null,
    get_config: async () => structuredClone(fx.config),
    save_config: async ({ config }) => {
      fx.config = structuredClone(config);
      return null;
    },
    add_recent_project: async ({ path }) => {
      fx.config.recentProjects = [path, ...fx.config.recentProjects.filter((p) => p !== path)].slice(0, 10);
      return structuredClone(fx.config);
    },
    remove_recent_project: async ({ path }) => {
      fx.config.recentProjects = fx.config.recentProjects.filter((p) => p !== path);
      if (fx.config.project === path) fx.config.project = null;
      return structuredClone(fx.config);
    },
    validate_project: async ({ path }) => fx.report(path),
    project_folders: async () => ({ folders: [] }),
    node_status: async () => ({ ...fx.node }),
    // Release version the footer shows (mirrors tauri.conf in the real app).
    "plugin:app|version": async () => "0.1.0",
    stack_run: async (a) => stackRouter(a),
    scan_projects: async ({ root, roots } = {}) => {
      const picked = roots?.length ? roots : root ? [root] : ["/home/dev/projects"];
      return { root: picked[0], roots: picked, repos: [], capped: false };
    },
    default_scan_roots: async () => ({ roots: ["/home/dev/projects"], stackPath: "/home/dev/escacs/stack" }),
    stack_location: async () => fx.stack.valid
      ? { path: fx.stack.path, source: fx.stack.source }
      : { path: null, source: "missing" },
    validate_stack: async () => structuredClone(fx.stack),
    // Provisioning fixtures stay settled: the old mock has no setup screen.
    provision_stack: async ({ repo, dest } = {}) => ({
      status: "kept",
      path: dest || "/home/dev/escacs/stack",
      message: repo ? `cloned ${repo} to ${dest || "~/stack"}` : "already at ~/escacs/stack",
    }),
    init_stack_repo: async ({ destDir } = {}) => {
      const target = destDir || "/home/dev/stack";
      fx.config.stackPath = target;
      return { status: "initialized", path: target, message: `initialized stack repository at ${target}` };
    },
    pull_stack: async () => "Already up to date.",
    stack_cli_status: async () => ({ status: "linked-ok", link: "~/.local/bin/stack", expected: "~/escacs/stack/bin/stack", actual: "~/escacs/stack/bin/stack", onPath: true, message: "the stack command is linked." }),
    link_stack_cli: async () => ({ status: "linked-ok", link: "~/.local/bin/stack", expected: "~/escacs/stack/bin/stack", actual: "~/escacs/stack/bin/stack", onPath: true, message: "the stack command is linked." }),
    t3_status: async () => ({ available: false, version: null, error: null }),
    t3_workspace: async ({ projectDir }) => ({
      t3Available: false,
      t3Version: null,
      t3Error: null,
      registered: false,
      mainRoot: projectDir || "/home/dev/projects/folio",
      worktrees: projectDir
        ? [{ path: projectDir, branch: "main", detached: false, isMain: true, isT3: false, hasLock: !!fx.lock.length, isCurrent: true }]
        : [],
      threads: [],
    }),
    t3_send_thread: async ({ threadId }) => ({ threadId, title: "Fixture thread", link: `t3://thread/${threadId}`, status: "running" }),
    t3_start_thread: async ({ title }) => ({ threadId: "t3-mock-new", title: title ?? "Fixture thread", link: "t3://thread/t3-mock-new", status: "running" }),
    t3_register_project: async ({ projectDir } = {}) => projectDir || "/home/dev/projects/folio",
    t3_open_app: async () => null,
    remote_list_t3_environments: async () => ({
      t3Available: true,
      environments: [
        { environmentId: "env-mac-studio", name: "Mac Studio (office)", url: "https://mac-studio.tail0.ts.net:3773", reachable: true, access: "full" },
        { environmentId: "env-prod-vps", name: "prod-vps", url: "https://prod-vps.example.net:3773", reachable: true, access: "full" },
      ],
      error: null,
      discoveredHosts: [
        { name: "devbox", host: "devbox", source: "ssh-config", hostName: "10.0.0.5", user: "dev", port: 2222 },
        { name: "prod-vps", host: "prod-vps", source: "ssh-config", hostName: "prod-vps.example.net" },
        { name: "gpu-box", host: "gpu-box.tail0.ts.net", source: "tailscale", os: "linux", online: true },
      ],
      desktopCatalogDetected: false,
      connect: { authenticated: true, linked: true, revoked: false, reachability: "reachable" },
    }),
    remote_link_t3_environment: async ({ url }) => {
      if (!/^https?:\/\/[^\s/?#@]+/i.test(String(url || ""))) throw "The address must start with https://";
      return {
        t3Available: true,
        environments: [{ environmentId: "env-linked", name: "Linked machine", url, reachable: true, access: "approval-required" }],
        error: null,
        discoveredHosts: [],
        desktopCatalogDetected: false,
        connect: { authenticated: true, linked: true, revoked: false, reachability: "reachable" },
      };
    },
    remote_list_ssh_hosts: async () => ["devbox", "prod-vps"],
    remote_test: async ({ target }) => {
      if (!target?.host) {
        return { reachable: false, pathExists: false, hasStackToml: false, cliAvailable: false, nodeAvailable: false, nodeVersion: null, remoteOs: null, latencyMs: 0, error: "This T3 Connect environment has no SSH host yet." };
      }
      return { reachable: true, pathExists: true, hasStackToml: true, cliAvailable: false, nodeAvailable: true, nodeVersion: "v22.11.0", remoteOs: "Linux x86_64", latencyMs: 31, error: null };
    },
    remote_project_status: async ({ target }) => ({
      reachable: Boolean(target?.host), pathExists: Boolean(target?.host), hasStackToml: Boolean(target?.host),
      imported: target?.host ? ["skill/starter"] : [], cliAvailable: false,
      source: target?.host ? "stack.toml" : "none", error: target?.host ? null : "This T3 Connect environment has no SSH host yet.",
    }),
    remote_push_entry: async ({ target, entryId }) => {
      const [kind, ...rest] = String(entryId || "").split("/");
      const name = rest.join("/");
      if (!target?.host) {
        return { ok: false, entryId, remotePath: "", filesTransferred: 0, message: "This T3 Connect environment has no SSH host yet." };
      }
      const dest = kind.startsWith("skill") ? `.agents/skills/${name}` : `${kind.replace(/s$/, "")}s/${name}`;
      const remotePath = `${String(target.projectPath).replace(/\/+$/, "")}/${dest}`;
      return { ok: true, entryId, remotePath, filesTransferred: 1, message: `Pushed 1 file to ${target.label || target.host}:${remotePath}` };
    },
    remote_scan_projects: async () => [
      { path: "~/code/folio", name: "folio", hasLock: true, markers: [".git", "stack.toml"] },
      { path: "~/code/api", name: "api", hasLock: false, markers: [".git"] },
    ],
    remote_project_branches: async ({ target } = {}) => ({
      isGit: true,
      mainRoot: target?.projectPath || "~/code/folio",
      current: "main",
      branches: [{ name: "main", isCurrent: true, isRemote: false, upstream: "origin/main" }],
      worktrees: [{ path: target?.projectPath || "~/code/folio", branch: "main", detached: false, isMain: true, isT3: false, hasLock: true, isCurrent: true }],
      dirty: false,
    }),
    remote_read_project_file: async () => ({ exists: true, size: 32, binary: false, truncated: false, text: "# Remote file\n" }),
    remote_stack_run: async ({ subcommand, args = [], stackDir } = {}) =>
      handlers.stack_run({ subcommand, args, projectDir: "/home/dev/projects/folio", stackDir }),
    remote_marketplace_install: async ({ source, to, dryRun } = {}) =>
      handlers.marketplace_install({ source, projectDir: "/home/dev/projects/folio", to, dryRun }),
    remote_probe_host: async () => ({
      reachable: true,
      latencyMs: 18,
      remoteOs: "Linux x86_64",
      gitAvailable: true,
      tarAvailable: true,
      nodeAvailable: true,
      nodeVersion: "v22.14.0",
      npmAvailable: true,
      cliAvailable: true,
      cliVersion: "0.4.3",
      errorKind: null,
      error: null,
    }),
    remote_setup_cli: async ({ host } = {}) => ({
      ok: true,
      cliAvailable: true,
      cliVersion: "0.4.3",
      message: `Installed stack-cli (0.4.3) on ${host || "remote"}.`,
    }),
    marketplace_fetch: async ({ url } = {}) => {
      if (String(url || "").includes("skills.sh/api/")) {
        return JSON.stringify({ skills: [] });
      }
      return JSON.stringify({ items: [] });
    },
    marketplace_install: async ({ source, to, dryRun } = {}) => {
      const clean = String(source || "item").replace(/\/SKILL\.md$/i, "");
      const itemName = clean.split("/").pop() || "item";
      return json({
        command: "marketplace",
        action: "install",
        dryRun: Boolean(dryRun),
        id: `skill/${itemName}`,
        kind: "skill",
        name: itemName,
        path: to || `.agents/skills/${itemName}`,
        source: String(source || ""),
        files: ["SKILL.md"],
        gitignore: "unchanged",
      });
    },
    auth_status: async () => structuredClone(authState),
    repo_manage_admins: async () => {
      if (!authState.canManageSettings) throw "Forbidden: admin or maintainer role required";
      throw "Permissions are managed by GitHub repository settings and branch protection rules.";
    },
    repo_curate_entry: async ({ source, kind, name, summary, tags } = {}) => {
      if (!canContribute()) throw "Forbidden: read-only access — request write access or enable forking in GitHub repository settings";
      const resolvedKind = kind || "skill";
      const resolvedName = name || String(source || "entry").split("/").pop();
      return json({
        command: "repo",
        action: "curate",
        id: `${resolvedKind}s/${resolvedName}`,
        kind: resolvedKind,
        name: resolvedName,
        source: String(source || ""),
        summary: summary || "",
        tags: Array.isArray(tags) ? tags : [],
      });
    },
    repo_update_entry: async ({ id, summary, tags, status } = {}) => {
      if (!canContribute()) throw "Forbidden: read-only access — request write access or enable forking in GitHub repository settings";
      return json({
        command: "repo",
        action: "update-entry",
        id: String(id || ""),
        summary: summary ?? null,
        tags: Array.isArray(tags) ? tags : [],
        status: status ?? "stable",
      });
    },
    repo_remove_entry: async ({ id } = {}) => {
      if (!canContribute()) throw "Forbidden: read-only access — request write access or enable forking in GitHub repository settings";
      return json({
        command: "repo",
        action: "remove-entry",
        id: String(id || ""),
        removed: true,
      });
    },
    repo_sync_status: async () => ({
      branch: "main",
      defaultBranch: "main",
      dirtyCount: 0,
      changedFiles: [],
      ahead: 0,
      behind: 0,
      currentPr: null,
      openPrs: [],
    }),
    repo_diff: async () => "",
    repo_branches: async () => ({
      current: "main",
      branches: [
        { name: "main", isCurrent: true, isRemote: false, upstream: "origin/main" },
        { name: "stack/yuno/agent-chain-v2", isCurrent: false, isRemote: true, upstream: "origin/stack/yuno/agent-chain-v2" },
      ],
      dirty: false,
    }),
    repo_switch_branch: async ({ branch, create } = {}) => {
      const name = String(branch ?? "").trim();
      if (!name || name.startsWith("-")) throw "Branch name cannot start with '-'.";
      return { branch: name, previous: "main", created: !!create, tracking: null, message: create ? `Created and switched to '${name}'.` : `Switched to '${name}'.` };
    },
    project_branches: async ({ projectDir } = {}) => {
      const root = projectDir || "/home/dev/projects/folio";
      return {
        isGit: true,
        mainRoot: root,
        current: "main",
        branches: [{ name: "main", isCurrent: true, isRemote: false, upstream: "origin/main", worktreePath: root }],
        worktrees: [{ path: root, branch: "main", detached: false, isMain: true, isT3: false, hasLock: !!fx.lock.length, isCurrent: true }],
        dirty: false,
      };
    },
    relaunch_app: async () => null,
    repo_publish: async ({ message, branch } = {}) => {
      if (!canContribute()) throw "Forbidden: read-only access — request write access or enable forking in GitHub repository settings";
      return json({
        command: "repo",
        action: "publish",
        nothingToPublish: false,
        mode: "pr",
        workflow: "pull-request",
        path: "/home/dev/escacs/stack",
        branch: branch || "stack/vikas/curated-update",
        commit: "b2c3d4e",
        message: message || "chore(stack): publish curated updates",
        filesChanged: 2,
        pushed: true,
        updatedExistingPr: false,
        prUrl: "https://github.com/escacs/stack/pull/42",
        prNumber: 42,
      });
    },
  };

  // Deterministic reloads per scenario.
  try {
    localStorage.setItem("stack:mock-scenario", scenario);
  } catch {
    /* private mode: ignore */
  }

  window.__TAURI_INTERNALS__ = {
    invoke: async (cmd, args = {}) => {
      const fn = handlers[cmd];
      if (!fn) {
        console.warn(`[mock-bridge] unknown command: ${cmd}`);
        return null;
      }
      return fn(args);
    },
    // No-op event surface; the shell currently emits no events.
    listen: async () => () => {},
    emit: async () => {},
  };
})();
