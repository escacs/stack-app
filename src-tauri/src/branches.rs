//! Git branch navigation for the stack checkout (`repo_branches`,
//! `repo_switch_branch`) and a read-only branch + worktree view of a project
//! (`project_branches`) that works without T3 Code.
//!
//! Security contract:
//! - `git` is resolved from absolute `PATH` entries (plus the standard bin
//!   fallbacks, see `remote::resolve_bin`) and always runs with an explicit
//!   argv; no shell is involved.
//! - Every git run passes `-c core.fsmonitor=false` and `-c core.hooksPath=`
//!   pointing at a path that cannot hold hooks, so a repository's config can
//!   never make the app run its code (a status read or a switch would
//!   otherwise run an fsmonitor command or a post-checkout hook).
//! - Branch names are checked here (no leading `-`, no control characters,
//!   no `@{` reflog syntax) and then by `git check-ref-format --branch`
//!   before any switch.
//! - `repo_switch_branch` never forces: no `--force`, `--discard-changes` or
//!   `--merge`. Git's own refusal to overwrite local changes becomes one
//!   readable sentence. Project paths are only ever read.

use serde::Serialize;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

use crate::paths::canonical_dir;
use crate::stack::{resolve_stack_dir, run_with_timeout_hint, unpoison_env};
use crate::t3::WorktreeInfo;

const READ_TIMEOUT: Duration = Duration::from_secs(10);
const SWITCH_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_BRANCH_LEN: usize = 200;

