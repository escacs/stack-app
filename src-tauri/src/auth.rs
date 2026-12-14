//! Organization auth status, stack admin management (`stack-admins.json`), and
//! admin-gated stack repository curation commands (`repo curate`,
//! `repo update-entry`, `repo remove-entry`).
//!
//! Security model:
//! - Read-only GitHub probes use `gh api` with a strict 5s timeout and fall
//!   back cleanly to local git identity / offline mode when `gh` is missing,
//!   unauthenticated, or unreachable.
//! - Mutating commands check `auth_status` first and reject `"member"` callers
//!   with `"Forbidden: admin role required"`.
//! - All CLI arguments are validated against leading `-`, NUL, newlines, and
//!   control characters before invoking `@escacs/stack-cli` as argv (never a
//!   shell string).
//! - `stack-admins.json` is written atomically (temp file + rename) inside the
//!   canonicalized stack directory.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use crate::stack::{
    find_binary_in, probe_node, resolve_stack_dir, run_with_timeout_hint, unpoison_env,
    StackRunOutput, WRITE_TIMEOUT,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
const ADMINS_FILENAME: &str = "stack-admins.json";

/// Serializes `stack-admins.json` updates within one process.
static ADMINS_LOCK: Mutex<()> = Mutex::new(());
/// Distinguishes temp files within one process (pid covers across processes).
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthReport {
    pub signed_in: bool,
    pub login: Option<String>,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    /// `"admin" | "member" | "local-owner"`
    pub role: String,
    /// `"pr" | "push"`
    pub publish_mode: String,
    pub admins: Vec<String>,
    /// `"github" | "local-owner" | "offline"`
    pub source: String,
    pub repo_slug: Option<String>,
}

/// Persisted schema for `<stack_dir>/stack-admins.json`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StackAdminsFile {
    #[serde(default)]
    pub admins: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub publish: Option<String>,
}

/// Subset of GitHub's `GET /repos/{owner}/{repo}` `.permissions` object.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct RepoPermissions {
    #[serde(default)]
    pub admin: bool,
    #[serde(default)]
    pub maintain: bool,
    #[serde(default)]
    pub push: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
struct GhUser {
    #[serde(default)]
    login: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    avatar_url: Option<String>,
}

fn resolve_bin(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let appdir = std::env::var_os("APPDIR").unwrap_or_default();
    find_binary_in(name, &path, &appdir)
}

/// Extract `owner/repo` from a GitHub git remote URL (`git@github.com:...`,
/// `https://github.com/...`, `ssh://git@github.com/...`). Returns `None` for
/// non-GitHub remotes or malformed URLs.
pub fn parse_github_slug(remote_url: &str) -> Option<String> {
    let trimmed = remote_url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }

    let path_part = if let Some(rest) = trimmed.strip_prefix("git@github.com:") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("https://github.com/") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("http://github.com/") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("ssh://git@github.com/") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("ssh://git@github.com:22/") {
        rest
    } else if let Some(rest) = trimmed.strip_prefix("git://github.com/") {
        rest
    } else {
        return None;
    };

    let stripped = path_part
        .trim_end_matches('/')
        .strip_suffix(".git")
        .unwrap_or(path_part.trim_end_matches('/'));

    let mut parts = stripped.split('/');
    let owner = parts.next()?;
    let repo = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    if !is_safe_slug_segment(owner) || !is_safe_slug_segment(repo) {
        return None;
    }
    Some(format!("{owner}/{repo}"))
}

fn is_safe_slug_segment(seg: &str) -> bool {
    !seg.is_empty()
        && seg.len() <= 100
        && seg != "."
        && seg != ".."
        && !seg.starts_with('-')
        && seg
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// Validate a GitHub username (`octocat`) or org team (`@org/team`) for
/// `stack-admins.json`. Rejects leading `-`, whitespace, control chars, and
/// malformed slugs.
pub fn validate_admin_target(target: &str) -> Result<String, String> {
    let trimmed = target.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || trimmed.starts_with('-')
        || trimmed.contains('\0')
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("invalid admin target".to_string());
    }

    if let Some(rest) = trimmed.strip_prefix('@') {
        let mut parts = rest.split('/');
        let org = parts.next().unwrap_or("");
        let team = parts.next().unwrap_or("");
        if parts.next().is_some() || !is_valid_gh_ident(org) || !is_valid_gh_ident(team) {
            return Err("invalid team target: expected @org/team".to_string());
        }
        return Ok(trimmed.to_string());
    }

    if !is_valid_gh_username(trimmed) {
        return Err("invalid GitHub username".to_string());
    }
    Ok(trimmed.to_string())
}

