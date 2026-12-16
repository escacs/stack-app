//! GitHub-native auth status, repository permissions, branch protection /
//! ruleset detection, and contribution-gated stack curation commands
//! (`repo curate`, `repo update-entry`, `repo remove-entry`).
//!
//! Security model:
//! - Read-only GitHub probes use `gh api` with a strict 5s timeout and fall
//!   back cleanly to local git identity / offline mode when `gh` is missing,
//!   unauthenticated, or unreachable.
//! - Permissions are 100% derived from GitHub's repository permissions
//!   (`admin`, `maintain`, `push`, `pull`), `archived`, `allow_forking`, and
//!   default branch protection / repository rulesets.
//! - Mutating commands check `auth_status` first and reject read-only callers
//!   with `"Forbidden: ..."`.
//! - All CLI arguments are validated against leading `-`, NUL, newlines, and
//!   control characters before invoking `@escacs/stack-cli` as argv (never a
//!   shell string).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use crate::stack::{
    find_binary_in, probe_node, resolve_node, resolve_stack_dir, run_with_timeout_hint,
    unpoison_env, StackRunOutput, WRITE_TIMEOUT,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthReport {
    pub signed_in: bool,
    pub login: Option<String>,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    /// `"admin" | "maintainer" | "contributor" | "reader" | "local-owner"`
    pub role: String,
    /// `"pr" | "push"`
    pub publish_mode: String,
    /// `"github" | "local-owner" | "offline"`
    pub source: String,
    pub repo_slug: Option<String>,
    pub default_branch: Option<String>,
    pub default_branch_protected: bool,
    pub requires_pull_request: bool,
    pub required_approvals: u32,
    pub enforce_admins: bool,
    pub allow_forking: bool,
    pub archived: bool,
    pub can_push_direct: bool,
    pub can_open_pr: bool,
    pub can_merge: bool,
    pub can_manage_settings: bool,
    /// `"direct-push" | "pull-request" | "fork-pr" | "read-only"`
    pub recommended_workflow: String,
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
    #[serde(default)]
    pub triage: bool,
    #[serde(default)]
    pub pull: bool,
}

/// Subset of GitHub's `GET /repos/{owner}/{repo}` response.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhRepoMeta {
    #[serde(default)]
    pub default_branch: Option<String>,
    #[serde(default)]
    pub allow_forking: bool,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub permissions: Option<RepoPermissions>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhPrReviews {
    #[serde(default)]
    pub required_approving_review_count: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhEnforceAdmins {
    #[serde(default)]
    pub enabled: bool,
}

/// Subset of GitHub's `GET /repos/{owner}/{repo}/branches/{branch}/protection`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhBranchProtection {
    #[serde(default)]
    pub required_pull_request_reviews: Option<GhPrReviews>,
    #[serde(default)]
    pub enforce_admins: Option<GhEnforceAdmins>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhBranchRuleParams {
    #[serde(default)]
    pub required_approving_review_count: Option<u32>,
}

/// Entry from GitHub's `GET /repos/{owner}/{repo}/rules/branches/{branch}`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct GhBranchRule {
    #[serde(rename = "type", default)]
    pub rule_type: String,
    #[serde(default)]
    pub parameters: Option<GhBranchRuleParams>,
}

/// Aggregated branch protection / ruleset findings for the default branch.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BranchProtectionInfo {
    pub default_branch_protected: bool,
    pub requires_pull_request: bool,
    pub required_approvals: u32,
    pub enforce_admins: bool,
}

/// Derived GitHub-native access capabilities and workflow recommendation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedAccess {
    pub role: &'static str,
    pub source: &'static str,
    pub default_branch: Option<String>,
    pub default_branch_protected: bool,
    pub requires_pull_request: bool,
    pub required_approvals: u32,
    pub enforce_admins: bool,
    pub allow_forking: bool,
    pub archived: bool,
    pub can_push_direct: bool,
    pub can_open_pr: bool,
    pub can_merge: bool,
    pub can_manage_settings: bool,
    pub recommended_workflow: &'static str,
    pub publish_mode: &'static str,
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

fn encode_url_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

/// Extract branch protection flags from classic branch protection, GitHub
/// repository rulesets, and the branch's `.protected` flag.
///
/// The classic `/protection` endpoint needs admin rights, so non-admins only
/// see `protected` (from `GET /repos/{slug}/branches/{branch}`) and rulesets.
/// Any one source reporting protection marks the branch protected.
pub fn parse_branch_protection(
    protection: Option<&GhBranchProtection>,
    rules: Option<&[GhBranchRule]>,
    branch_protected: Option<bool>,
) -> BranchProtectionInfo {
    let mut info = BranchProtectionInfo {
        default_branch_protected: branch_protected == Some(true),
        ..Default::default()
    };

    if let Some(prot) = protection {
        info.default_branch_protected = true;
        if let Some(pr) = &prot.required_pull_request_reviews {
            info.requires_pull_request = true;
            info.required_approvals = pr.required_approving_review_count;
        }
        if let Some(enf) = &prot.enforce_admins {
            info.enforce_admins = enf.enabled;
        }
    }

    if let Some(rule_list) = rules {
        for rule in rule_list {
            match rule.rule_type.as_str() {
                "pull_request" => {
                    info.default_branch_protected = true;
                    info.requires_pull_request = true;
                    if let Some(count) = rule
                        .parameters
                        .as_ref()
                        .and_then(|p| p.required_approving_review_count)
                    {
                        if count > info.required_approvals {
                            info.required_approvals = count;
                        }
                    }
                }
                "non_fast_forward" | "update" | "deletion" | "required_status_checks" => {
                    info.default_branch_protected = true;
                }
                _ => {}
            }
        }
    }

    info
}