/// A path no hook can live in: git looks for `<hooksPath>/<hook>`, and this
/// file (never a directory) cannot contain one.
#[cfg(unix)]
const NO_HOOKS: &str = "core.hooksPath=/dev/null";
#[cfg(not(unix))]
const NO_HOOKS: &str = "core.hooksPath=NUL";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoBranch {
    /// Local branch name. A remote-only branch uses its name without the
    /// remote (`feature/x` for `origin/feature/x`); switching to it creates
    /// the tracking branch.
    pub name: String,
    pub is_current: bool,
    /// True for a branch that exists only on a remote.
    pub is_remote: bool,
    /// `origin/main` style upstream (the remote ref itself for a remote-only
    /// branch).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upstream: Option<String>,
    /// Worktree that has this branch checked out, when one does.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoBranchesReport {
    /// Checked-out branch, `None` on a detached HEAD.
    pub current: Option<String>,
    /// Local branches (sorted by name), then remote-only branches.
    pub branches: Vec<RepoBranch>,
    /// Uncommitted changes in the working tree (untracked files count).
    pub dirty: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSwitchReport {
    /// Branch checked out now.
    pub branch: String,
    /// Branch checked out before, `None` from a detached HEAD.
    pub previous: Option<String>,
    /// A new local branch was made (`create`, or tracking a remote branch).
    pub created: bool,
    /// Upstream of the new branch when it tracks a remote one.
    pub tracking: Option<String>,
    /// One line for a toast.
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBranchesReport {
    /// False when the folder is not inside a git repository (every other
    /// field is then empty).
    pub is_git: bool,
    /// Main worktree root (the project folder itself when not in git).
    pub main_root: String,
    pub current: Option<String>,
    pub branches: Vec<RepoBranch>,
    /// Same shape as `T3WorkspaceReport.worktrees`.
    pub worktrees: Vec<WorktreeInfo>,
    pub dirty: bool,
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

/// Format for `git for-each-ref`: tab-separated fields. Ref names cannot
/// hold control characters, so a tab never appears inside a field.
pub const REF_FORMAT: &str = "%(refname)%09%(upstream:short)%09%(HEAD)%09%(worktreepath)";

/// Branches from `git for-each-ref --format=REF_FORMAT refs/heads refs/remotes`.
/// Remote branches that a local branch already tracks (or shares a name
/// with) are dropped, as are `<remote>/HEAD` pointers.
pub fn parse_branch_refs(raw: &str) -> (Option<String>, Vec<RepoBranch>) {
    let mut local: Vec<RepoBranch> = Vec::new();
    let mut remote: Vec<(String, String)> = Vec::new();
    let mut current = None;
    for line in raw.lines() {
        let line = line.trim_end_matches('\r');
        let mut f = line.split('\t');
        let refname = f.next().unwrap_or("").trim();
        let upstream = f.next().unwrap_or("").trim();
        let head = f.next().unwrap_or("").trim() == "*";
        let wt = f.next().unwrap_or("").trim();
        if let Some(name) = refname.strip_prefix("refs/heads/") {
            if name.is_empty() {
                continue;
            }
            if head {
                current = Some(name.to_string());
            }
            local.push(RepoBranch {
                name: name.to_string(),
                is_current: head,
                is_remote: false,
                upstream: (!upstream.is_empty()).then(|| upstream.to_string()),
                worktree_path: (!wt.is_empty()).then(|| wt.to_string()),
            });
        } else if let Some(full) = refname.strip_prefix("refs/remotes/") {
            let Some((_, name)) = full.split_once('/') else {
                continue;
            };
            if name.is_empty() || name == "HEAD" {
                continue;
            }
            remote.push((name.to_string(), full.to_string()));
        }
    }
    local.sort_by(|a, b| a.name.cmp(&b.name));
    let mut remote_only: Vec<RepoBranch> = Vec::new();
    // `origin` first, so a branch on several remotes tracks origin.
    remote.sort_by_key(|(_, full)| (!full.starts_with("origin/"), full.clone()));
    for (name, full) in remote {
        let covered = local
            .iter()
            .any(|b| b.name == name || b.upstream.as_deref() == Some(full.as_str()))
            || remote_only.iter().any(|b| b.name == name);
        if !covered {
            remote_only.push(RepoBranch {
                name,
                is_current: false,
                is_remote: true,
                upstream: Some(full),
                worktree_path: None,
            });
        }
    }
    remote_only.sort_by(|a, b| a.name.cmp(&b.name));
    local.extend(remote_only);
    (current, local)
}

/// Cheap checks before `git check-ref-format --branch` sees the name.
pub fn precheck_branch_name(value: &str) -> Result<String, String> {
    let b = value.trim();
    if b.is_empty() {
        return Err("Branch name cannot be empty.".to_string());
    }
    if b.len() > MAX_BRANCH_LEN {
        return Err("Branch name is too long.".to_string());
    }
    if b.starts_with('-') {
        return Err("Branch name cannot start with '-'.".to_string());
    }
    if b.chars().any(|c| c.is_control()) {
        return Err("Branch name cannot contain control characters.".to_string());
    }
    if b.contains("@{") || b == "@" || b == "HEAD" {
        return Err(format!("'{b}' is not a branch name."));
    }
    Ok(b.to_string())
}

/// True when `git status --porcelain` lists an unmerged path (a merge,
/// rebase or cherry-pick stopped on conflicts).
pub fn has_unmerged(porcelain: &str) -> bool {
    porcelain.lines().any(|l| {
        matches!(
            l.get(..2),
            Some("DD" | "AU" | "UD" | "UA" | "DU" | "AA" | "UU")
        )
    })
}

/// One sentence for a failed `git switch`, naming the files git would have
/// overwritten when that was the reason.
pub fn switch_error(stderr: &str, branch: &str) -> String {
    let lines: Vec<&str> = stderr.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    if stderr.contains("would be overwritten by checkout")
        || stderr.contains("would be overwritten by switch")
        || stderr.contains("would be removed by checkout")
    {
        let files: Vec<&str> = lines
            .iter()
            .copied()
            .filter(|l| {
                !l.starts_with("error:")
                    && !l.starts_with("Please ")
                    && !l.starts_with("Aborting")
                    && !l.starts_with("hint:")
            })
            .take(5)
            .collect();
        let list = if files.is_empty() {
            String::new()
        } else {
            format!(" ({})", files.join(", "))
        };
        return format!(
            "Your uncommitted changes{list} would be overwritten by '{branch}'. Publish or discard them first, then switch again."
        );
    }
    let first = lines
        .iter()
        .find(|l| l.starts_with("fatal:") || l.starts_with("error:"))
        .or_else(|| lines.first())
        .map(|l| {
            l.trim_start_matches("fatal:")
                .trim_start_matches("error:")
                .trim()
                .to_string()
        })
        .unwrap_or_else(|| "git switch failed".to_string());
    format!("Could not switch to '{branch}': {first}")
}

// ---------------------------------------------------------------------------
// git runner
// ---------------------------------------------------------------------------

struct GitOut {
    code: i32,
    stdout: String,
    stderr: String,
}

fn git(dir: &Path, args: &[&str], timeout: Duration, what: &str) -> Result<GitOut, String> {
    let bin = crate::remote::resolve_bin("git")
        .ok_or_else(|| "git was not found on PATH. Install git to manage branches.".to_string())?;
    let mut cmd = Command::new(bin);
    unpoison_env(&mut cmd);
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .arg("-C")
        .arg(dir)
        .args(["-c", "core.fsmonitor=false", "-c", NO_HOOKS, "-c", "core.quotepath=false"])
        .args(args);
    let (code, out, err) = run_with_timeout_hint(&mut cmd, timeout, what, "Retry in a moment.")?;
    Ok(GitOut {
        code,
        stdout: String::from_utf8_lossy(&out.bytes).into_owned(),
        stderr: String::from_utf8_lossy(&err.bytes).into_owned(),
    })
}

fn read_branches(dir: &Path) -> Result<(Option<String>, Vec<RepoBranch>), String> {
    let fmt = format!("--format={REF_FORMAT}");
    let out = git(
        dir,
        &["for-each-ref", &fmt, "refs/heads", "refs/remotes"],
        READ_TIMEOUT,
        "git for-each-ref",
    )?;
    if out.code != 0 {
        return Err(format!("Could not list branches: {}", out.stderr.trim()));
    }
    Ok(parse_branch_refs(&out.stdout))
}

fn read_status(dir: &Path) -> Result<String, String> {
    let out = git(
        dir,
        &["status", "--porcelain", "--untracked-files=normal"],
        READ_TIMEOUT,
        "git status",
    )?;
    if out.code != 0 {
        return Err(format!("Could not read git status: {}", out.stderr.trim()));
    }
    Ok(out.stdout)
}

fn is_work_tree(dir: &Path) -> bool {
    git(dir, &["rev-parse", "--is-inside-work-tree"], READ_TIMEOUT, "git rev-parse")
        .is_ok_and(|o| o.code == 0 && o.stdout.trim() == "true")
}

fn ref_exists(dir: &Path, full_ref: &str) -> bool {
    git(
        dir,
        &["show-ref", "--verify", "--quiet", full_ref],
        READ_TIMEOUT,
        "git show-ref",
    )
    .is_ok_and(|o| o.code == 0)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Branches of the stack checkout.
pub fn repo_branches(stack_dir: Option<String>) -> Result<RepoBranchesReport, String> {
    let (canon, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let (current, branches) = read_branches(&canon)?;
    let dirty = !read_status(&canon)?.trim().is_empty();
    Ok(RepoBranchesReport {
        current,
        branches,
        dirty,
    })
}

/// Switch the stack checkout to `branch`: an existing local branch, a
/// remote-only branch (tracked as a new local branch), or a new branch from
/// HEAD when `create` is set. Never discards or merges local changes.
pub fn repo_switch_branch(
    stack_dir: Option<String>,
    branch: String,
    create: bool,
) -> Result<RepoSwitchReport, String> {
    let (canon, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let name = precheck_branch_name(&branch)?;
    let check = git(
        &canon,
        &["check-ref-format", "--branch", &name],
        READ_TIMEOUT,
        "git check-ref-format",
    )?;
    if check.code != 0 {
        return Err(format!("'{name}' is not a valid branch name."));
    }
    let status = read_status(&canon)?;
    if has_unmerged(&status) {
        return Err("The stack checkout has unresolved merge conflicts. Resolve or abort them before switching branches.".to_string());
    }
    let (previous, branches) = read_branches(&canon)?;
    if previous.as_deref() == Some(name.as_str()) && !create {
        return Ok(RepoSwitchReport {
            message: format!("Already on '{name}'."),
            branch: name,
            previous,
            created: false,
            tracking: None,
        });
    }
    let local_exists = ref_exists(&canon, &format!("refs/heads/{name}"));
    let remote = branches
        .iter()
        .find(|b| b.is_remote && b.name == name)
        .and_then(|b| b.upstream.clone());
    let (args, created, tracking): (Vec<String>, bool, Option<String>) = if create {
        if local_exists {
            return Err(format!("A branch named '{name}' already exists. Switch to it instead."));
        }
        (vec!["switch".into(), "-c".into(), name.clone()], true, None)
    } else if local_exists {
        (vec!["switch".into(), "--no-guess".into(), name.clone()], false, None)
    } else if let Some(up) = remote {
        (vec!["switch".into(), "--track".into(), up.clone()], true, Some(up))
    } else {
        return Err(format!("There is no branch named '{name}'. Create it instead."));
    };
    let argv: Vec<&str> = args.iter().map(String::as_str).collect();
    let out = git(&canon, &argv, SWITCH_TIMEOUT, "git switch")?;
    if out.code != 0 {
        return Err(switch_error(&out.stderr, &name));
    }
    let message = match (&tracking, created) {
        (Some(up), _) => format!("Switched to '{name}', tracking {up}."),
        (None, true) => format!("Created and switched to '{name}'."),
        (None, false) => format!("Switched to '{name}'."),
    };
    Ok(RepoSwitchReport {
        branch: name,
        previous,
        created,
        tracking,
        message,
    })
}

/// Read-only branches and worktrees of a project. Works without T3 Code; a
/// folder outside git answers `isGit: false` instead of failing.
pub fn project_branches(project_dir: String) -> Result<ProjectBranchesReport, String> {
    let canon = canonical_dir(Path::new(&project_dir), "resolve project dir")?;
    if !is_work_tree(&canon) {
        return Ok(ProjectBranchesReport {
            is_git: false,
            main_root: canon.display().to_string(),
            current: None,
            branches: Vec::new(),
            worktrees: Vec::new(),
            dirty: false,
        });
    }
    let (main_root, worktrees) = crate::t3::discover_worktrees(&canon);
    let (current, branches) = read_branches(&canon)?;
    let dirty = !read_status(&canon)?.trim().is_empty();
    Ok(ProjectBranchesReport {
        is_git: true,
        main_root,
        current,
        branches,
        worktrees,
        dirty,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_refs_merge_local_and_remote_only() {
        let raw = [
            "refs/heads/main\torigin/main\t*\t/home/u/stack",
            "refs/heads/stack/mel/fix\t\t \t",
            "refs/heads/wt\t\t \t/home/u/stack-wt",
            "refs/remotes/origin/HEAD\t\t \t",
            "refs/remotes/origin/main\t\t \t",
            "refs/remotes/origin/feature/x\t\t \t",
            "refs/remotes/upstream/feature/x\t\t \t",
            "refs/remotes/upstream/only-up\t\t \t",
            "refs/remotes/origin/stack/mel/fix\t\t \t",
        ]
        .join("\n");
        let (current, b) = parse_branch_refs(&raw);
        assert_eq!(current.as_deref(), Some("main"));
        let names: Vec<(&str, bool)> = b.iter().map(|x| (x.name.as_str(), x.is_remote)).collect();
        assert_eq!(
            names,
            vec![
                ("main", false),
                ("stack/mel/fix", false),
                ("wt", false),
                ("feature/x", true),
                ("only-up", true),
            ]
        );
        assert!(b[0].is_current);
        assert_eq!(b[0].upstream.as_deref(), Some("origin/main"));
        assert_eq!(b[0].worktree_path.as_deref(), Some("/home/u/stack"));
        assert_eq!(b[1].upstream, None);
        assert_eq!(b[2].worktree_path.as_deref(), Some("/home/u/stack-wt"));
        // A branch on several remotes tracks origin.
        assert_eq!(b[3].upstream.as_deref(), Some("origin/feature/x"));
        assert_eq!(b[4].upstream.as_deref(), Some("upstream/only-up"));

        let (detached, _) = parse_branch_refs("refs/heads/main\t\t \t\n");
        assert_eq!(detached, None);
    }

    #[test]
    fn branch_names_are_prechecked() {
        assert_eq!(precheck_branch_name(" stack/mel/x ").unwrap(), "stack/mel/x");
        for bad in ["", "-f", "--orphan", "a\0b", "a\nb", "@{-1}", "x@{u}", "HEAD", "@"] {
            assert!(precheck_branch_name(bad).is_err(), "{bad:?} should be rejected");
        }
        assert!(precheck_branch_name(&"a".repeat(201)).is_err());
    }

    #[test]
    fn unmerged_paths_block_a_switch() {
        assert!(has_unmerged("UU workers/mel/stack.json\n"));
        assert!(has_unmerged(" M a\nAA b\n"));
        assert!(!has_unmerged(" M a\n?? b\nA  c\n"));
    }

    #[test]
    fn switch_errors_read_as_one_sentence() {
        let stderr = "error: Your local changes to the following files would be overwritten by checkout:\n\tworkers/mel/stack.json\nPlease commit your changes or stash them before you switch branches.\nAborting\n";
        let msg = switch_error(stderr, "feature");
        assert!(msg.contains("workers/mel/stack.json"), "{msg}");
        assert!(msg.contains("'feature'"), "{msg}");
        assert!(msg.starts_with("Your uncommitted changes"), "{msg}");
        let other = switch_error("fatal: invalid reference: nope\n", "nope");
        assert_eq!(other, "Could not switch to 'nope': invalid reference: nope");
    }

    fn git_ok(dir: &Path, args: &[&str]) {
        let out = git(dir, args, READ_TIMEOUT, "test git").unwrap();
        assert_eq!(out.code, 0, "git {args:?}: {}", out.stderr);
    }

    fn temp_repo(name: &str) -> Option<std::path::PathBuf> {
        crate::remote::resolve_bin("git")?;
        let mut p = std::env::temp_dir();
        p.push(format!("stack-app-branches-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        let p = p.canonicalize().unwrap();
        git_ok(&p, &["init", "-q", "-b", "main"]);
        git_ok(&p, &["config", "user.email", "t@example.invalid"]);
        git_ok(&p, &["config", "user.name", "t"]);
        git_ok(&p, &["config", "commit.gpgsign", "false"]);
        std::fs::write(p.join("a.txt"), "one\n").unwrap();
        git_ok(&p, &["add", "a.txt"]);
        git_ok(&p, &["commit", "-q", "-m", "init"]);
        Some(p)
    }

    #[test]
    fn switch_creates_switches_and_refuses_to_overwrite() {
        let Some(repo) = temp_repo("switch") else {
            return;
        };
        let dir = Some(repo.display().to_string());
        let r = repo_branches(dir.clone()).unwrap();
        assert_eq!(r.current.as_deref(), Some("main"));
        assert!(!r.dirty);

        let made = repo_switch_branch(dir.clone(), "feature/x".into(), true).unwrap();
        assert!(made.created);
        assert_eq!(made.previous.as_deref(), Some("main"));
        std::fs::write(repo.join("a.txt"), "two\n").unwrap();
        git_ok(&repo, &["commit", "-q", "-am", "two"]);

        // A local edit that the target branch would overwrite is refused.
        std::fs::write(repo.join("a.txt"), "local\n").unwrap();
        let err = repo_switch_branch(dir.clone(), "main".into(), false).unwrap_err();
        assert!(err.contains("would be overwritten"), "{err}");
        assert_eq!(std::fs::read_to_string(repo.join("a.txt")).unwrap(), "local\n");
        assert!(repo_branches(dir.clone()).unwrap().dirty);
        git_ok(&repo, &["checkout", "--", "a.txt"]);

        let back = repo_switch_branch(dir.clone(), "main".into(), false).unwrap();
        assert!(!back.created);
        assert_eq!(back.branch, "main");
        assert!(repo_switch_branch(dir.clone(), "feature/x".into(), true)
            .unwrap_err()
            .contains("already exists"));
        assert!(repo_switch_branch(dir.clone(), "nope".into(), false)
            .unwrap_err()
            .contains("no branch named"));
        assert!(repo_switch_branch(dir.clone(), "bad..name".into(), true)
            .unwrap_err()
            .contains("not a valid branch name"));
        assert!(repo_switch_branch(dir.clone(), "-b".into(), true).is_err());

        let p = project_branches(repo.display().to_string()).unwrap();
        assert!(p.is_git);
        assert_eq!(p.current.as_deref(), Some("main"));
        assert_eq!(p.branches.len(), 2);
        assert_eq!(p.worktrees.len(), 1);
        let _ = std::fs::remove_dir_all(&repo);
    }

    #[test]
    fn project_branches_outside_git_is_not_an_error() {
        if crate::remote::resolve_bin("git").is_none() {
            return;
        }
        let mut p = std::env::temp_dir();
        p.push(format!("stack-app-branches-{}-plain", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        // GIT_CEILING_DIRECTORIES is not settable per call here; temp dirs
        // are not inside a repository on CI or dev machines.
        let r = project_branches(p.display().to_string()).unwrap();
        if !r.is_git {
            assert!(r.branches.is_empty() && r.worktrees.is_empty());
        }
        let _ = std::fs::remove_dir_all(&p);
    }
}