fn is_valid_gh_username(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 39
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn is_valid_gh_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

/// Resolve `(role, source)` from GitHub permissions, `stack-admins.json`, and
/// local stack directory writability.
pub fn resolve_role(
    has_github_remote: bool,
    signed_in: bool,
    login: Option<&str>,
    permissions: Option<&RepoPermissions>,
    admins: &[String],
    stack_writable: bool,
) -> (&'static str, &'static str) {
    if has_github_remote && signed_in {
        if let Some(perms) = permissions {
            if perms.admin || perms.maintain {
                return ("admin", "github");
            }
            if perms.push {
                if let Some(user) = login.map(str::trim).filter(|s| !s.is_empty()) {
                    if admins.iter().any(|a| a.eq_ignore_ascii_case(user)) {
                        return ("admin", "github");
                    }
                }
            }
            return ("member", "github");
        }
    }

    if !has_github_remote {
        return if stack_writable {
            ("local-owner", "local-owner")
        } else {
            ("member", "offline")
        };
    }

    if stack_writable {
        ("local-owner", "offline")
    } else {
        ("member", "offline")
    }
}

fn resolve_publish_mode(saved: Option<&str>, has_github_remote: bool) -> String {
    match saved.map(str::trim) {
        Some("pr") => "pr".to_string(),
        Some("push") => "push".to_string(),
        _ => {
            if has_github_remote {
                "pr".to_string()
            } else {
                "push".to_string()
            }
        }
    }
}

/// Read `<stack_dir>/stack-admins.json`. A missing file returns defaults.
pub fn read_admins_file(stack_dir: &Path) -> Result<StackAdminsFile, String> {
    let path = stack_dir.join(ADMINS_FILENAME);
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(StackAdminsFile::default()),
        Err(e) => return Err(format!("read {ADMINS_FILENAME}: {e}")),
    };
    serde_json::from_str::<StackAdminsFile>(&text)
        .map_err(|e| format!("parse {ADMINS_FILENAME}: {e}"))
}

/// Atomically write `<stack_dir>/stack-admins.json` (temp file in the same
/// directory, then rename).
pub fn write_admins_file(stack_dir: &Path, data: &StackAdminsFile) -> Result<(), String> {
    let path = stack_dir.join(ADMINS_FILENAME);
    let mut text =
        serde_json::to_string_pretty(data).map_err(|e| format!("encode {ADMINS_FILENAME}: {e}"))?;
    text.push('\n');
    let tmp = path.with_extension(format!(
        "json.tmp.{}-{}",
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&tmp, text).map_err(|e| format!("write {ADMINS_FILENAME}: {e}"))?;
    if let Err(e) = std::fs::rename(&tmp, &path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("commit {ADMINS_FILENAME}: {e}"));
    }
    Ok(())
}

fn is_dir_writable(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        if let Ok(c_path) = CString::new(dir.as_os_str().as_bytes()) {
            // SAFETY: `c_path` is a valid NUL-terminated path string.
            return unsafe { libc::access(c_path.as_ptr(), libc::W_OK) } == 0;
        }
        false
    }
    #[cfg(not(unix))]
    {
        std::fs::metadata(dir)
            .map(|m| !m.permissions().readonly())
            .unwrap_or(false)
    }
}