/// Resolve GitHub-native role, capabilities, and recommended workflow from
/// GitHub repository metadata, branch protection / rulesets, and local
/// checkout writability.
pub fn resolve_github_access(
    has_github_remote: bool,
    signed_in: bool,
    repo_meta: Option<&GhRepoMeta>,
    branch_protection: Option<&GhBranchProtection>,
    branch_rules: Option<&[GhBranchRule]>,
    branch_protected: Option<bool>,
    local_default_branch: Option<&str>,
    stack_writable: bool,
) -> ResolvedAccess {
    if has_github_remote && signed_in {
        if let Some(meta) = repo_meta {
            let perms = meta.permissions.as_ref().cloned().unwrap_or_default();
            let admin = perms.admin;
            let maintain = perms.maintain;
            let push = perms.push;
            let archived = meta.archived;
            let allow_forking = meta.allow_forking;
            let default_branch = meta
                .default_branch
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| local_default_branch.map(str::to_string));

            let prot = parse_branch_protection(branch_protection, branch_rules, branch_protected);

            let role = if admin {
                "admin"
            } else if maintain {
                "maintainer"
            } else if push {
                "contributor"
            } else {
                "reader"
            };

            let can_push_direct = !archived
                && (admin || maintain || push)
                && (!prot.default_branch_protected || (admin && !prot.enforce_admins));
            let can_open_pr = !archived && (admin || maintain || push || allow_forking);
            let can_merge = !archived && (admin || maintain || (push && !prot.requires_pull_request));
            let can_manage_settings = admin || maintain;

            let recommended_workflow = if archived {
                "read-only"
            } else if can_push_direct && !prot.requires_pull_request {
                "direct-push"
            } else if admin || maintain || push {
                "pull-request"
            } else if allow_forking {
                "fork-pr"
            } else {
                "read-only"
            };

            let publish_mode = if recommended_workflow == "direct-push" {
                "push"
            } else {
                "pr"
            };

            return ResolvedAccess {
                role,
                source: "github",
                default_branch,
                default_branch_protected: prot.default_branch_protected,
                requires_pull_request: prot.requires_pull_request,
                required_approvals: prot.required_approvals,
                enforce_admins: prot.enforce_admins,
                allow_forking,
                archived,
                can_push_direct,
                can_open_pr,
                can_merge,
                can_manage_settings,
                recommended_workflow,
                publish_mode,
            };
        }
    }

    // A GitHub remote whose permissions could not be read (no `gh` auth,
    // network down, or a repo the caller cannot see) is read-only: a local
    // write bit says nothing about push rights on GitHub, so pushing or
    // opening a PR would only fail later.
    if stack_writable && !has_github_remote {
        ResolvedAccess {
            role: "local-owner",
            source: "local-owner",
            default_branch: local_default_branch.map(str::to_string),
            default_branch_protected: false,
            requires_pull_request: false,
            required_approvals: 0,
            enforce_admins: false,
            allow_forking: false,
            archived: false,
            can_push_direct: true,
            can_open_pr: false,
            can_merge: true,
            can_manage_settings: true,
            recommended_workflow: "direct-push",
            publish_mode: "push",
        }
    } else {
        ResolvedAccess {
            role: "reader",
            source: "offline",
            default_branch: local_default_branch.map(str::to_string),
            default_branch_protected: false,
            requires_pull_request: false,
            required_approvals: 0,
            enforce_admins: false,
            allow_forking: false,
            archived: false,
            can_push_direct: false,
            can_open_pr: false,
            can_merge: false,
            can_manage_settings: false,
            recommended_workflow: "read-only",
            publish_mode: "pr",
        }
    }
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

fn probe_local_default_branch(stack_dir: &Path) -> Option<String> {
    let git = resolve_bin("git")?;
    for ref_name in ["refs/remotes/origin/HEAD", "HEAD"] {
        let mut cmd = Command::new(&git);
        unpoison_env(&mut cmd);
        cmd.arg("-C")
            .arg(stack_dir)
            .args(["symbolic-ref", "--short", ref_name]);
        if let Ok((0, out, _)) = run_with_timeout_hint(
            &mut cmd,
            PROBE_TIMEOUT,
            "git symbolic-ref",
            "git default branch probe timed out",
        ) {
            let raw = String::from_utf8_lossy(&out.bytes).trim().to_string();
            let stripped = raw.strip_prefix("origin/").unwrap_or(&raw).trim();
            if !stripped.is_empty() {
                return Some(stripped.to_string());
            }
        }
    }
    None
}