fn probe_git_remote(stack_dir: &Path) -> Option<String> {
    let git = resolve_bin("git")?;
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    cmd.arg("-C")
        .arg(stack_dir)
        .args(["remote", "get-url", "origin"]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "git remote",
        "git remote probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    let url = String::from_utf8_lossy(&out.bytes).trim().to_string();
    if url.is_empty() {
        None
    } else {
        Some(url)
    }
}

fn probe_git_user_name(stack_dir: Option<&Path>) -> Option<String> {
    let git = resolve_bin("git")?;
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    if let Some(dir) = stack_dir {
        cmd.arg("-C").arg(dir);
    }
    cmd.args(["config", "user.name"]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "git config",
        "git config probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    let name = String::from_utf8_lossy(&out.bytes).trim().to_string();
    if name.is_empty() {
        None
    } else {
        Some(name)
    }
}

fn probe_gh_user() -> Option<GhUser> {
    let gh = resolve_bin("gh")?;
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args(["api", "user", "--jq", "{login,name,avatar_url}"]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api user",
        "GitHub user probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    let user = serde_json::from_slice::<GhUser>(&out.bytes).ok()?;
    user.login.as_deref().filter(|s| !s.trim().is_empty())?;
    Some(user)
}

fn probe_gh_permissions(slug: &str) -> Option<RepoPermissions> {
    let gh = resolve_bin("gh")?;
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args(["api", &format!("repos/{slug}"), "--jq", ".permissions"]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api repos",
        "GitHub repo permissions probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    serde_json::from_slice::<RepoPermissions>(&out.bytes).ok()
}

/// Probe current user identity, GitHub repository permissions, and
/// `stack-admins.json` to produce an [`AuthReport`].
pub fn auth_status(stack_dir: Option<String>) -> Result<AuthReport, String> {
    let resolved_stack = resolve_stack_dir(stack_dir.as_deref()).ok().map(|(p, _)| p);
    let admins_file = resolved_stack
        .as_deref()
        .and_then(|d| read_admins_file(d).ok())
        .unwrap_or_default();

    let repo_slug = resolved_stack
        .as_deref()
        .and_then(probe_git_remote)
        .and_then(|url| parse_github_slug(&url));
    let has_github_remote = repo_slug.is_some();

    let gh_user = probe_gh_user();
    let signed_in = gh_user.is_some();
    let (login, name, avatar_url) = match gh_user {
        Some(u) => (u.login, u.name, u.avatar_url),
        None => (None, probe_git_user_name(resolved_stack.as_deref()), None),
    };

    let permissions = match (&repo_slug, signed_in) {
        (Some(slug), true) => probe_gh_permissions(slug),
        _ => None,
    };

    let stack_writable = resolved_stack
        .as_deref()
        .map(is_dir_writable)
        .unwrap_or(false);

    let (role, source) = resolve_role(
        has_github_remote,
        signed_in,
        login.as_deref(),
        permissions.as_ref(),
        &admins_file.admins,
        stack_writable,
    );
    let publish_mode = resolve_publish_mode(admins_file.publish.as_deref(), has_github_remote);

    Ok(AuthReport {
        signed_in,
        login,
        name,
        avatar_url,
        role: role.to_string(),
        publish_mode,
        admins: admins_file.admins,
        source: source.to_string(),
        repo_slug,
    })
}

fn require_admin_role(report: &AuthReport) -> Result<(), String> {
    if report.role == "member" {
        return Err("Forbidden: admin role required".to_string());
    }
    Ok(())
}

/// Apply an admin mutation (`add`, `remove`, `set-publish`) to `data` in-place.
pub fn apply_admin_action(
    data: &mut StackAdminsFile,
    action: &str,
    target: Option<&str>,
    publish_mode: Option<&str>,
) -> Result<(), String> {
    match action.trim() {
        "add" => {
            let raw = target.ok_or_else(|| "target is required for action 'add'".to_string())?;
            let clean = validate_admin_target(raw)?;
            if !data.admins.iter().any(|a| a.eq_ignore_ascii_case(&clean)) {
                data.admins.push(clean);
            }
            Ok(())
        }
        "remove" => {
            let raw = target.ok_or_else(|| "target is required for action 'remove'".to_string())?;
            let clean = validate_admin_target(raw)?;
            data.admins.retain(|a| !a.eq_ignore_ascii_case(&clean));
            Ok(())
        }
        "set-publish" => {
            let mode = publish_mode
                .map(str::trim)
                .ok_or_else(|| "publishMode is required for action 'set-publish'".to_string())?;
            if mode != "pr" && mode != "push" {
                return Err("publishMode must be 'pr' or 'push'".to_string());
            }
            data.publish = Some(mode.to_string());
            Ok(())
        }
        other => Err(format!("invalid admin action: {other}")),
    }
}

/// Manage `<stack_dir>/stack-admins.json` (`add`, `remove`, `set-publish`).
/// Requires `"admin"` or `"local-owner"` role.
pub fn repo_manage_admins(
    stack_dir: Option<String>,
    action: String,
    target: Option<String>,
    publish_mode: Option<String>,
) -> Result<AuthReport, String> {
    let mut report = auth_status(stack_dir.clone())?;
    require_admin_role(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let _guard = ADMINS_LOCK
        .lock()
        .map_err(|_| "admins lock is unavailable".to_string())?;

    let mut file = read_admins_file(&canon_stack)?;
    apply_admin_action(
        &mut file,
        &action,
        target.as_deref(),
        publish_mode.as_deref(),
    )?;
    write_admins_file(&canon_stack, &file)?;

    report.admins = file.admins;
    report.publish_mode =
        resolve_publish_mode(file.publish.as_deref(), report.repo_slug.is_some());
    Ok(report)
}

/// Reject leading `-`, NUL, newlines, and control characters in CLI values.
pub fn validate_cli_value(value: &str, label: &str, allow_whitespace: bool) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.starts_with('-')
        || trimmed.contains('\0')
        || trimmed.contains('\n')
        || trimmed.contains('\r')
        || trimmed.chars().any(|c| {
            c.is_control() || (!allow_whitespace && c.is_whitespace())
        })
    {
        return Err(format!("invalid {label}"));
    }
    Ok(trimmed.to_string())
}

/// Validate a stack entry id (e.g. `skills/file-pr` or `components/react/button`).
pub fn validate_entry_id(id: &str) -> Result<String, String> {
    let clean = validate_cli_value(id, "entry id", false)?;
    if clean.len() > 200
        || !clean
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.'))
        || clean
            .split('/')
            .any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err("invalid entry id".to_string());
    }
    Ok(clean)
}

fn validate_tags(tags: Option<&[String]>) -> Result<Option<String>, String> {
    let Some(list) = tags else {
        return Ok(None);
    };
    let mut cleaned = Vec::new();
    for raw in list {
        let t = raw.trim();
        if t.is_empty() {
            continue;
        }
        let valid = validate_cli_value(t, "tag", false)?;
        if valid.contains(',') {
            return Err("invalid tag: commas are not allowed".to_string());
        }
        cleaned.push(valid);
    }
    if cleaned.is_empty() {
        Ok(None)
    } else {
        Ok(Some(cleaned.join(",")))
    }
}

pub fn build_repo_curate_args(
    canon_stack: &Path,
    source: &str,
    kind: Option<&str>,
    name: Option<&str>,
    summary: Option<&str>,
    tags: Option<&[String]>,
) -> Result<Vec<String>, String> {
    let clean_source = validate_cli_value(source, "source", false)?;
    let mut args = vec![
        "repo".to_string(),
        "curate".to_string(),
        clean_source,
        "--stack".to_string(),
        canon_stack.display().to_string(),
    ];
    if let Some(k) = kind.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--kind".to_string());
        args.push(validate_cli_value(k, "kind", false)?);
    }
    if let Some(n) = name.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--name".to_string());
        args.push(validate_cli_value(n, "name", false)?);
    }
    if let Some(s) = summary.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--summary".to_string());
        args.push(validate_cli_value(s, "summary", true)?);
    }
    if let Some(joined) = validate_tags(tags)? {
        args.push("--tags".to_string());
        args.push(joined);
    }
    args.push("--json".to_string());
    Ok(args)
}

pub fn build_repo_update_args(
    canon_stack: &Path,
    id: &str,
    summary: Option<&str>,
    tags: Option<&[String]>,
    status: Option<&str>,
) -> Result<Vec<String>, String> {
    let clean_id = validate_entry_id(id)?;
    let mut args = vec![
        "repo".to_string(),
        "update-entry".to_string(),
        clean_id,
        "--stack".to_string(),
        canon_stack.display().to_string(),
    ];
    if let Some(s) = summary.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--summary".to_string());
        args.push(validate_cli_value(s, "summary", true)?);
    }
    if let Some(joined) = validate_tags(tags)? {
        args.push("--tags".to_string());
        args.push(joined);
    }
    if let Some(st) = status.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--status".to_string());
        args.push(validate_cli_value(st, "status", false)?);
    }
    args.push("--json".to_string());
    Ok(args)
}

pub fn build_repo_remove_args(canon_stack: &Path, id: &str) -> Result<Vec<String>, String> {
    let clean_id = validate_entry_id(id)?;
    Ok(vec![
        "repo".to_string(),
        "remove-entry".to_string(),
        clean_id,
        "--stack".to_string(),
        canon_stack.display().to_string(),
        "--json".to_string(),
    ])
}

/// Locate the bundled/workspace `packages/cli/bin/stack.mjs` if present.
fn find_local_cli_script() -> Option<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            roots.push(dir.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    for root in roots {
        let mut cur = Some(root.as_path());
        for _ in 0..6 {
            let Some(dir) = cur else { break };
            let candidate = dir.join("packages/cli/bin/stack.mjs");
            if candidate.is_file() {
                return Some(candidate);
            }
            cur = dir.parent();
        }
    }
    None
}