fn probe_git_config(stack_dir: Option<&Path>, key: &str) -> Option<String> {
    let git = resolve_bin("git")?;
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    if let Some(dir) = stack_dir {
        cmd.arg("-C").arg(dir);
    }
    cmd.args(["config", key]);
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
    let val = String::from_utf8_lossy(&out.bytes).trim().to_string();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

/// Extract a GitHub login from a GitHub noreply email such as
/// `12345+alice@users.noreply.github.com` or `alice@users.noreply.github.com`.
pub fn parse_github_noreply_login(email: &str) -> Option<String> {
    let local = email.trim().strip_suffix("@users.noreply.github.com")?;
    let candidate = local.rsplit('+').next().unwrap_or(local).trim();
    if is_safe_slug_segment(candidate) {
        Some(candidate.to_string())
    } else {
        None
    }
}

fn github_avatar_url(login: &str) -> Option<String> {
    if is_safe_slug_segment(login) {
        Some(format!("https://github.com/{login}.png?size=96"))
    } else {
        None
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

fn probe_gh_repo_meta(slug: &str) -> Option<GhRepoMeta> {
    let gh = resolve_bin("gh")?;
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args(["api", &format!("repos/{slug}")]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api repos",
        "GitHub repo metadata probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    serde_json::from_slice::<GhRepoMeta>(&out.bytes).ok()
}

fn probe_gh_branch_protection(slug: &str, branch: &str) -> Option<GhBranchProtection> {
    let gh = resolve_bin("gh")?;
    let encoded_branch = encode_url_segment(branch);
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args([
        "api",
        &format!("repos/{slug}/branches/{encoded_branch}/protection"),
    ]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api branch protection",
        "GitHub branch protection probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    serde_json::from_slice::<GhBranchProtection>(&out.bytes).ok()
}

fn probe_gh_branch_rules(slug: &str, branch: &str) -> Option<Vec<GhBranchRule>> {
    let gh = resolve_bin("gh")?;
    let encoded_branch = encode_url_segment(branch);
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args([
        "api",
        &format!("repos/{slug}/rules/branches/{encoded_branch}"),
    ]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api branch rules",
        "GitHub branch rulesets probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    serde_json::from_slice::<Vec<GhBranchRule>>(&out.bytes).ok()
}

/// Parse the `--jq .protected` output of `GET /repos/{slug}/branches/{branch}`.
pub fn parse_protected_flag(raw: &str) -> Option<bool> {
    match raw.trim() {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

/// Read the branch's `protected` flag. Unlike `/protection`, this endpoint
/// is readable by anyone with read access, so it catches classic protection
/// that non-admin callers cannot inspect in detail.
fn probe_gh_branch_protected(slug: &str, branch: &str) -> Option<bool> {
    let gh = resolve_bin("gh")?;
    let encoded_branch = encode_url_segment(branch);
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.args([
        "api",
        &format!("repos/{slug}/branches/{encoded_branch}"),
        "--jq",
        ".protected",
    ]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh api branch",
        "GitHub branch probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    parse_protected_flag(&String::from_utf8_lossy(&out.bytes))
}

/// Probe current user identity, GitHub repository permissions, and default
/// branch protection / rulesets to produce an [`AuthReport`].
pub fn auth_status(stack_dir: Option<String>) -> Result<AuthReport, String> {
    let resolved_stack = resolve_stack_dir(stack_dir.as_deref()).ok().map(|(p, _)| p);

    let repo_slug = resolved_stack
        .as_deref()
        .and_then(probe_git_remote)
        .and_then(|url| parse_github_slug(&url));
    let has_github_remote = repo_slug.is_some();
    let local_default_branch = resolved_stack
        .as_deref()
        .and_then(probe_local_default_branch);

    let gh_user = probe_gh_user();
    let signed_in = gh_user.is_some();
    let (login, name, avatar_url) = match gh_user {
        Some(u) => {
            let av = u
                .avatar_url
                .filter(|s| !s.trim().is_empty())
                .or_else(|| u.login.as_deref().and_then(github_avatar_url));
            (u.login, u.name, av)
        }
        None => {
            let git_name = probe_git_config(resolved_stack.as_deref(), "user.name");
            let git_login = probe_git_config(resolved_stack.as_deref(), "github.user")
                .filter(|s| is_safe_slug_segment(s))
                .or_else(|| {
                    probe_git_config(resolved_stack.as_deref(), "user.email")
                        .as_deref()
                        .and_then(parse_github_noreply_login)
                });
            let av = git_login.as_deref().and_then(github_avatar_url);
            (git_login, git_name, av)
        }
    };

    let repo_meta = match (&repo_slug, signed_in) {
        (Some(slug), true) => probe_gh_repo_meta(slug),
        _ => None,
    };

    // Probe all three sources: classic protection details (admin-only),
    // rulesets, and the `protected` flag (readable by everyone). A non-admin
    // on a protected branch must never be told to push directly.
    let mut branch_protection = None;
    let mut branch_rules = None;
    let mut branch_protected = None;
    if let (Some(slug), Some(meta)) = (&repo_slug, &repo_meta) {
        if let Some(branch) = meta
            .default_branch
            .as_deref()
            .or(local_default_branch.as_deref())
        {
            std::thread::scope(|scope| {
                let prot = scope.spawn(|| probe_gh_branch_protection(slug, branch));
                let rules = scope.spawn(|| probe_gh_branch_rules(slug, branch));
                branch_protected = probe_gh_branch_protected(slug, branch);
                branch_protection = prot.join().ok().flatten();
                branch_rules = rules.join().ok().flatten();
            });
        }
    }

    let stack_writable = resolved_stack
        .as_deref()
        .map(is_dir_writable)
        .unwrap_or(false);

    let access = resolve_github_access(
        has_github_remote,
        signed_in,
        repo_meta.as_ref(),
        branch_protection.as_ref(),
        branch_rules.as_deref(),
        branch_protected,
        local_default_branch.as_deref(),
        stack_writable,
    );

    Ok(AuthReport {
        signed_in,
        login,
        name,
        avatar_url,
        role: access.role.to_string(),
        publish_mode: access.publish_mode.to_string(),
        source: access.source.to_string(),
        repo_slug,
        default_branch: access.default_branch,
        default_branch_protected: access.default_branch_protected,
        requires_pull_request: access.requires_pull_request,
        required_approvals: access.required_approvals,
        enforce_admins: access.enforce_admins,
        allow_forking: access.allow_forking,
        archived: access.archived,
        can_push_direct: access.can_push_direct,
        can_open_pr: access.can_open_pr,
        can_merge: access.can_merge,
        can_manage_settings: access.can_manage_settings,
        recommended_workflow: access.recommended_workflow.to_string(),
    })
}

fn require_can_contribute(report: &AuthReport) -> Result<(), String> {
    if (!report.can_push_direct && !report.can_open_pr)
        || report.recommended_workflow == "read-only"
    {
        if report.archived {
            return Err("Forbidden: repository is archived on GitHub (read-only)".to_string());
        }
        if report.source == "offline" {
            if let Some(slug) = &report.repo_slug {
                return Err(format!(
                    "Forbidden: could not verify GitHub access to {slug}. Run `gh auth login`, check your connection, and retry."
                ));
            }
        }
        return Err(
            "Forbidden: read-only access — request write access or enable forking in GitHub repository settings"
                .to_string(),
        );
    }
    Ok(())
}

/// Legacy command retained for bridge compatibility. Permissions are now 100%
/// driven by GitHub repository settings and branch protection / rulesets.
pub fn repo_manage_admins(
    stack_dir: Option<String>,
    _action: String,
    _target: Option<String>,
    _publish_mode: Option<String>,
) -> Result<AuthReport, String> {
    let report = auth_status(stack_dir)?;
    if !report.can_manage_settings {
        return Err("Forbidden: admin or maintainer role required".to_string());
    }
    Err(
        "Permissions are managed by GitHub repository settings and branch protection rules."
            .to_string(),
    )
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

/// npm spec for the `npx` fallback, pinned to the current major so a
/// breaking or hijacked future major is never fetched implicitly.
pub(crate) const STACK_CLI_NPX_SPEC: &str = "@escacs/stack-cli@0";

/// Dev builds run this repo's own `packages/cli/bin/stack.mjs`, located from
/// the compile-time manifest dir. Release builds never look for a local
/// script: walking up from the CWD could execute an untrusted checkout's CLI.
#[cfg(debug_assertions)]
fn find_local_cli_script() -> Option<PathBuf> {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(|p| p.join("packages/cli/bin/stack.mjs"))
        .filter(|p| p.is_file())
}

#[cfg(not(debug_assertions))]
fn find_local_cli_script() -> Option<PathBuf> {
    None
}

/// Build the base command for `@escacs/stack-cli`: the repo's dev script
/// (debug builds only), then `stack-cli` on PATH, then pinned `npx`.
pub(crate) fn stack_cli_command(label: &str) -> Result<Command, String> {
    if let Some(script) = find_local_cli_script() {
        let node_st = probe_node();
        if !node_st.ok {
            return Err(node_st
                .error
                .unwrap_or_else(|| "node 22+ is required".to_string()));
        }
        let Some(node) = resolve_node() else {
            return Err("node was not found".to_string());
        };
        let mut c = Command::new(node);
        c.arg(script);
        Ok(c)
    } else if let Some(stack_cli) = resolve_bin("stack-cli") {
        Ok(Command::new(stack_cli))
    } else if let Some(npx) = resolve_bin("npx") {
        let mut c = Command::new(npx);
        c.args(["--yes", STACK_CLI_NPX_SPEC]);
        Ok(c)
    } else {
        Err(format!(
            "could not find stack-cli or npx on PATH to run {label}"
        ))
    }
}

fn run_cli_command(
    cli_args: &[String],
    cwd: &Path,
    label: &str,
) -> Result<StackRunOutput, String> {
    let mut cmd = stack_cli_command(label)?;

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
/// Requires contribution access (`canPushDirect || canOpenPr`).
pub fn repo_curate_entry(
    stack_dir: Option<String>,
    source: String,
    kind: Option<String>,
    name: Option<String>,
    summary: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_can_contribute(&report)?;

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
/// repository via `@escacs/stack-cli`. Requires contribution access.
pub fn repo_update_entry(
    stack_dir: Option<String>,
    id: String,
    summary: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_can_contribute(&report)?;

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
/// Requires contribution access.
pub fn repo_remove_entry(stack_dir: Option<String>, id: String) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_can_contribute(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let cli_args = build_repo_remove_args(&canon_stack, &id)?;
    run_cli_command(&cli_args, &canon_stack, "repo remove-entry")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoPrInfo {
    pub number: u64,
    pub title: String,
    pub url: String,
    pub branch: String,
    pub state: String,
    pub is_draft: bool,
    pub review_decision: Option<String>,
    pub mergeable: Option<String>,
    /// `"passing" | "failing" | "pending" | "none"`
    pub checks_state: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSyncStatus {
    pub branch: String,
    pub default_branch: String,
    pub dirty_count: usize,
    pub changed_files: Vec<String>,
    pub ahead: u32,
    pub behind: u32,
    pub current_pr: Option<RepoPrInfo>,
    pub open_prs: Vec<RepoPrInfo>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GhCheckItem {
    #[serde(default)]
    conclusion: Option<String>,
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    status: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GhPrListItem {
    number: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    head_ref_name: String,
    #[serde(default)]
    state: String,
    #[serde(default)]
    is_draft: bool,
    #[serde(default)]
    review_decision: Option<String>,
    #[serde(default)]
    mergeable: Option<String>,
    #[serde(default)]
    status_check_rollup: Vec<GhCheckItem>,
}

fn summarize_checks(items: &[GhCheckItem]) -> String {
    if items.is_empty() {
        return "none".to_string();
    }
    let mut has_pending = false;
    for item in items {
        let conc = item.conclusion.as_deref().unwrap_or("").to_ascii_uppercase();
        let st = item
            .state
            .as_deref()
            .or(item.status.as_deref())
            .unwrap_or("")
            .to_ascii_uppercase();
        if matches!(
            conc.as_str(),
            "FAILURE" | "TIMED_OUT" | "CANCELLED" | "ACTION_REQUIRED" | "STARTUP_FAILURE"
        ) || matches!(st.as_str(), "FAILURE" | "ERROR")
        {
            return "failing".to_string();
        }
        if matches!(
            st.as_str(),
            "PENDING" | "QUEUED" | "IN_PROGRESS" | "EXPECTED" | "WAITING"
        ) || (conc.is_empty() && st != "SUCCESS")
        {
            has_pending = true;
        }
    }
    if has_pending {
        "pending".to_string()
    } else {
        "passing".to_string()
    }
}

fn probe_git_branch(stack_dir: &Path) -> Option<String> {
    let git = resolve_bin("git")?;
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    cmd.arg("-C")
        .arg(stack_dir)
        .args(["rev-parse", "--abbrev-ref", "HEAD"]);
    let (code, out, _) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "git branch",
        "git branch probe timed out",
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    let b = String::from_utf8_lossy(&out.bytes).trim().to_string();
    if b.is_empty() { None } else { Some(b) }
}

fn probe_git_changed_files(stack_dir: &Path) -> Vec<String> {
    let Some(git) = resolve_bin("git") else {
        return Vec::new();
    };
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    cmd.arg("-C").arg(stack_dir).args([
        "-c",
        "core.quotepath=false",
        "status",
        "--porcelain",
        "--untracked-files=all",
    ]);
    let Ok((0, out, _)) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "git status",
        "git status probe timed out",
    ) else {
        return Vec::new();
    };
    parse_porcelain_paths(&String::from_utf8_lossy(&out.bytes))
}

/// Paths from `git status --porcelain` (v1) output. Renames (`old -> new`)
/// keep the new path; quoted paths lose their surrounding quotes.
pub fn parse_porcelain_paths(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|line| {
            if line.trim().is_empty() {
                return None;
            }
            let raw = line.get(3..).unwrap_or(line).trim();
            let raw = raw.rsplit(" -> ").next().unwrap_or(raw);
            let clean = raw
                .strip_prefix('"')
                .and_then(|r| r.strip_suffix('"'))
                .unwrap_or(raw);
            if clean.is_empty() {
                None
            } else {
                Some(clean.to_string())
            }
        })
        .collect()
}

fn run_git_diff(stack_dir: &Path, args: &[&str], ok_codes: &[i32]) -> Option<String> {
    let git = resolve_bin("git")?;
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    cmd.current_dir(stack_dir)
        .args(["-c", "core.quotepath=false", "-c", "diff.noprefix=false"])
        .args(args);
    let (code, out, _) =
        run_with_timeout_hint(&mut cmd, PROBE_TIMEOUT, "git diff", "git diff timed out").ok()?;
    if !ok_codes.contains(&code) {
        return None;
    }
    let text = String::from_utf8_lossy(&out.bytes).to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

/// Resolve a changed-file path (as `repo_sync_status` lists it) to a
/// stack-relative path, refusing absolute paths and escapes.
pub fn resolve_diff_path(canon_stack: &Path, user: &str) -> Result<String, String> {
    let trimmed = user.trim();
    let trimmed = trimmed.rsplit(" -> ").next().unwrap_or(trimmed);
    let trimmed = trimmed
        .strip_prefix('"')
        .and_then(|r| r.strip_suffix('"'))
        .unwrap_or(trimmed)
        .trim_end_matches('/');
    if trimmed.starts_with('-') || trimmed.chars().any(|c| c.is_control()) {
        return Err("invalid path".to_string());
    }
    let joined = crate::paths::join_inside(canon_stack, trimmed)?;
    let rel = joined
        .strip_prefix(canon_stack)
        .map_err(|_| "path escapes the stack repository".to_string())?;
    let rel = rel.to_string_lossy().replace('\\', "/");
    if rel.is_empty() || rel == ".git" || rel.starts_with(".git/") {
        return Err("invalid path".to_string());
    }
    Ok(rel)
}

/// Unified diff of uncommitted changes in the stack checkout. With `path`,
/// the diff is limited to that file: unstaged first, then staged, then an
/// untracked-file preview (`git diff --no-index /dev/null <path>`). Every git
/// call shares the 5s probe timeout; output is capped by the runner.
pub fn repo_diff(stack_dir: Option<String>, path: Option<String>) -> Result<String, String> {
    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    if resolve_bin("git").is_none() {
        return Err("git is not installed".to_string());
    }
    let base = ["diff", "--no-color", "--no-ext-diff"];
    let Some(user) = path.as_deref().map(str::trim).filter(|p| !p.is_empty()) else {
        let mut out = String::new();
        if let Some(d) = run_git_diff(&canon_stack, &base, &[0]) {
            out.push_str(&d);
        }
        let cached = ["diff", "--cached", "--no-color", "--no-ext-diff"];
        if let Some(d) = run_git_diff(&canon_stack, &cached, &[0]) {
            out.push_str(&d);
        }
        return Ok(out);
    };
    let rel = resolve_diff_path(&canon_stack, user)?;
    let unstaged = ["diff", "--no-color", "--no-ext-diff", "--", rel.as_str()];
    if let Some(d) = run_git_diff(&canon_stack, &unstaged, &[0]) {
        return Ok(d);
    }
    let staged = [
        "diff",
        "--cached",
        "--no-color",
        "--no-ext-diff",
        "--",
        rel.as_str(),
    ];
    if let Some(d) = run_git_diff(&canon_stack, &staged, &[0]) {
        return Ok(d);
    }
    if canon_stack.join(&rel).is_file() {
        let untracked = [
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-index",
            "--",
            "/dev/null",
            rel.as_str(),
        ];
        // `--no-index` exits 1 when the files differ, which is the point here.
        if let Some(d) = run_git_diff(&canon_stack, &untracked, &[0, 1]) {
            return Ok(d);
        }
    }
    Ok(String::new())
}

fn probe_git_ahead_behind(stack_dir: &Path) -> (u32, u32) {
    let Some(git) = resolve_bin("git") else {
        return (0, 0);
    };
    let mut cmd = Command::new(git);
    unpoison_env(&mut cmd);
    cmd.arg("-C")
        .arg(stack_dir)
        .args(["rev-list", "--left-right", "--count", "HEAD...@{u}"]);
    let Ok((0, out, _)) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "git rev-list",
        "git rev-list probe timed out",
    ) else {
        return (0, 0);
    };
    let text = String::from_utf8_lossy(&out.bytes);
    let mut parts = text.split_whitespace();
    let ahead = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let behind = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (ahead, behind)
}

fn probe_gh_open_prs(stack_dir: &Path) -> Vec<RepoPrInfo> {
    let Some(gh) = resolve_bin("gh") else {
        return Vec::new();
    };
    let mut cmd = Command::new(gh);
    unpoison_env(&mut cmd);
    cmd.current_dir(stack_dir).args([
        "pr",
        "list",
        "--state",
        "open",
        "--limit",
        "10",
        "--json",
        "number,title,url,headRefName,state,isDraft,reviewDecision,mergeable,statusCheckRollup",
    ]);
    let Ok((0, out, _)) = run_with_timeout_hint(
        &mut cmd,
        PROBE_TIMEOUT,
        "gh pr list",
        "GitHub PR list probe timed out",
    ) else {
        return Vec::new();
    };
    let Ok(items) = serde_json::from_slice::<Vec<GhPrListItem>>(&out.bytes) else {
        return Vec::new();
    };
    items
        .into_iter()
        .map(|it| {
            let checks_state = summarize_checks(&it.status_check_rollup);
            RepoPrInfo {
                number: it.number,
                title: it.title,
                url: it.url,
                branch: it.head_ref_name,
                state: it.state,
                is_draft: it.is_draft,
                review_decision: it.review_decision.filter(|s| !s.trim().is_empty()),
                mergeable: it.mergeable.filter(|s| !s.trim().is_empty()),
                checks_state,
            }
        })
        .collect()
}

/// Live git + GitHub PR synchronization status for the active stack checkout.
pub fn repo_sync_status(stack_dir: Option<String>) -> Result<RepoSyncStatus, String> {
    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let default_branch =
        probe_local_default_branch(&canon_stack).unwrap_or_else(|| "main".to_string());
    let branch = probe_git_branch(&canon_stack).unwrap_or_else(|| default_branch.clone());
    let changed_files = probe_git_changed_files(&canon_stack);
    let dirty_count = changed_files.len();
    let (ahead, behind) = probe_git_ahead_behind(&canon_stack);
    let open_prs = probe_gh_open_prs(&canon_stack);
    let current_pr = open_prs.iter().find(|pr| pr.branch == branch).cloned();

    Ok(RepoSyncStatus {
        branch,
        default_branch,
        dirty_count,
        changed_files,
        ahead,
        behind,
        current_pr,
        open_prs,
    })
}

pub fn build_repo_publish_args(
    canon_stack: &Path,
    message: Option<&str>,
    body: Option<&str>,
    branch: Option<&str>,
    pr: bool,
    draft: bool,
) -> Result<Vec<String>, String> {
    let mut args = vec![
        "repo".to_string(),
        "publish".to_string(),
        "--stack".to_string(),
        canon_stack.display().to_string(),
    ];
    if let Some(m) = message.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--message".to_string());
        args.push(validate_cli_value(m, "message", true)?);
    }
    if let Some(b) = body.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--body".to_string());
        args.push(validate_pr_body(b)?);
    }
    if let Some(br) = branch.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--branch".to_string());
        args.push(validate_branch_name(br)?);
    }
    if pr {
        args.push("--pr".to_string());
    }
    if draft {
        args.push("--draft".to_string());
    }
    args.push("--json".to_string());
    Ok(args)
}

/// A PR description may span lines, but stays free of NUL / other control
/// characters and cannot masquerade as a flag.
pub fn validate_pr_body(value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty()
        || trimmed.len() > 16_384
        || trimmed.starts_with('-')
        || trimmed
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t' && c != '\r')
    {
        return Err("invalid body".to_string());
    }
    Ok(trimmed.replace("\r\n", "\n"))
}

/// Branch names: the safe subset of `git check-ref-format` (same rule as the
/// CLI's `validateBranchName`).
pub fn validate_branch_name(value: &str) -> Result<String, String> {
    let b = validate_cli_value(value, "branch", false)?;
    let ok = b.len() <= 200
        && b.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '/' | '-'))
        && !b.starts_with('/')
        && !b.starts_with('.')
        && !b.ends_with('/')
        && !b.ends_with('.')
        && !b.ends_with(".lock")
        && !b.contains("..")
        && !b.contains("//")
        && !b.contains("/.")
        && b != "HEAD";
    if ok {
        Ok(b)
    } else {
        Err("invalid branch".to_string())
    }
}

/// Commit and publish curated stack repo changes (direct push or streamlined PR).
/// Requires contribution access (`canPushDirect || canOpenPr`).
pub fn repo_publish(
    stack_dir: Option<String>,
    message: Option<String>,
    body: Option<String>,
    branch: Option<String>,
    pr: Option<bool>,
    draft: Option<bool>,
) -> Result<StackRunOutput, String> {
    let report = auth_status(stack_dir.clone())?;
    require_can_contribute(&report)?;

    let (canon_stack, _) = resolve_stack_dir(stack_dir.as_deref())?;
    let cli_args = build_repo_publish_args(
        &canon_stack,
        message.as_deref(),
        body.as_deref(),
        branch.as_deref(),
        pr.unwrap_or(false),
        draft.unwrap_or(false),
    )?;
    run_cli_command(&cli_args, &canon_stack, "repo publish")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn porcelain_paths_handle_renames_and_quotes() {
        let out = parse_porcelain_paths(
            " M catalog.json\n?? skills/new/SKILL.md\nR  a.md -> b.md\n?? \"with space.md\"\n\n",
        );
        assert_eq!(
            out,
            vec![
                "catalog.json",
                "skills/new/SKILL.md",
                "b.md",
                "with space.md"
            ]
        );
    }

    #[test]
    fn diff_path_is_confined_to_the_stack() {
        let dir = std::env::temp_dir().join(format!("stack-diff-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("skills")).unwrap();
        let root = dir.canonicalize().unwrap();
        assert_eq!(
            resolve_diff_path(&root, "skills/x/SKILL.md").unwrap(),
            "skills/x/SKILL.md"
        );
        assert_eq!(resolve_diff_path(&root, "a.md -> b.md").unwrap(), "b.md");
        assert!(resolve_diff_path(&root, "../etc/passwd").is_err());
        assert!(resolve_diff_path(&root, "/etc/passwd").is_err());
        assert!(resolve_diff_path(&root, "--output=x").is_err());
        assert!(resolve_diff_path(&root, ".git/config").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn publish_args_carry_body_and_branch() {
        let args = build_repo_publish_args(
            Path::new("/s"),
            Some("feat: x"),
            Some("Line one\nLine two"),
            Some("stack/alice/x"),
            true,
            true,
        )
        .unwrap();
        assert_eq!(
            args,
            vec![
                "repo",
                "publish",
                "--stack",
                "/s",
                "--message",
                "feat: x",
                "--body",
                "Line one\nLine two",
                "--branch",
                "stack/alice/x",
                "--pr",
                "--draft",
                "--json"
            ]
        );
        for bad in ["-x", "a..b", "a b", "x.lock", "a~1", "a:b", "HEAD"] {
            assert!(validate_branch_name(bad).is_err(), "{bad}");
        }
        assert!(validate_pr_body("--help").is_err());
        assert!(validate_pr_body("ok\0").is_err());
    }

    fn meta(
        perms: RepoPermissions,
        allow_forking: bool,
        archived: bool,
    ) -> GhRepoMeta {
        GhRepoMeta {
            default_branch: Some("main".to_string()),
            allow_forking,
            archived,
            permissions: Some(perms),
        }
    }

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

    fn admin_perms() -> RepoPermissions {
        RepoPermissions {
            admin: true,
            maintain: true,
            push: true,
            triage: true,
            pull: true,
        }
    }

    fn maintain_perms() -> RepoPermissions {
        RepoPermissions {
            maintain: true,
            push: true,
            pull: true,
            ..Default::default()
        }
    }

    fn push_perms() -> RepoPermissions {
        RepoPermissions {
            push: true,
            pull: true,
            ..Default::default()
        }
    }

    fn read_perms() -> RepoPermissions {
        RepoPermissions {
            pull: true,
            ..Default::default()
        }
    }

    fn pr_protection(approvals: u32, enforce_admins: bool) -> GhBranchProtection {
        GhBranchProtection {
            required_pull_request_reviews: Some(GhPrReviews {
                required_approving_review_count: approvals,
            }),
            enforce_admins: Some(GhEnforceAdmins {
                enabled: enforce_admins,
            }),
        }
    }

    /// Signed-in caller on a GitHub remote with a writable checkout.
    fn github(
        perms: RepoPermissions,
        protection: Option<&GhBranchProtection>,
        rules: Option<&[GhBranchRule]>,
        protected: Option<bool>,
    ) -> ResolvedAccess {
        resolve_github_access(
            true,
            true,
            Some(&meta(perms, true, false)),
            protection,
            rules,
            protected,
            None,
            true,
        )
    }

    #[test]
    fn parse_protected_flag_reads_jq_output() {
        assert_eq!(parse_protected_flag("true\n"), Some(true));
        assert_eq!(parse_protected_flag(" false "), Some(false));
        assert_eq!(parse_protected_flag(""), None);
        assert_eq!(parse_protected_flag("null"), None);
    }

    #[test]
    fn admin_access_follows_protection_and_enforce_admins() {
        // Unprotected main -> direct-push.
        let a = github(admin_perms(), None, None, Some(false));
        assert_eq!(a.role, "admin");
        assert_eq!(a.source, "github");
        assert_eq!(a.default_branch.as_deref(), Some("main"));
        assert!(!a.default_branch_protected);
        assert!(!a.requires_pull_request);
        assert!(a.can_push_direct && a.can_open_pr && a.can_merge && a.can_manage_settings);
        assert_eq!(a.recommended_workflow, "direct-push");
        assert_eq!(a.publish_mode, "push");

        // Protected, 1 approval, enforce_admins off -> may bypass, but PR recommended.
        let prot = pr_protection(1, false);
        let a = github(admin_perms(), Some(&prot), None, Some(true));
        assert!(a.default_branch_protected);
        assert!(a.requires_pull_request);
        assert_eq!(a.required_approvals, 1);
        assert!(!a.enforce_admins);
        assert!(a.can_push_direct && a.can_open_pr && a.can_merge && a.can_manage_settings);
        assert_eq!(a.recommended_workflow, "pull-request");
        assert_eq!(a.publish_mode, "pr");

        // enforce_admins on -> no direct push even for admins.
        let enforced = pr_protection(2, true);
        let a = github(admin_perms(), Some(&enforced), None, Some(true));
        assert!(!a.can_push_direct);
        assert_eq!(a.required_approvals, 2);
        assert_eq!(a.recommended_workflow, "pull-request");

        // Archived -> read-only even for admin.
        let a = resolve_github_access(
            true,
            true,
            Some(&meta(admin_perms(), true, true)),
            None,
            None,
            Some(false),
            None,
            true,
        );
        assert!(a.archived);
        assert!(!a.can_push_direct && !a.can_open_pr && !a.can_merge);
        assert!(a.can_manage_settings);
        assert_eq!(a.recommended_workflow, "read-only");
    }

    #[test]
    fn maintainer_and_contributor_on_protected_branches_never_get_direct_push() {
        // Maintainer with readable classic protection.
        let prot = pr_protection(1, false);
        let m = github(maintain_perms(), Some(&prot), None, Some(true));
        assert_eq!(m.role, "maintainer");
        assert!(!m.can_push_direct);
        assert!(m.can_open_pr && m.can_merge && m.can_manage_settings);
        assert_eq!(m.recommended_workflow, "pull-request");

        // Contributor: classic `/protection` is admin-only (None), rulesets
        // require a PR.
        let rules = vec![
            GhBranchRule {
                rule_type: "non_fast_forward".to_string(),
                parameters: None,
            },
            GhBranchRule {
                rule_type: "pull_request".to_string(),
                parameters: Some(GhBranchRuleParams {
                    required_approving_review_count: Some(1),
                }),
            },
        ];
        let c = github(push_perms(), None, Some(&rules), Some(true));
        assert_eq!(c.role, "contributor");
        assert!(c.default_branch_protected);
        assert!(c.requires_pull_request);
        assert_eq!(c.required_approvals, 1);
        assert!(!c.can_push_direct);
        assert!(c.can_open_pr);
        assert!(!c.can_merge);
        assert!(!c.can_manage_settings);
        assert_eq!(c.recommended_workflow, "pull-request");
        assert_eq!(c.publish_mode, "pr");

        // Contributor on classic protection they cannot read and no rulesets:
        // only `.protected == true` is visible, which must still block direct push.
        let c = github(push_perms(), None, Some(&[]), Some(true));
        assert!(c.default_branch_protected);
        assert!(!c.can_push_direct);
        assert_eq!(c.recommended_workflow, "pull-request");
        assert_eq!(c.publish_mode, "pr");

        // Same with the rulesets probe failing outright.
        let c = github(push_perms(), None, None, Some(true));
        assert!(!c.can_push_direct);
        assert_eq!(c.recommended_workflow, "pull-request");

        // Rulesets alone mark the branch protected even if `.protected` is
        // false or unreadable.
        let c = github(push_perms(), None, Some(&rules), None);
        assert!(c.default_branch_protected);
        assert!(!c.can_push_direct);

        // Unprotected branch everywhere -> contributor may push directly.
        let c = github(push_perms(), None, Some(&[]), Some(false));
        assert!(!c.default_branch_protected);
        assert!(c.can_push_direct);
        assert_eq!(c.recommended_workflow, "direct-push");
    }

    #[test]
    fn readers_get_fork_pr_or_read_only() {
        let r = github(read_perms(), None, None, Some(false));
        assert_eq!(r.role, "reader");
        assert!(!r.can_push_direct && !r.can_merge && !r.can_manage_settings);
        assert!(r.can_open_pr);
        assert_eq!(r.recommended_workflow, "fork-pr");
        assert_eq!(r.publish_mode, "pr");

        let r = resolve_github_access(
            true,
            true,
            Some(&meta(read_perms(), false, false)),
            None,
            None,
            Some(false),
            None,
            true,
        );
        assert_eq!(r.role, "reader");
        assert!(!r.can_push_direct && !r.can_open_pr);
        assert_eq!(r.recommended_workflow, "read-only");
    }

    #[test]
    fn local_only_checkouts_follow_the_write_bit() {
        let w = resolve_github_access(false, false, None, None, None, None, Some("main"), true);
        assert_eq!(w.role, "local-owner");
        assert_eq!(w.source, "local-owner");
        assert_eq!(w.default_branch.as_deref(), Some("main"));
        assert!(w.can_push_direct && w.can_merge && w.can_manage_settings);
        assert!(!w.can_open_pr);
        assert_eq!(w.recommended_workflow, "direct-push");
        assert_eq!(w.publish_mode, "push");

        // Signed in or not makes no difference without a GitHub remote.
        let w = resolve_github_access(false, true, None, None, None, None, Some("main"), true);
        assert_eq!(w.role, "local-owner");

        let ro = resolve_github_access(false, false, None, None, None, None, Some("main"), false);
        assert_eq!(ro.role, "reader");
        assert_eq!(ro.source, "offline");
        assert!(!ro.can_push_direct && !ro.can_open_pr);
        assert_eq!(ro.recommended_workflow, "read-only");
    }

    #[test]
    fn unverified_github_remotes_are_read_only() {
        // No `gh` auth on a writable GitHub clone: never local-owner/direct-push.
        let a = resolve_github_access(true, false, None, None, None, None, Some("main"), true);
        assert_eq!(a.role, "reader");
        assert_eq!(a.source, "offline");
        assert_eq!(a.default_branch.as_deref(), Some("main"));
        assert!(!a.can_push_direct && !a.can_open_pr && !a.can_merge && !a.can_manage_settings);
        assert_eq!(a.recommended_workflow, "read-only");
        assert_eq!(a.publish_mode, "pr");

        // Signed in but the repo metadata probe failed (offline, or a repo
        // the caller cannot see): same read-only fallback.
        let b = resolve_github_access(true, true, None, None, None, None, Some("main"), true);
        assert_eq!(b, a);

        // Metadata without sign-in is ignored (cannot come from GitHub).
        let c = resolve_github_access(
            true,
            false,
            Some(&meta(admin_perms(), true, false)),
            None,
            None,
            Some(false),
            Some("main"),
            true,
        );
        assert_eq!(c, a);

        // And a read-only report is refused by the contribution gate with a
        // sign-in hint.
        let report = AuthReport {
            signed_in: false,
            login: None,
            name: None,
            avatar_url: None,
            role: a.role.to_string(),
            publish_mode: a.publish_mode.to_string(),
            source: a.source.to_string(),
            repo_slug: Some("org/stack".to_string()),
            default_branch: a.default_branch.clone(),
            default_branch_protected: a.default_branch_protected,
            requires_pull_request: a.requires_pull_request,
            required_approvals: a.required_approvals,
            enforce_admins: a.enforce_admins,
            allow_forking: a.allow_forking,
            archived: a.archived,
            can_push_direct: a.can_push_direct,
            can_open_pr: a.can_open_pr,
            can_merge: a.can_merge,
            can_manage_settings: a.can_manage_settings,
            recommended_workflow: a.recommended_workflow.to_string(),
        };
        let err = require_can_contribute(&report).unwrap_err();
        assert!(err.starts_with("Forbidden:"), "{err}");
        assert!(err.contains("gh auth login"), "{err}");
    }

    #[test]
    fn npx_fallback_is_pinned_to_a_major() {
        assert_eq!(STACK_CLI_NPX_SPEC, "@escacs/stack-cli@0");
    }

    #[cfg(debug_assertions)]
    #[test]
    fn dev_cli_script_comes_from_the_manifest_dir_only() {
        let expected = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("packages/cli/bin/stack.mjs");
        if let Some(found) = find_local_cli_script() {
            assert_eq!(found, expected);
        } else {
            assert!(!expected.is_file());
        }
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