fn run_cli_command(
    cli_args: &[String],
    cwd: &Path,
    label: &str,
) -> Result<StackRunOutput, String> {
    let mut cmd = if let Some(script) = find_local_cli_script() {
        let node_st = probe_node();
        if !node_st.ok {
            return Err(node_st
                .error
                .unwrap_or_else(|| "node 22+ is required".to_string()));
        }
        let Some(node) = resolve_bin("node") else {
            return Err("node was not found on PATH".to_string());
        };
        let mut c = Command::new(node);
        c.arg(script);
        c
    } else if let Some(stack_cli) = resolve_bin("stack-cli") {
        Command::new(stack_cli)
    } else if let Some(npx) = resolve_bin("npx") {
        let mut c = Command::new(npx);
        c.args(["--yes", "@escacs/stack-cli"]);
        c
    } else {
        return Err(format!(
            "could not find stack-cli or npx on PATH to run {label}"
        ));
    };

    unpoison_env(&mut cmd);
    cmd.args(cli_args);
    cmd.current_dir(cwd);

    let (code, out, err) = run_with_timeout_hint(
        &mut cmd,
        WRITE_TIMEOUT,
        label,
        &format!("{label} timed out; check your network connection and retry."),
    )?;

    Ok(StackRunOutput {
        stdout: String::from_utf8_lossy(&out.bytes).into_owned(),
        stderr: String::from_utf8_lossy(&err.bytes).into_owned(),
        code,
        truncated: out.truncated || err.truncated,
    })
}

/// Curate a new entry into the stack repository via `@escacs/stack-cli`.
/// Requires `"admin"` or `"local-owner"` role.
pub fn repo_curate_entry(
    stack_dir: Option<String>,
    source: String,
    kind: Option<String>,
    name: Option<String>,
    summary: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_admin_role(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let cli_args = build_repo_curate_args(
        &canon_stack,
        &source,
        kind.as_deref(),
        name.as_deref(),
        summary.as_deref(),
        tags.as_deref(),
    )?;
    run_cli_command(&cli_args, &canon_stack, "repo curate")
}

/// Update metadata (summary, tags, status) for an existing entry in the stack
/// repository via `@escacs/stack-cli`. Requires `"admin"` or `"local-owner"`.
pub fn repo_update_entry(
    stack_dir: Option<String>,
    id: String,
    summary: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_admin_role(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let cli_args = build_repo_update_args(
        &canon_stack,
        &id,
        summary.as_deref(),
        tags.as_deref(),
        status.as_deref(),
    )?;
    run_cli_command(&cli_args, &canon_stack, "repo update-entry")
}

/// Remove an entry from the stack repository via `@escacs/stack-cli`.
/// Requires `"admin"` or `"local-owner"` role.
pub fn repo_remove_entry(stack_dir: Option<String>, id: String) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_admin_role(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let cli_args = build_repo_remove_args(&canon_stack, &id)?;
    run_cli_command(&cli_args, &canon_stack, "repo remove-entry")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_github_slug_handles_ssh_https_and_rejects_non_github() {
        assert_eq!(
            parse_github_slug("git@github.com:escacs/stack.git").as_deref(),
            Some("escacs/stack")
        );
        assert_eq!(
            parse_github_slug("git@github.com:escacs/stack").as_deref(),
            Some("escacs/stack")
        );
        assert_eq!(
            parse_github_slug("https://github.com/escacs/stack.git").as_deref(),
            Some("escacs/stack")
        );
        assert_eq!(
            parse_github_slug("https://github.com/escacs/stack/").as_deref(),
            Some("escacs/stack")
        );
        assert_eq!(
            parse_github_slug("ssh://git@github.com/my-org/my_stack.git").as_deref(),
            Some("my-org/my_stack")
        );
        assert_eq!(
            parse_github_slug("ssh://git@github.com:22/org/repo.git").as_deref(),
            Some("org/repo")
        );
        assert_eq!(parse_github_slug("git@gitlab.com:escacs/stack.git"), None);
        assert_eq!(parse_github_slug("https://example.com/a/b"), None);
        assert_eq!(parse_github_slug("https://github.com/only-owner"), None);
        assert_eq!(parse_github_slug("https://github.com/a/b/c"), None);
        assert_eq!(parse_github_slug("/local/path/to/repo"), None);
        assert_eq!(parse_github_slug(""), None);
    }

    #[test]
    fn resolve_role_covers_github_permissions_admins_and_offline() {
        let admin_perms = RepoPermissions {
            admin: true,
            maintain: false,
            push: true,
        };
        let maintain_perms = RepoPermissions {
            admin: false,
            maintain: true,
            push: true,
        };
        let push_perms = RepoPermissions {
            admin: false,
            maintain: false,
            push: true,
        };
        let read_perms = RepoPermissions {
            admin: false,
            maintain: false,
            push: false,
        };
        let admins = vec!["vikas".to_string(), "@escacs/core".to_string()];

        assert_eq!(
            resolve_role(true, true, Some("anyone"), Some(&admin_perms), &[], true),
            ("admin", "github")
        );
        assert_eq!(
            resolve_role(true, true, Some("anyone"), Some(&maintain_perms), &[], true),
            ("admin", "github")
        );
        assert_eq!(
            resolve_role(true, true, Some("Vikas"), Some(&push_perms), &admins, true),
            ("admin", "github")
        );
        assert_eq!(
            resolve_role(true, true, Some("guest"), Some(&push_perms), &admins, true),
            ("member", "github")
        );
        assert_eq!(
            resolve_role(true, true, Some("vikas"), Some(&read_perms), &admins, true),
            ("member", "github")
        );
        // No remote: writable stack -> local-owner; non-writable -> member/offline
        assert_eq!(
            resolve_role(false, false, None, None, &[], true),
            ("local-owner", "local-owner")
        );
        assert_eq!(
            resolve_role(false, false, None, None, &[], false),
            ("member", "offline")
        );
        // Remote present, but offline / gh unauthenticated
        assert_eq!(
            resolve_role(true, false, None, None, &[], true),
            ("local-owner", "offline")
        );
        assert_eq!(
            resolve_role(true, false, None, None, &[], false),
            ("member", "offline")
        );
    }

    #[test]
    fn validate_admin_target_accepts_users_and_teams_and_rejects_unsafe() {
        assert_eq!(validate_admin_target("vikas").unwrap(), "vikas");
        assert_eq!(validate_admin_target("octo-cat").unwrap(), "octo-cat");
        assert_eq!(
            validate_admin_target("@escacs/core-team").unwrap(),
            "@escacs/core-team"
        );

        assert!(validate_admin_target("").is_err());
        assert!(validate_admin_target("-flag").is_err());
        assert!(validate_admin_target("foo bar").is_err());
        assert!(validate_admin_target("foo\nbar").is_err());
        assert!(validate_admin_target("foo\0bar").is_err());
        assert!(validate_admin_target("@org").is_err());
        assert!(validate_admin_target("@org/").is_err());
        assert!(validate_admin_target("@/team").is_err());
        assert!(validate_admin_target("@org/team/extra").is_err());
        assert!(validate_admin_target("trailing-").is_err());
    }

    #[test]
    fn stack_admins_json_round_trips_and_applies_actions() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("stack-app-auth-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        // Missing file yields defaults.
        let mut file = read_admins_file(&dir).unwrap();
        assert_eq!(file, StackAdminsFile::default());

        apply_admin_action(&mut file, "add", Some("vikas"), None).unwrap();
        apply_admin_action(&mut file, "add", Some("Vikas"), None).unwrap(); // dedup
        apply_admin_action(&mut file, "add", Some("@escacs/core"), None).unwrap();
        apply_admin_action(&mut file, "set-publish", None, Some("pr")).unwrap();
        write_admins_file(&dir, &file).unwrap();

        let loaded = read_admins_file(&dir).unwrap();
        assert_eq!(loaded.admins, vec!["vikas", "@escacs/core"]);
        assert_eq!(loaded.publish.as_deref(), Some("pr"));

        let mut updated = loaded;
        apply_admin_action(&mut updated, "remove", Some("VIKAS"), None).unwrap();
        apply_admin_action(&mut updated, "set-publish", None, Some("push")).unwrap();
        write_admins_file(&dir, &updated).unwrap();

        let reloaded = read_admins_file(&dir).unwrap();
        assert_eq!(reloaded.admins, vec!["@escacs/core"]);
        assert_eq!(reloaded.publish.as_deref(), Some("push"));

        assert!(apply_admin_action(&mut updated, "set-publish", None, Some("invalid")).is_err());
        assert!(apply_admin_action(&mut updated, "nuke", None, None).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn build_repo_curation_args_validate_and_format() {
        let stack = PathBuf::from("/tmp/stack");
        let curate = build_repo_curate_args(
            &stack,
            "anthropics/skills/pdf",
            Some("skill"),
            Some("pdf"),
            Some("Extract text from PDFs"),
            Some(&["docs".to_string(), "pdf".to_string()]),
        )
        .unwrap();
        assert_eq!(
            curate,
            vec![
                "repo",
                "curate",
                "anthropics/skills/pdf",
                "--stack",
                "/tmp/stack",
                "--kind",
                "skill",
                "--name",
                "pdf",
                "--summary",
                "Extract text from PDFs",
                "--tags",
                "docs,pdf",
                "--json",
            ]
        );
        assert!(build_repo_curate_args(&stack, "-evil", None, None, None, None).is_err());
        assert!(build_repo_curate_args(&stack, "a\nb", None, None, None, None).is_err());

        let update = build_repo_update_args(
            &stack,
            "skills/file-pr",
            Some("Updated summary"),
            Some(&["git".to_string(), "workflow".to_string()]),
            Some("stable"),
        )
        .unwrap();
        assert_eq!(
            update,
            vec![
                "repo",
                "update-entry",
                "skills/file-pr",
                "--stack",
                "/tmp/stack",
                "--summary",
                "Updated summary",
                "--tags",
                "git,workflow",
                "--status",
                "stable",
                "--json",
            ]
        );
        assert!(build_repo_update_args(&stack, "../escape", None, None, None).is_err());

        let remove = build_repo_remove_args(&stack, "skills/file-pr").unwrap();
        assert_eq!(
            remove,
            vec![
                "repo",
                "remove-entry",
                "skills/file-pr",
                "--stack",
                "/tmp/stack",
                "--json",
            ]
        );
    }
}
