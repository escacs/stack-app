//! Remote projects: push stack entries to a project on another machine over
//! SSH, and list T3 Connect linked environments.
//!
//! Security contract:
//! - Never builds a local shell string. `ssh`, `t3` and `tailscale` are
//!   resolved from absolute `PATH` entries, then from a fixed list of
//!   standard bin folders (see [`fallback_bin_dirs`]) that GUI launches
//!   leave off `PATH`, and run with an explicit argv.
//! - The one string that does reach a shell is the remote command, and every
//!   user value in it goes through [`sh_quote`] after validation. Hosts are
//!   checked by [`validate_ssh_host`] (no leading `-`, whitespace, shell
//!   metacharacters or NUL) and passed after `--`, so they can never parse as
//!   ssh options. Project paths go through [`validate_remote_path`].
//! - The remote command always runs under `sh -c '<script>'`, so a fish or
//!   zsh login shell on the remote only ever sees one quoted word.
//! - `ssh` always runs with `BatchMode=yes` (never prompts, never reads a
//!   password), `ConnectTimeout=8` and `StrictHostKeyChecking=accept-new`,
//!   plus a hard wall-clock timeout (15s reads, 45s pushes).
//! - Nothing is persisted here: authentication is the user's own ssh agent
//!   and keys, and saved targets hold hosts and paths only.
//! - Pushed files are streamed as an in-process ustar archive (the same
//!   bytes `tar -cf -` writes) on ssh's stdin into
//!   `mkdir -p <dest> && tar -xf - -C <dest>`. Only regular files inside the
//!   confined entry folder are packed; symlinks are skipped, never followed.

use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use crate::branches::{parse_branch_refs, ProjectBranchesReport, REF_FORMAT};
use crate::config::RemoteTarget;
use crate::marketplace::{marketplace_install, validate_marketplace_source};
use crate::paths::confine_existing;
use crate::project::ProjectFile;
use crate::stack::{
    build_argv_with, find_binary_in, is_id, normalize_kind, resolve_stack_dir,
    run_with_timeout_hint, run_with_timeout_input, stack_run, unpoison_env,
    version_manager_bin_dirs, BuiltArgv, StackRunOutput,
};
use crate::t3::WorktreeInfo;

static SHADOW_SEQ: AtomicU64 = AtomicU64::new(0);
const REMOTE_FILE_READ_CAP: u64 = 256 * 1024;
const MAX_REMOTE_SCAN_RESULTS: usize = 100;
const REMOTE_CLI_MISSING_MARKER: &str = "__STACK_REMOTE_CLI_MISSING__";

const SSH_READ_TIMEOUT: Duration = Duration::from_secs(15);
const SSH_WRITE_TIMEOUT: Duration = Duration::from_secs(45);
const T3_LIST_TIMEOUT: Duration = Duration::from_secs(15);
const T3_LINK_TIMEOUT: Duration = Duration::from_secs(45);
const MAX_T3_URL_LEN: usize = 2048;
const MAX_PAIRING_CODE_LEN: usize = 64;
/// `--access` choices `t3 environment link` accepts.
pub const T3_ACCESS_MODES: [&str; 5] = [
    "read-only",
    "approval-required",
    "auto-accept-edits",
    "auto",
    "full-access",
];
const TAILSCALE_TIMEOUT: Duration = Duration::from_secs(3);
/// Caps on one pushed entry: keeps a mistaken push (a huge asset folder)
/// from streaming for minutes.
const MAX_PUSH_FILES: usize = 2000;
const MAX_PUSH_BYTES: u64 = 64 * 1024 * 1024;
const MAX_HOST_LEN: usize = 255;
const MAX_REMOTE_PATH_LEN: usize = 1024;

pub const KIND_SSH: &str = "ssh";
pub const KIND_T3: &str = "t3-connect";

// ---------------------------------------------------------------------------
// Report types
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct T3LinkedEnv {
    pub environment_id: String,
    pub name: String,
    pub url: Option<String>,
    pub reachable: bool,
    pub access: Option<String>,
}

/// A machine found on this computer that could become a remote host: a
/// concrete `Host` alias in `~/.ssh/config`, or an online Tailscale peer.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredHost {
    /// Display name: the ssh alias, or the Tailscale machine name.
    pub name: String,
    /// What to save as `RemoteTarget.host`: the ssh alias (so its config
    /// applies), or the peer's MagicDNS name / Tailscale IP.
    pub host: String,
    /// `"ssh-config"` or `"tailscale"`.
    pub source: String,
    /// `HostName` from ssh config (ssh-config only).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    /// Peer OS as Tailscale reports it (`linux`, `macOS`, ...).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os: Option<String>,
    /// Tailscale online flag (ssh-config hosts are not probed).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub online: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct T3EnvironmentsReport {
    pub t3_available: bool,
    pub environments: Vec<T3LinkedEnv>,
    pub error: Option<String>,
    /// SSH config hosts and online Tailscale peers, so the UI can offer
    /// one-click hosts even when T3 Connect has nothing linked.
    pub discovered_hosts: Vec<DiscoveredHost>,
    /// True when T3 Code Desktop's encrypted local `connection-catalog.json`
    /// exists (desktop client remotes aren't exported by `t3 environment list`).
    pub desktop_catalog_detected: bool,
    /// T3 Connect sign-in state from `t3 connect status --json`; `None` when
    /// `t3` is missing or the status call failed.
    pub connect: Option<T3ConnectState>,
}

/// The T3 Connect sign-in state Stack shows. Booleans and a status word
/// only: the account id, relay URL and anything credential-like are never
/// read into this struct.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct T3ConnectState {
    /// This machine's t3 is signed in to a T3 Connect account.
    pub authenticated: bool,
    /// This machine is linked to that account (reachable through the relay).
    pub linked: bool,
    /// The account revoked this machine's link.
    pub revoked: bool,
    /// `reachability.status` as t3 reports it (`reachable`, ...).
    pub reachability: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTestReport {
    /// SSH connected and the probe script ran.
    pub reachable: bool,
    pub path_exists: bool,
    pub has_stack_toml: bool,
    pub cli_available: bool,
    pub node_available: bool,
    pub node_version: Option<String>,
    /// `uname -sm` on the remote, when it answered.
    pub remote_os: Option<String>,
    pub latency_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatusReport {
    pub reachable: bool,
    pub path_exists: bool,
    pub has_stack_toml: bool,
    /// Entry ids imported in the remote project (`stack.toml` `[[imports]]`).
    pub imported: Vec<String>,
    pub cli_available: bool,
    /// `"stack-cli"`, `"stack.toml"` or `"none"`: where `imported` came from.
    pub source: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePushResult {
    pub ok: bool,
    pub entry_id: String,
    /// `<projectPath>/<dest>` on the remote.
    pub remote_path: String,
    pub files_transferred: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDiscoveredProject {
    pub path: String,
    pub name: String,
    pub has_lock: bool,
    pub markers: Vec<String>,
}

/// Host-level readiness probe for the guided remote connection wizard.
#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHostProbe {
    pub reachable: bool,
    pub latency_ms: u64,
    pub remote_os: Option<String>,
    pub git_available: bool,
    pub tar_available: bool,
    pub node_available: bool,
    pub node_version: Option<String>,
    pub npm_available: bool,
    pub cli_available: bool,
    pub cli_version: Option<String>,
    /// `"auth"`, `"hostkey"`, `"unreachable"`, or `"other"` when `reachable` is false.
    pub error_kind: Option<String>,
    pub error: Option<String>,
}

/// Outcome of one-click remote `stack-cli` installation over SSH.
#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSetupResult {
    pub ok: bool,
    pub cli_available: bool,
    pub cli_version: Option<String>,
    pub message: String,
}

// ---------------------------------------------------------------------------
// Validation and quoting
// ---------------------------------------------------------------------------

/// An SSH destination: a `~/.ssh/config` alias, `host`, `user@host`, an IPv4
/// address or a bracketed IPv6 one. Rejects anything that could parse as an
/// ssh option (leading `-`) or carry shell syntax.
pub fn validate_ssh_host(host: &str) -> Result<String, String> {
    let h = host.trim();
    if h.is_empty() {
        return Err("host cannot be empty".to_string());
    }
    if h.len() > MAX_HOST_LEN {
        return Err("host is too long".to_string());
    }
    if h.starts_with('-') {
        return Err("host cannot start with '-'".to_string());
    }
    if h.chars().any(|c| c.is_whitespace() || c == '\0') {
        return Err("host cannot contain whitespace".to_string());
    }
    let ok = h.bytes().all(|b| {
        b.is_ascii_alphanumeric()
            || matches!(b, b'.' | b'-' | b'_' | b'@' | b':' | b'[' | b']' | b'%')
    });
    if !ok {
        return Err(format!(
            "host '{h}' contains characters that are not allowed"
        ));
    }
    if h.matches('@').count() > 1 || h.starts_with('@') || h.ends_with('@') {
        return Err(format!("host '{h}' is not a valid user@host"));
    }
    if h.split_once('@')
        .is_some_and(|(_, host)| host.starts_with('-'))
    {
        return Err("host cannot start with '-'".to_string());
    }
    Ok(h.to_string())
}

/// A project folder on the remote: absolute (`/srv/app`), home-relative
/// (`~/code/app`) or relative to the login directory (`code/app`). Rejects
/// empty paths, NUL, newlines and backslashes (which a non-POSIX remote shell
/// could treat as escapes).
pub fn validate_remote_path(path: &str) -> Result<String, String> {
    let p = path.trim();
    if p.is_empty() {
        return Err("remote project path cannot be empty".to_string());
    }
    if p.len() > MAX_REMOTE_PATH_LEN {
        return Err("remote project path is too long".to_string());
    }
    if p.contains('\0') || p.contains('\n') || p.contains('\r') {
        return Err("remote project path contains a control character".to_string());
    }
    if p.contains('\\') {
        return Err("remote project path cannot contain a backslash".to_string());
    }
    if p.starts_with('-') {
        return Err("remote project path cannot start with '-'".to_string());
    }
    if p.starts_with('~') && p != "~" && !p.starts_with("~/") {
        return Err("only ~/ paths are supported (not ~user)".to_string());
    }
    // Drop trailing slashes, but `/` itself stays `/`.
    let trimmed = p.trim_end_matches('/');
    Ok(if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    })
}

/// POSIX single-quote `s` for `sh`: `'...'` with each `'` written as `'"'"'`.
pub fn sh_quote(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('\'');
    for c in s.chars() {
        if c == '\'' {
            out.push_str("'\"'\"'");
        } else {
            out.push(c);
        }
    }
    out.push('\'');
    out
}

/// The project path as a shell expression: `~` and `~/rest` become
/// `"$HOME"` and `"$HOME"/'rest'` (a quoted `~` would not expand); anything
/// else is single-quoted whole.
pub fn remote_path_expr(path: &str) -> String {
    if path == "~" {
        "\"$HOME\"".to_string()
    } else if let Some(rest) = path.strip_prefix("~/") {
        format!("\"$HOME\"/{}", sh_quote(rest))
    } else {
        sh_quote(path)
    }
}

/// A project-relative destination for pushed files: `/`-separated segments,
/// none empty, `.` or `..`, no absolute paths, conservative characters only.
pub fn validate_dest(dest: &str) -> Result<String, String> {
    let d = dest.trim().trim_end_matches('/');
    if d.is_empty() || d.len() > 400 {
        return Err("destination folder cannot be empty".to_string());
    }
    if d.starts_with('/') || d.starts_with('~') || d.starts_with('-') {
        return Err("destination must be relative to the remote project".to_string());
    }
    let ok_chars = d
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.' | b'@' | b'+'));
    if !ok_chars {
        return Err(format!(
            "destination '{d}' contains characters that are not allowed"
        ));
    }
    if d.split('/')
        .any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(format!("destination '{d}' is not a clean relative path"));
    }
    Ok(d.to_string())
}

/// Saved-target sanity shared by every command.
fn validate_target(t: &RemoteTarget) -> Result<(), String> {
    if t.kind != KIND_SSH && t.kind != KIND_T3 {
        return Err(format!(
            "unknown remote kind '{}' (expected ssh or t3-connect)",
            t.kind
        ));
    }
    if t.label.contains('\0') || t.label.contains('\n') || t.label.len() > 200 {
        return Err("invalid remote label".to_string());
    }
    if t.port == Some(0) {
        return Err("port must be between 1 and 65535".to_string());
    }
    if let Some(env) = t.environment_id.as_deref() {
        if !crate::t3::is_thread_id(env) {
            return Err("invalid T3 environment id".to_string());
        }
    }
    Ok(())
}

/// Validated `(host, project_path)` for a target that will use SSH.
fn ssh_parts(t: &RemoteTarget) -> Result<(String, String), String> {
    validate_target(t)?;
    let host = validate_ssh_host(&t.host)?;
    let path = validate_remote_path(&t.project_path)?;
    Ok((host, path))
}

/// True when a target has an SSH host to push through (every `ssh` target,
/// and a T3 Connect target that was paired with a host).
fn has_ssh_host(t: &RemoteTarget) -> bool {
    !t.host.trim().is_empty()
}

const T3_NEEDS_SSH: &str = "This T3 Connect environment has no SSH host yet. T3 Connect links agents, not file transfer: add the machine's SSH host (an alias from ~/.ssh/config or user@host) to this remote in Settings → Remote hosts, then push again.";

// ---------------------------------------------------------------------------
// Binaries and ssh
// ---------------------------------------------------------------------------

/// Standard bin folders a GUI launch (AppImage, deb, dmg) leaves off `PATH`:
/// per-user installers (`~/.local/bin`, `~/.bun/bin`), Node version managers
/// (`volta`, `asdf`, `mise`, `nvm`, `fnm`), and Homebrew / system folders.
/// Absolute paths only.
fn fallback_bin_dirs_with(
    home: Option<&Path>,
    nvm_dir: Option<&Path>,
    fnm_dir: Option<&Path>,
) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(h) = home.filter(|h| h.is_absolute()) {
        dirs.push(h.join(".local").join("bin"));
        dirs.push(h.join(".bun").join("bin"));
    }
    #[cfg(unix)]
    dirs.extend(version_manager_bin_dirs(home, nvm_dir, fnm_dir));
    #[cfg(not(unix))]
    let _ = (nvm_dir, fnm_dir);
    #[cfg(unix)]
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
        dirs.push(PathBuf::from(d));
    }
    dirs
}

pub fn fallback_bin_dirs(home: Option<&Path>) -> Vec<PathBuf> {
    fallback_bin_dirs_with(home, None, None)
}

/// `name` on `PATH`, else in [`fallback_bin_dirs`]. Pure of the process env.
pub fn resolve_bin_in(
    name: &str,
    path_var: Option<&std::ffi::OsStr>,
    appdir: &std::ffi::OsStr,
    home: Option<&Path>,
) -> Option<PathBuf> {
    resolve_bin_in_with(name, path_var, appdir, home, None, None)
}

fn resolve_bin_in_with(
    name: &str,
    path_var: Option<&std::ffi::OsStr>,
    appdir: &std::ffi::OsStr,
    home: Option<&Path>,
    nvm_dir: Option<&Path>,
    fnm_dir: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(found) = path_var.and_then(|p| find_binary_in(name, p, appdir)) {
        return Some(found);
    }
    let extra = std::env::join_paths(fallback_bin_dirs_with(home, nvm_dir, fnm_dir)).ok()?;
    find_binary_in(name, &extra, appdir)
}

/// Shared with `t3` and `branches`, which need the same GUI-launch lookup.
pub(crate) fn resolve_bin(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH");
    let appdir = std::env::var_os("APPDIR").unwrap_or_default();
    let nvm_dir = std::env::var_os("NVM_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    let fnm_dir = std::env::var_os("FNM_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    resolve_bin_in_with(
        name,
        path.as_deref(),
        &appdir,
        home_dir().as_deref(),
        nvm_dir.as_deref(),
        fnm_dir.as_deref(),
    )
}

/// The fixed ssh argv for `host`, ending with the one remote command word.
pub fn build_ssh_argv(host: &str, port: Option<u16>, remote_cmd: &str) -> Vec<String> {
    let mut argv: Vec<String> = vec![
        "-T".into(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ConnectTimeout=8".into(),
        "-o".into(),
        "StrictHostKeyChecking=accept-new".into(),
    ];
    if let Some(p) = port {
        argv.push("-p".into());
        argv.push(p.to_string());
    }
    argv.push("--".into());
    argv.push(host.to_string());
    argv.push(remote_cmd.to_string());
    argv
}

/// `sh -c '<script>'` (or `sh -lc` to pick up the login PATH, where tools
/// like `node` from nvm live) as one remote command word.
fn sh_wrap(script: &str, login: bool) -> String {
    format!(
        "sh {} {}",
        if login { "-lc" } else { "-c" },
        sh_quote(script)
    )
}

struct SshOut {
    code: i32,
    stdout: String,
    stderr: String,
}

struct SshBytesOut {
    code: i32,
    stdout: Vec<u8>,
    stderr: String,
}

fn run_ssh_bytes(
    host: &str,
    port: Option<u16>,
    remote_cmd: &str,
    stdin: Option<Vec<u8>>,
    timeout: Duration,
    what: &str,
) -> Result<SshBytesOut, String> {
    let ssh = resolve_bin("ssh").ok_or_else(|| {
        "ssh was not found on PATH. Install OpenSSH (ssh) to use remote projects.".to_string()
    })?;
    let mut cmd = Command::new(ssh);
    unpoison_env(&mut cmd);
    cmd.args(build_ssh_argv(host, port, remote_cmd));
    let (code, out, err) = run_with_timeout_input(
        &mut cmd,
        stdin,
        timeout,
        what,
        "Check the host is reachable and your SSH key is loaded (ssh-add).",
    )?;
    Ok(SshBytesOut {
        code,
        stdout: out.bytes,
        stderr: String::from_utf8_lossy(&err.bytes).into_owned(),
    })
}

fn run_ssh(
    host: &str,
    port: Option<u16>,
    remote_cmd: &str,
    stdin: Option<Vec<u8>>,
    timeout: Duration,
    what: &str,
) -> Result<SshOut, String> {
    let out = run_ssh_bytes(host, port, remote_cmd, stdin, timeout, what)?;
    Ok(SshOut {
        code: out.code,
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: out.stderr,
    })
}

/// One readable line from a failed ssh run. Exit 255 is ssh's own failure
/// (connect, auth, host key); anything else came from the remote script.
fn ssh_error(out: &SshOut, host: &str) -> String {
    let err = out
        .stderr
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("Warning: Permanently added"))
        .collect::<Vec<_>>()
        .join(" ");
    if out.code == 255 {
        let detail = if err.is_empty() {
            "connection failed".to_string()
        } else {
            err
        };
        if detail.contains("Permission denied") {
            return format!("{host}: {detail}. Load your key with ssh-add or add it to ~/.ssh/config; the app never asks for passwords.");
        }
        if detail.contains("Host key verification failed")
            || detail.contains("REMOTE HOST IDENTIFICATION HAS CHANGED")
        {
            return format!("{host}: host key mismatch. Verify the machine and fix ~/.ssh/known_hosts before retrying.");
        }
        return format!("{host}: {detail}");
    }
    if err.is_empty() {
        format!("remote command exited {}", out.code)
    } else {
        err
    }
}

/// `@@key=value` lines from a probe script (anything else, such as a login
/// banner from `~/.profile`, is ignored).
fn probe_value<'a>(stdout: &'a str, key: &str) -> Option<&'a str> {
    let prefix = format!("@@{key}=");
    stdout
        .lines()
        .find_map(|l| l.trim_end_matches('\r').strip_prefix(prefix.as_str()))
}

/// Text between `@@begin-<name>` and `@@end-<name>` marker lines.
fn probe_block(stdout: &str, name: &str) -> Option<String> {
    let begin = format!("@@begin-{name}");
    let end = format!("@@end-{name}");
    let mut inside = false;
    let mut lines: Vec<&str> = Vec::new();
    for line in stdout.lines() {
        let l = line.trim_end_matches('\r');
        if !inside {
            if l == begin {
                inside = true;
            }
        } else if l == end {
            return Some(lines.join("\n"));
        } else {
            lines.push(l);
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Parsers (pure, unit-tested)
// ---------------------------------------------------------------------------

/// Concrete `Host` aliases from an ssh config: patterns (`*`, `?`, `!`) are
/// skipped, `Host a b` yields both, keywords are case-insensitive and may use
/// `=`; order is kept and duplicates dropped.
pub fn parse_ssh_config_hosts(text: &str) -> Vec<String> {
    let mut hosts: Vec<String> = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, rest) = match line.find(|c: char| c.is_whitespace() || c == '=') {
            Some(i) => (&line[..i], &line[i..]),
            None => continue,
        };
        if !key.eq_ignore_ascii_case("host") {
            continue;
        }
        let rest = rest.trim_start().trim_start_matches('=').trim();
        let rest = rest.split('#').next().unwrap_or("");
        for alias in rest.split_whitespace() {
            let alias = alias.trim_matches('"');
            if alias.is_empty() || alias.contains(['*', '?', '!']) {
                continue;
            }
            if validate_ssh_host(alias).is_err() {
                continue;
            }
            if !hosts.iter().any(|h| h == alias) {
                hosts.push(alias.to_string());
            }
        }
    }
    hosts
}

/// One concrete `Host` alias with the first `HostName`, `User` and `Port`
/// that apply to it (ssh keeps the first value it sees).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SshConfigHost {
    pub alias: String,
    pub host_name: Option<String>,
    pub user: Option<String>,
    pub port: Option<u16>,
}

/// [`parse_ssh_config_hosts`] plus each alias's `HostName`/`User`/`Port`
/// from its own `Host` block. `Match` blocks end a `Host` block; wildcard
/// blocks are not merged in.
pub fn parse_ssh_config_entries(text: &str) -> Vec<SshConfigHost> {
    let mut out: Vec<SshConfigHost> = Vec::new();
    // Indices into `out` the current block applies to.
    let mut current: Vec<usize> = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, rest) = match line.find(|c: char| c.is_whitespace() || c == '=') {
            Some(i) => (&line[..i], &line[i..]),
            None => continue,
        };
        let value = rest.trim_start().trim_start_matches('=').trim();
        let value = value.split('#').next().unwrap_or("").trim();
        if key.eq_ignore_ascii_case("host") {
            current.clear();
            for alias in parse_ssh_config_hosts(&format!("Host {value}")) {
                let idx = match out.iter().position(|h| h.alias == alias) {
                    Some(i) => i,
                    None => {
                        out.push(SshConfigHost {
                            alias,
                            ..SshConfigHost::default()
                        });
                        out.len() - 1
                    }
                };
                current.push(idx);
            }
            continue;
        }
        if key.eq_ignore_ascii_case("match") {
            current.clear();
            continue;
        }
        let first = value.split_whitespace().next().unwrap_or("").trim_matches('"');
        if first.is_empty() {
            continue;
        }
        for &i in &current {
            let h = &mut out[i];
            if key.eq_ignore_ascii_case("hostname") {
                if h.host_name.is_none() && validate_ssh_host(first).is_ok() {
                    h.host_name = Some(first.to_string());
                }
            } else if key.eq_ignore_ascii_case("user") {
                if h.user.is_none() && validate_ssh_host(first).is_ok() && !first.contains('@') {
                    h.user = Some(first.to_string());
                }
            } else if key.eq_ignore_ascii_case("port") && h.port.is_none() {
                h.port = first.parse::<u16>().ok().filter(|p| *p != 0);
            }
        }
    }
    out
}

/// Online Tailscale peers from `tailscale status --json` (`Peer` map; the
/// machine itself is skipped). `host` is the MagicDNS name without its
/// trailing dot, else the first Tailscale IP; peers with neither are dropped.
pub fn parse_tailscale_peers(raw: &str) -> Vec<DiscoveredHost> {
    let Ok(val) = serde_json::from_str::<Value>(raw.trim()) else {
        return Vec::new();
    };
    let Some(peers) = val.get("Peer").and_then(Value::as_object) else {
        return Vec::new();
    };
    let mut out: Vec<DiscoveredHost> = Vec::new();
    for peer in peers.values() {
        if !peer.get("Online").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        let dns = first_str(peer, &["DNSName"]).map(|d| d.trim_end_matches('.').to_string());
        let ip = peer
            .get("TailscaleIPs")
            .and_then(Value::as_array)
            .and_then(|ips| ips.iter().filter_map(Value::as_str).find(|ip| !ip.contains(':')))
            .map(str::to_string);
        let Some(host) = dns
            .filter(|d| !d.is_empty() && validate_ssh_host(d).is_ok())
            .or(ip.filter(|i| validate_ssh_host(i).is_ok()))
        else {
            continue;
        };
        let name = first_str(peer, &["HostName"])
            .filter(|n| !n.contains(['\n', '\0']) && n.len() <= 200)
            .unwrap_or_else(|| host.split('.').next().unwrap_or(&host).to_string());
        if out.iter().any(|h| h.host == host) {
            continue;
        }
        out.push(DiscoveredHost {
            name,
            host,
            source: "tailscale".to_string(),
            host_name: None,
            user: None,
            port: None,
            os: first_str(peer, &["OS"]),
            online: Some(true),
        });
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

/// SSH config hosts first, then Tailscale peers that no ssh alias already
/// reaches (same alias, `HostName`, or MagicDNS short name).
pub fn merge_discovered_hosts(
    ssh: Vec<SshConfigHost>,
    tailscale: Vec<DiscoveredHost>,
) -> Vec<DiscoveredHost> {
    let mut out: Vec<DiscoveredHost> = ssh
        .into_iter()
        .map(|h| DiscoveredHost {
            name: h.alias.clone(),
            host: h.alias,
            source: "ssh-config".to_string(),
            host_name: h.host_name,
            user: h.user,
            port: h.port,
            os: None,
            online: None,
        })
        .collect();
    for peer in tailscale {
        let short = peer.host.split('.').next().unwrap_or(&peer.host).to_lowercase();
        let known = out.iter().any(|h| {
            let names = [Some(h.host.as_str()), h.host_name.as_deref()];
            names.iter().flatten().any(|n| {
                let n = n.to_lowercase();
                n == peer.host.to_lowercase() || n == short || n == peer.name.to_lowercase()
            })
        });
        if !known {
            out.push(peer);
        }
    }
    out
}

/// T3 Code data dirs under `home`: `.t3` and `.t3-*` folders holding
/// `userdata/server-runtime.json` (a server has run from them), sorted.
pub fn discover_t3_base_dirs(home: &Path) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(home) else {
        return Vec::new();
    };
    let mut dirs: Vec<PathBuf> = rd
        .filter_map(Result::ok)
        .filter(|e| {
            let n = e.file_name();
            let n = n.to_string_lossy();
            n == ".t3" || n.starts_with(".t3-")
        })
        .map(|e| e.path())
        .filter(|p| p.join("userdata").join("server-runtime.json").is_file())
        .collect();
    dirs.sort();
    dirs
}

/// True when T3 Code Desktop's encrypted local client catalog
/// (`userdata/connection-catalog.json`) exists under `t3_home` or any
/// `~/.t3` / `~/.t3-*` folder. Stack never attempts to read or decrypt it —
/// this only powers diagnostics when `t3 environment list` finds no server
/// environments.
pub fn has_t3_desktop_catalog(home: Option<&Path>, t3_home: Option<&Path>) -> bool {
    if let Some(h) = t3_home.filter(|p| p.is_absolute()) {
        if h.join("userdata").join("connection-catalog.json").is_file() {
            return true;
        }
    }
    let Some(home) = home.filter(|p| p.is_absolute()) else {
        return false;
    };
    let Ok(rd) = std::fs::read_dir(home) else {
        return false;
    };
    rd.filter_map(Result::ok).any(|e| {
        let n = e.file_name();
        let n = n.to_string_lossy();
        (n == ".t3" || n.starts_with(".t3-"))
            && e.path()
                .join("userdata")
                .join("connection-catalog.json")
                .is_file()
    })
}

/// Merge environment lists from several T3 homes: first sighting wins its
/// slot, `reachable` is true if any home reached it, missing details fill in.
pub fn merge_t3_environments(lists: Vec<Vec<T3LinkedEnv>>) -> Vec<T3LinkedEnv> {
    let mut out: Vec<T3LinkedEnv> = Vec::new();
    for env in lists.into_iter().flatten() {
        match out.iter_mut().find(|e| e.environment_id == env.environment_id) {
            Some(e) => {
                e.reachable |= env.reachable;
                if e.url.is_none() {
                    e.url = env.url;
                }
                if e.access.is_none() {
                    e.access = env.access;
                }
            }
            None => out.push(env),
        }
    }
    out
}

fn first_str(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|k| v.get(*k).and_then(Value::as_str))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Linked environments from `t3 environment list --json`. Accepts a bare
/// array or `{ environments: [...] }` and the common field spellings, so a
/// minor CLI shape change degrades to fewer details instead of an error.
pub fn parse_t3_environments_json(raw: &str) -> Result<Vec<T3LinkedEnv>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let val: Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("t3 environment list: bad JSON ({e})"))?;
    let list = match &val {
        Value::Array(a) => a.clone(),
        Value::Object(_) => ["environments", "items", "data"]
            .iter()
            .find_map(|k| val.get(*k).and_then(Value::as_array).cloned())
            .unwrap_or_default(),
        _ => return Err("t3 environment list: unexpected JSON".to_string()),
    };
    let mut out = Vec::new();
    for item in &list {
        let Some(id) = first_str(item, &["environmentId", "environment_id", "id"]) else {
            continue;
        };
        if !crate::t3::is_thread_id(&id) {
            continue;
        }
        let name = first_str(item, &["name", "label", "title", "displayName"])
            .unwrap_or_else(|| id.clone());
        let url = first_str(item, &["url", "baseUrl", "origin", "endpoint", "address"]);
        let reachable = ["reachable", "online", "answers", "connected", "ok"]
            .iter()
            .find_map(|k| item.get(*k).and_then(Value::as_bool))
            .unwrap_or_else(|| {
                first_str(item, &["status", "state"]).is_some_and(|s| {
                    matches!(
                        s.to_ascii_lowercase().as_str(),
                        "reachable" | "online" | "ok" | "connected" | "up" | "ready"
                    )
                })
            });
        let access = first_str(
            item,
            &["access", "accessMode", "access_mode", "role", "scope"],
        );
        out.push(T3LinkedEnv {
            environment_id: id,
            name,
            url,
            reachable,
            access,
        });
    }
    Ok(out)
}

/// Sign-in state from `t3 connect status --json`. Reads only the booleans
/// and `reachability.status`; every other field (account id, relay URL) is
/// ignored. Missing fields read as false; anything but a JSON object is
/// `None`.
pub fn parse_t3_connect_status(raw: &str) -> Option<T3ConnectState> {
    let val: Value = serde_json::from_str(raw.trim()).ok()?;
    if !val.is_object() {
        return None;
    }
    let flag = |k: &str| val.get(k).and_then(Value::as_bool).unwrap_or(false);
    let reachability = val
        .get("reachability")
        .and_then(|r| r.get("status"))
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 32
                && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        });
    Some(T3ConnectState {
        authenticated: flag("authenticated"),
        linked: flag("linked"),
        revoked: flag("revoked"),
        reachability,
    })
}

/// Best of several homes' states: signed in beats not, linked beats not,
/// reachable beats not.
pub fn better_connect_state(a: T3ConnectState, b: T3ConnectState) -> T3ConnectState {
    let rank = |s: &T3ConnectState| {
        (
            s.authenticated,
            s.linked && !s.revoked,
            s.reachability.as_deref() == Some("reachable"),
        )
    };
    if rank(&b) > rank(&a) {
        b
    } else {
        a
    }
}

/// True for hosts where plain `http://` stays on this machine or a private
/// network: loopback, RFC 1918, Tailscale's 100.64/10, `.local` and
/// `.ts.net` names.
fn is_private_http_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    if h == "localhost" || h == "[::1]" || h.ends_with(".local") || h.ends_with(".ts.net") {
        return true;
    }
    match h.parse::<std::net::Ipv4Addr>() {
        Ok(ip) => {
            let o = ip.octets();
            ip.is_loopback() || ip.is_private() || (o[0] == 100 && (64..128).contains(&o[1]))
        }
        Err(_) => false,
    }
}

/// The address `t3 environment link` gets: `https://host[:port][/path]`, or
/// `http://` for a loopback, LAN or Tailscale host. No whitespace, control
/// characters, user info or leading `-`.
pub fn validate_t3_link_url(url: &str) -> Result<String, String> {
    let url = url.trim();
    if url.is_empty() {
        return Err("Enter the machine's T3 address.".to_string());
    }
    if url.len() > MAX_T3_URL_LEN {
        return Err("That address is too long.".to_string());
    }
    if url.starts_with('-') || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("That address contains characters that are not allowed.".to_string());
    }
    let lower = url.to_ascii_lowercase();
    let (https, rest) = if lower.starts_with("https://") {
        (true, &url[8..])
    } else if lower.starts_with("http://") {
        (false, &url[7..])
    } else {
        return Err(
            "The address must start with https:// (or http:// on this machine or your LAN)."
                .to_string(),
        );
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return Err("Leave user names and passwords out of the address.".to_string());
    }
    let host = if authority.starts_with('[') {
        match authority.find(']') {
            Some(end) => &authority[..=end],
            None => return Err("That address has no valid host.".to_string()),
        }
    } else {
        authority.split(':').next().unwrap_or("")
    };
    let port = &authority[host.len()..];
    let host_ok = !host.is_empty()
        && !host.starts_with('-')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '[' | ']' | ':'));
    let port_ok =
        port.is_empty() || (port.starts_with(':') && port[1..].parse::<u16>().is_ok_and(|p| p > 0));
    if !host_ok || !port_ok {
        return Err("That address has no valid host.".to_string());
    }
    if !https && !is_private_http_host(host) {
        return Err("Use https:// for a machine outside this computer or your LAN.".to_string());
    }
    Ok(url.to_string())
}

/// A pairing code from `t3 pair`: letters, digits, `-` and `_`, at most 64
/// characters, never starting with `-`.
pub fn validate_pairing_code(code: &str) -> Result<String, String> {
    let code = code.trim();
    if code.is_empty()
        || code.len() > MAX_PAIRING_CODE_LEN
        || code.starts_with('-')
        || !code
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("The pairing code should be the letters and digits t3 pair printed.".to_string());
    }
    Ok(code.to_string())
}

/// One of [`T3_ACCESS_MODES`].
pub fn validate_t3_access(access: &str) -> Result<String, String> {
    let access = access.trim();
    T3_ACCESS_MODES
        .iter()
        .find(|m| **m == access)
        .map(|m| (*m).to_string())
        .ok_or_else(|| format!("Unknown access mode '{access}'."))
}

/// The argv after `t3` for one link. Inputs must already be validated, so
/// the URL never starts with `-` and stays a positional.
pub fn build_t3_link_argv(
    url: &str,
    pairing_code: Option<&str>,
    access: Option<&str>,
) -> Vec<String> {
    let mut argv = vec!["environment".to_string(), "link".to_string()];
    if let Some(code) = pairing_code {
        argv.push("--pairing-code".to_string());
        argv.push(code.to_string());
    }
    if let Some(access) = access {
        argv.push("--access".to_string());
        argv.push(access.to_string());
    }
    argv.push(url.to_string());
    argv
}

/// Entry ids from a `stack.toml`: every `id = "..."` inside `[[imports]]`.
pub fn parse_stack_toml_imports(text: &str) -> Vec<String> {
    let mut ids = Vec::new();
    let mut in_imports = false;
    for raw in text.lines() {
        let line = raw.trim();
        if line.starts_with('[') {
            in_imports = line == "[[imports]]";
            continue;
        }
        if !in_imports {
            continue;
        }
        let Some(rest) = line.strip_prefix("id") else {
            continue;
        };
        let rest = rest.trim_start();
        let Some(rest) = rest.strip_prefix('=') else {
            continue;
        };
        let v = rest.trim();
        let v = v.split(" #").next().unwrap_or(v).trim();
        let v = v.trim_matches(|c| c == '"' || c == '\'');
        if !v.is_empty() && !ids.iter().any(|i: &String| i == v) {
            ids.push(v.to_string());
        }
    }
    ids
}

/// Entry ids from `stack-cli status --json` (`rows[].id`).
pub fn parse_status_json_ids(raw: &str) -> Option<Vec<String>> {
    let val: Value = serde_json::from_str(raw.trim()).ok()?;
    let rows = val.get("rows")?.as_array()?;
    Some(
        rows.iter()
            .filter_map(|r| r.get("id").and_then(Value::as_str).map(str::to_string))
            .collect(),
    )
}

// ---------------------------------------------------------------------------
// Local entry files and the tar stream
// ---------------------------------------------------------------------------

/// Plural folder for a singular kind (`skill` → `skills`).
fn kind_dir(kind: &str) -> String {
    match kind {
        "library" => "libraries".to_string(),
        k => format!("{k}s"),
    }
}

/// Where `stack import` would put an entry (mirrors `defaultDestForEntry`
/// in the CLI's project.mjs), so a pushed entry lands where a local import
/// would.
pub fn default_dest(kind: &str, name: &str) -> String {
    match kind {
        "skill" => format!(".agents/skills/{name}"),
        "component" => format!("src/components/{name}"),
        "style" => format!("src/styles/{name}"),
        "worker" => format!(".agents/workers/{name}"),
        "template" => name.to_string(),
        "library" => format!("src/lib/{name}"),
        k => format!(".stack/{k}/{name}"),
    }
}

/// `(kind, name)` from `skill/foo` or `skills/foo`.
pub fn split_entry_id(entry_id: &str) -> Result<(&'static str, String), String> {
    let id = entry_id.trim();
    if !is_id(id) {
        return Err(format!("invalid entry id '{id}'"));
    }
    let (kind, name) = id
        .split_once('/')
        .ok_or_else(|| format!("entry id '{id}' needs a kind, like skill/{id}"))?;
    let kind = normalize_kind(kind).ok_or_else(|| format!("unknown entry kind '{kind}'"))?;
    Ok((kind, name.to_string()))
}

/// The entry folder inside the stack checkout: `catalog.json`'s `path` for
/// the id when present (nested components), else `<kinds>/<name>`. Always
/// confined to the checkout.
fn entry_dir(stack: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
    let id = format!("{kind}/{name}");
    let mut rel = format!("{}/{name}", kind_dir(kind));
    if let Ok(text) = std::fs::read_to_string(stack.join("catalog.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            let custom = v
                .get("entries")
                .and_then(Value::as_array)
                .and_then(|list| {
                    list.iter().find(|e| {
                        e.get("id")
                            .and_then(Value::as_str)
                            .is_some_and(|i| i == id || i == format!("{}/{name}", kind_dir(kind)))
                    })
                })
                .and_then(|e| e.get("path").and_then(Value::as_str))
                .filter(|p| is_id(p));
            if let Some(p) = custom {
                rel = p.to_string();
            }
        }
    }
    let dir = confine_existing(stack, &stack.join(&rel))
        .map_err(|_| format!("entry {id} was not found in the stack checkout"))?;
    if !dir.is_dir() {
        return Err(format!("entry {id} was not found in the stack checkout"));
    }
    Ok(dir)
}

#[derive(Debug)]
struct PackFile {
    rel: String,
    full: PathBuf,
    exec: bool,
    mtime: u64,
}

/// Regular files under `dir` (the CLI's `walkFiles` rules: skips `.git`,
/// `node_modules`, `.DS_Store`). Symlinks are skipped, never followed.
fn collect_files(dir: &Path) -> Result<Vec<PackFile>, String> {
    fn walk(
        base: &Path,
        dir: &Path,
        out: &mut Vec<PackFile>,
        total: &mut u64,
    ) -> Result<(), String> {
        let rd = std::fs::read_dir(dir).map_err(|e| format!("read {}: {e}", dir.display()))?;
        let mut items: Vec<_> = rd.filter_map(Result::ok).collect();
        items.sort_by_key(|e| e.file_name());
        for item in items {
            let name = item.file_name();
            let name_s = name.to_string_lossy();
            if name_s == ".git" || name_s == "node_modules" || name_s == ".DS_Store" {
                continue;
            }
            let ft = item
                .file_type()
                .map_err(|e| format!("stat {name_s}: {e}"))?;
            let path = item.path();
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                walk(base, &path, out, total)?;
            } else if ft.is_file() {
                let rel_path = path
                    .strip_prefix(base)
                    .map_err(|_| "entry file escaped its folder".to_string())?;
                let mut parts = Vec::new();
                for c in rel_path.components() {
                    let s = c
                        .as_os_str()
                        .to_str()
                        .ok_or_else(|| format!("file name is not UTF-8: {}", rel_path.display()))?;
                    parts.push(s.to_string());
                }
                let meta = item.metadata().map_err(|e| format!("stat {name_s}: {e}"))?;
                *total += meta.len();
                if out.len() + 1 > MAX_PUSH_FILES {
                    return Err(format!(
                        "entry has more than {MAX_PUSH_FILES} files; push it with git instead"
                    ));
                }
                if *total > MAX_PUSH_BYTES {
                    return Err(format!(
                        "entry is larger than {} MiB; push it with git instead",
                        MAX_PUSH_BYTES / (1024 * 1024)
                    ));
                }
                #[cfg(unix)]
                let exec = {
                    use std::os::unix::fs::PermissionsExt;
                    meta.permissions().mode() & 0o111 != 0
                };
                #[cfg(not(unix))]
                let exec = false;
                let mtime = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                out.push(PackFile {
                    rel: parts.join("/"),
                    full: path,
                    exec,
                    mtime,
                });
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    let mut total = 0u64;
    walk(dir, dir, &mut out, &mut total)?;
    Ok(out)
}

/// Write `value` as zero-padded octal into `field`, NUL-terminated.
fn put_octal(field: &mut [u8], value: u64) -> Result<(), String> {
    let width = field.len() - 1;
    let s = format!("{value:0width$o}");
    let bytes = s.as_bytes();
    if bytes.len() > width {
        return Err(format!(
            "tar octal field overflow ({value} > {width} octal digits)"
        ));
    }
    field[..width].copy_from_slice(bytes);
    field[width] = 0;
    Ok(())
}

/// Split a path for ustar's `prefix` (155) + `name` (100) fields.
fn ustar_split(path: &str) -> Option<(&str, &str)> {
    if path.len() <= 100 {
        return Some(("", path));
    }
    for (i, b) in path.bytes().enumerate() {
        if b == b'/' {
            let (prefix, name) = (&path[..i], &path[i + 1..]);
            if prefix.len() <= 155 && !name.is_empty() && name.len() <= 100 {
                return Some((prefix, name));
            }
        }
    }
    None
}

/// One ustar header block for a regular file.
pub fn ustar_header(path: &str, size: u64, mode: u32, mtime: u64) -> Result<[u8; 512], String> {
    if path.is_empty()
        || path.starts_with('/')
        || path.contains('\0')
        || path
            .split('/')
            .any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(format!("unsafe archive path: {path}"));
    }
    let (prefix, name) =
        ustar_split(path).ok_or_else(|| format!("path is too long to transfer: {path}"))?;
    let mut h = [0u8; 512];
    h[..name.len()].copy_from_slice(name.as_bytes());
    put_octal(&mut h[100..108], mode as u64)?;
    put_octal(&mut h[108..116], 0)?;
    put_octal(&mut h[116..124], 0)?;
    put_octal(&mut h[124..136], size)?;
    put_octal(&mut h[136..148], mtime)?;
    h[148..156].copy_from_slice(b"        ");
    h[156] = b'0';
    h[257..263].copy_from_slice(b"ustar\0");
    h[263..265].copy_from_slice(b"00");
    h[345..345 + prefix.len()].copy_from_slice(prefix.as_bytes());
    let sum: u32 = h.iter().map(|b| *b as u32).sum();
    let chk = format!("{sum:06o}\0 ");
    h[148..156].copy_from_slice(chk.as_bytes());
    Ok(h)
}

/// A ustar archive (what `tar -cf -` writes) of `files`, in memory.
fn build_tar(files: &[PackFile]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut total_bytes: u64 = 0;
    for f in files {
        let data = std::fs::read(&f.full).map_err(|e| format!("read {}: {e}", f.rel))?;
        total_bytes = total_bytes.saturating_add(data.len() as u64);
        if total_bytes > MAX_PUSH_BYTES {
            return Err(format!(
                "entry exceeds the {} MiB transfer limit",
                MAX_PUSH_BYTES / (1024 * 1024)
            ));
        }
        let mode = if f.exec { 0o755 } else { 0o644 };
        out.extend_from_slice(&ustar_header(&f.rel, data.len() as u64, mode, f.mtime)?);
        out.extend_from_slice(&data);
        let pad = (512 - data.len() % 512) % 512;
        out.resize(out.len() + pad, 0);
    }
    out.resize(out.len() + 1024, 0);
    Ok(out)
}

// ---------------------------------------------------------------------------
// Remote scripts
// ---------------------------------------------------------------------------

/// Probe for `remote_test`: path, stack.toml, stack-cli, node, uname.
pub fn build_test_script(project_path: &str) -> String {
    format!(
        "P={p}; \
         if [ -d \"$P\" ]; then echo @@path=1; else echo @@path=0; fi; \
         if [ -f \"$P/stack.toml\" ]; then echo @@toml=1; else echo @@toml=0; fi; \
         if command -v stack-cli >/dev/null 2>&1; then echo @@cli=1; else echo @@cli=0; fi; \
         if command -v node >/dev/null 2>&1; then echo \"@@node=$(node --version 2>/dev/null)\"; else echo @@node=; fi; \
         echo \"@@uname=$(uname -sm 2>/dev/null)\"",
        p = remote_path_expr(project_path)
    )
}

/// Probe for `remote_project_status`: the raw `stack.toml` and, when
/// `stack-cli` is on the remote PATH, its `status --json`.
pub fn build_status_script(project_path: &str) -> String {
    format!(
        "P={p}; \
         if [ -d \"$P\" ]; then echo @@path=1; else echo @@path=0; exit 0; fi; \
         if command -v stack-cli >/dev/null 2>&1; then echo @@cli=1; C=1; else echo @@cli=0; C=0; fi; \
         if [ -f \"$P/stack.toml\" ]; then echo @@toml=1; echo @@begin-toml; cat \"$P/stack.toml\"; echo; echo @@end-toml; \
         if [ \"$C\" = 1 ]; then echo @@begin-status; (cd \"$P\" && stack-cli status --json 2>/dev/null); echo; echo @@end-status; fi; \
         else echo @@toml=0; fi",
        p = remote_path_expr(project_path)
    )
}

/// Receiver for a push: the project must already exist; the destination is
/// created and the tar stream on stdin is unpacked into it.
pub fn build_push_script(project_path: &str, dest: &str) -> String {
    format!(
        "set -e; P={p}; \
         if [ ! -d \"$P\" ]; then echo \"stack-remote: project folder not found: $P\" >&2; exit 3; fi; \
         D=\"$P\"/{d}; mkdir -p \"$D\"; tar -xf - -C \"$D\"; echo \"@@dest=$D\"",
        p = remote_path_expr(project_path),
        d = sh_quote(dest)
    )
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// One `t3 environment list --json` run, with `--base-dir` when given.
/// `Ok(envs)` when it answered, `Err(detail)` when it failed.
fn probe_t3_environments(t3: &Path, base_dir: Option<&Path>) -> Result<Vec<T3LinkedEnv>, String> {
    let mut cmd = Command::new(t3);
    unpoison_env(&mut cmd);
    cmd.args(["environment", "list", "--json"]);
    if let Some(dir) = base_dir {
        cmd.arg("--base-dir").arg(dir);
    }
    match run_with_timeout_hint(
        &mut cmd,
        T3_LIST_TIMEOUT,
        "t3 environment list",
        "Make sure the T3 Code server is running.",
    ) {
        Ok((0, out, _)) => parse_t3_environments_json(&String::from_utf8_lossy(&out.bytes)),
        Ok((code, out, err)) => {
            let msg = String::from_utf8_lossy(&err.bytes).trim().to_string();
            let out_s = String::from_utf8_lossy(&out.bytes).trim().to_string();
            Err(if !msg.is_empty() {
                msg
            } else if !out_s.is_empty() {
                out_s
            } else {
                format!("t3 environment list exited {code}")
            })
        }
        Err(e) => Err(e),
    }
}

/// The T3 homes to ask: `T3CODE_HOME` when set, plus every discovered
/// `~/.t3` / `~/.t3-*` with a server runtime, deduplicated. Empty means
/// "ask t3 with its own default".
fn t3_base_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(h) = std::env::var_os("T3CODE_HOME").filter(|h| !h.is_empty()) {
        let p = PathBuf::from(h);
        if p.is_absolute() && p.is_dir() {
            dirs.push(p);
        }
    }
    if let Some(home) = home_dir() {
        dirs.extend(discover_t3_base_dirs(&home));
    }
    let mut seen: Vec<PathBuf> = Vec::new();
    dirs.retain(|d| {
        let key = d.canonicalize().unwrap_or_else(|_| d.clone());
        if seen.contains(&key) {
            false
        } else {
            seen.push(key);
            true
        }
    });
    dirs
}

/// Linked T3 Connect environments across every T3 home on this machine.
/// `(t3_available, environments, error)`: available when at least one home
/// answered; the error is the first failure when none did.
fn list_linked_t3_environments() -> (bool, Vec<T3LinkedEnv>, Option<String>) {
    let Some(t3) = resolve_bin("t3") else {
        return (false, Vec::new(), None);
    };
    let dirs = t3_base_dirs();
    let results: Vec<Result<Vec<T3LinkedEnv>, String>> = if dirs.is_empty() {
        vec![probe_t3_environments(&t3, None)]
    } else {
        std::thread::scope(|s| {
            let handles: Vec<_> = dirs
                .iter()
                .map(|d| {
                    let t3 = &t3;
                    s.spawn(move || probe_t3_environments(t3, Some(d)))
                })
                .collect();
            handles
                .into_iter()
                .map(|h| {
                    h.join()
                        .unwrap_or_else(|_| Err("t3 environment list failed".to_string()))
                })
                .collect()
        })
    };
    let mut lists = Vec::new();
    let mut first_err = None;
    for r in results {
        match r {
            Ok(list) => lists.push(list),
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(e);
                }
            }
        }
    }
    if lists.is_empty() {
        // An old t3 without `environment`, or no running daemon: treat as
        // "T3 Connect unavailable" rather than a hard error.
        return (false, Vec::new(), first_err);
    }
    (true, merge_t3_environments(lists), None)
}

/// One `t3 connect status --json` run, with `--base-dir` when given. Only
/// the parsed booleans leave this function; raw output is dropped.
fn probe_t3_connect_status(t3: &Path, base_dir: Option<&Path>) -> Option<T3ConnectState> {
    let mut cmd = Command::new(t3);
    unpoison_env(&mut cmd);
    cmd.args(["connect", "status", "--json"]);
    if let Some(dir) = base_dir {
        cmd.arg("--base-dir").arg(dir);
    }
    match run_with_timeout_hint(&mut cmd, T3_LIST_TIMEOUT, "t3 connect status", "") {
        Ok((0, out, _)) => parse_t3_connect_status(&String::from_utf8_lossy(&out.bytes)),
        _ => None,
    }
}

/// T3 Connect sign-in state, the best across every T3 home. `None` when
/// `t3` is missing or no home answered (an old t3 without `connect`).
fn t3_connect_state() -> Option<T3ConnectState> {
    let t3 = resolve_bin("t3")?;
    let dirs = t3_base_dirs();
    if dirs.is_empty() {
        return probe_t3_connect_status(&t3, None);
    }
    std::thread::scope(|s| {
        let handles: Vec<_> = dirs
            .iter()
            .map(|d| {
                let t3 = &t3;
                s.spawn(move || probe_t3_connect_status(t3, Some(d)))
            })
            .collect();
        handles
            .into_iter()
            .filter_map(|h| h.join().ok().flatten())
            .reduce(better_connect_state)
    })
}

/// Link another T3 environment to this machine's t3 with
/// `t3 environment link [--pairing-code c] [--access a] <url>`, then return
/// the refreshed list. The pairing code is a one-time code from `t3 pair`
/// on the other machine. It goes on argv because `t3 environment link` has
/// no stdin or file option for it; it is never logged and is scrubbed from
/// any error text t3 prints.
pub fn remote_link_t3_environment(
    url: String,
    pairing_code: Option<String>,
    access: Option<String>,
) -> Result<T3EnvironmentsReport, String> {
    let url = validate_t3_link_url(&url)?;
    let code = match pairing_code.as_deref().map(str::trim) {
        Some(c) if !c.is_empty() => Some(validate_pairing_code(c)?),
        _ => None,
    };
    let access = match access.as_deref().map(str::trim) {
        Some(a) if !a.is_empty() => Some(validate_t3_access(a)?),
        _ => None,
    };
    let t3 = resolve_bin("t3").ok_or_else(|| {
        "t3 was not found. Install T3 Code's CLI, then try again.".to_string()
    })?;
    let mut cmd = Command::new(&t3);
    unpoison_env(&mut cmd);
    cmd.args(build_t3_link_argv(&url, code.as_deref(), access.as_deref()));
    let scrub = |text: &str| -> String {
        let text = text.trim();
        match code.as_deref() {
            Some(c) => text.replace(c, "<pairing code>"),
            None => text.to_string(),
        }
    };
    match run_with_timeout_hint(
        &mut cmd,
        T3_LINK_TIMEOUT,
        "t3 environment link",
        "Check that the other machine's T3 Code server is running and the address is right.",
    ) {
        Ok((0, _, _)) => Ok(remote_list_t3_environments()),
        Ok((code_num, out, err)) => {
            let msg = scrub(&String::from_utf8_lossy(&err.bytes));
            let out_s = scrub(&String::from_utf8_lossy(&out.bytes));
            Err(if !msg.is_empty() {
                msg
            } else if !out_s.is_empty() {
                out_s
            } else {
                format!("t3 environment link exited {code_num}")
            })
        }
        Err(e) => Err(scrub(&e)),
    }
}

/// Online Tailscale peers; best-effort (no tailscale, logged out, slow
/// daemon: an empty list).
fn tailscale_peers() -> Vec<DiscoveredHost> {
    let bin = resolve_bin("tailscale").or_else(|| {
        #[cfg(target_os = "macos")]
        {
            let app_cli = PathBuf::from("/Applications/Tailscale.app/Contents/MacOS/Tailscale");
            if app_cli.is_file() {
                return Some(app_cli);
            }
        }
        None
    });
    let Some(bin) = bin else {
        return Vec::new();
    };
    let mut cmd = Command::new(bin);
    unpoison_env(&mut cmd);
    cmd.args(["status", "--json"]);
    match run_with_timeout_hint(&mut cmd, TAILSCALE_TIMEOUT, "tailscale status", "") {
        Ok((0, out, _)) => parse_tailscale_peers(&String::from_utf8_lossy(&out.bytes)),
        _ => Vec::new(),
    }
}

fn ssh_config_entries() -> Vec<SshConfigHost> {
    let Some(home) = home_dir() else {
        return Vec::new();
    };
    match std::fs::read_to_string(home.join(".ssh").join("config")) {
        Ok(text) => parse_ssh_config_entries(&text),
        Err(_) => Vec::new(),
    }
}

/// Linked T3 Connect environments plus hosts discovered on this machine
/// (`~/.ssh/config` aliases, online Tailscale peers). Never fails: a
/// missing `t3` is `t3Available: false`, discovery problems are empty lists.
pub fn remote_list_t3_environments() -> T3EnvironmentsReport {
    let (linked, peers, connect) = std::thread::scope(|s| {
        let peers = s.spawn(tailscale_peers);
        let connect = s.spawn(t3_connect_state);
        let linked = list_linked_t3_environments();
        (
            linked,
            peers.join().unwrap_or_default(),
            connect.join().ok().flatten(),
        )
    });
    let (t3_available, environments, error) = linked;
    let t3_home = std::env::var_os("T3CODE_HOME")
        .filter(|h| !h.is_empty())
        .map(PathBuf::from);
    let desktop_catalog_detected =
        has_t3_desktop_catalog(home_dir().as_deref(), t3_home.as_deref());
    T3EnvironmentsReport {
        t3_available,
        environments,
        error,
        discovered_hosts: merge_discovered_hosts(ssh_config_entries(), peers),
        desktop_catalog_detected,
        connect,
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
}

/// Concrete host aliases from `~/.ssh/config` (read-only; `Include`d files
/// are not followed). A missing file is an empty list.
pub fn remote_list_ssh_hosts() -> Vec<String> {
    let Some(home) = home_dir() else {
        return Vec::new();
    };
    match std::fs::read_to_string(home.join(".ssh").join("config")) {
        Ok(text) => parse_ssh_config_hosts(&text),
        Err(_) => Vec::new(),
    }
}

/// Reachability and readiness of a remote project.
pub fn remote_test(target: RemoteTarget) -> Result<RemoteTestReport, String> {
    validate_target(&target)?;
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        let (_, environments, list_error) = list_linked_t3_environments();
        let id = target.environment_id.as_deref().unwrap_or("");
        let env = environments.iter().find(|e| e.environment_id == id);
        return Ok(RemoteTestReport {
            reachable: env.is_some_and(|e| e.reachable),
            error: Some(match env {
                Some(_) => T3_NEEDS_SSH.to_string(),
                None => list_error.unwrap_or_else(|| {
                    "This T3 Connect environment is not linked here any more.".to_string()
                }),
            }),
            ..RemoteTestReport::default()
        });
    }
    let (host, path) = ssh_parts(&target)?;
    let started = Instant::now();
    let out = run_ssh(
        &host,
        target.port,
        &sh_wrap(&build_test_script(&path), true),
        None,
        SSH_READ_TIMEOUT,
        "ssh test",
    );
    let latency_ms = started.elapsed().as_millis() as u64;
    let out = match out {
        Ok(o) => o,
        Err(e) => {
            return Ok(RemoteTestReport {
                latency_ms,
                error: Some(e),
                ..RemoteTestReport::default()
            })
        }
    };
    if out.code != 0 || probe_value(&out.stdout, "path").is_none() {
        return Ok(RemoteTestReport {
            latency_ms,
            error: Some(ssh_error(&out, &host)),
            ..RemoteTestReport::default()
        });
    }
    let flag = |k: &str| probe_value(&out.stdout, k) == Some("1");
    let node_version = probe_value(&out.stdout, "node")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let path_exists = flag("path");
    Ok(RemoteTestReport {
        reachable: true,
        path_exists,
        has_stack_toml: flag("toml"),
        cli_available: flag("cli"),
        node_available: node_version.is_some(),
        node_version,
        remote_os: probe_value(&out.stdout, "uname")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        latency_ms,
        error: if path_exists {
            None
        } else {
            Some(format!("{path} does not exist on {host}"))
        },
    })
}

/// What the remote project has imported, from `stack-cli status --json`
/// when the CLI is there, else from its `stack.toml`.
pub fn remote_project_status(target: RemoteTarget) -> Result<RemoteStatusReport, String> {
    validate_target(&target)?;
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Ok(RemoteStatusReport {
            source: "none".to_string(),
            error: Some(T3_NEEDS_SSH.to_string()),
            ..RemoteStatusReport::default()
        });
    }
    let (host, path) = ssh_parts(&target)?;
    let out = match run_ssh(
        &host,
        target.port,
        &sh_wrap(&build_status_script(&path), true),
        None,
        SSH_READ_TIMEOUT,
        "ssh status",
    ) {
        Ok(o) => o,
        Err(e) => {
            return Ok(RemoteStatusReport {
                source: "none".to_string(),
                error: Some(e),
                ..RemoteStatusReport::default()
            })
        }
    };
    if out.code != 0 || probe_value(&out.stdout, "path").is_none() {
        return Ok(RemoteStatusReport {
            source: "none".to_string(),
            error: Some(ssh_error(&out, &host)),
            ..RemoteStatusReport::default()
        });
    }
    let path_exists = probe_value(&out.stdout, "path") == Some("1");
    let cli_available = probe_value(&out.stdout, "cli") == Some("1");
    let has_stack_toml = probe_value(&out.stdout, "toml") == Some("1");
    let from_cli = probe_block(&out.stdout, "status").and_then(|s| parse_status_json_ids(&s));
    let (imported, source) = match from_cli {
        Some(ids) => (ids, "stack-cli"),
        None => match probe_block(&out.stdout, "toml") {
            Some(t) => (parse_stack_toml_imports(&t), "stack.toml"),
            None => (Vec::new(), "none"),
        },
    };
    Ok(RemoteStatusReport {
        reachable: true,
        path_exists,
        has_stack_toml,
        imported,
        cli_available,
        source: source.to_string(),
        error: if path_exists {
            None
        } else {
            Some(format!("{path} does not exist on {host}"))
        },
    })
}

/// Copy one stack entry's files into a remote project over SSH. Works
/// without `stack-cli` or the stack checkout on the remote: only `sh`,
/// `mkdir` and `tar` are needed there.
pub fn remote_push_entry(
    stack_path_override: Option<String>,
    target: RemoteTarget,
    entry_id: String,
    dest_override: Option<String>,
) -> Result<RemotePushResult, String> {
    validate_target(&target)?;
    let (kind, name) = split_entry_id(&entry_id)?;
    let canonical_id = format!("{kind}/{name}");
    let dest = match dest_override
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
    {
        Some(d) => validate_dest(d)?,
        None => validate_dest(&default_dest(kind, &name))?,
    };
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Ok(RemotePushResult {
            ok: false,
            entry_id: canonical_id,
            remote_path: String::new(),
            files_transferred: 0,
            message: T3_NEEDS_SSH.to_string(),
        });
    }
    let (host, path) = ssh_parts(&target)?;

    let (stack, _) = resolve_stack_dir(stack_path_override.as_deref())?;
    let dir = entry_dir(&stack, kind, &name)?;
    let files = collect_files(&dir)?;
    if files.is_empty() {
        return Err(format!("entry {canonical_id} has no files to push"));
    }
    let tar = build_tar(&files)?;
    let count = files.len();

    let out = run_ssh(
        &host,
        target.port,
        &sh_wrap(&build_push_script(&path, &dest), false),
        Some(tar),
        SSH_WRITE_TIMEOUT,
        "ssh push",
    )?;
    let remote_path = if path == "/" {
        format!("/{dest}")
    } else {
        format!("{path}/{dest}")
    };
    if out.code != 0 {
        let message = if out.code == 3 {
            format!("{path} does not exist on {host}. Create the project folder first, or fix the path.")
        } else {
            ssh_error(&out, &host)
        };
        return Ok(RemotePushResult {
            ok: false,
            entry_id: canonical_id,
            remote_path,
            files_transferred: 0,
            message,
        });
    }
    let label = if target.label.trim().is_empty() {
        host.clone()
    } else {
        target.label.trim().to_string()
    };
    Ok(RemotePushResult {
        ok: true,
        entry_id: canonical_id,
        message: format!(
            "Pushed {count} file{} to {label}:{remote_path}",
            if count == 1 { "" } else { "s" }
        ),
        remote_path,
        files_transferred: count,
    })
}

// ---------------------------------------------------------------------------
// First-class remote projects: discovery, branches, file read, CLI & shadow run
// ---------------------------------------------------------------------------

/// Default scan roots checked on a remote machine (depth 1 only).
const REMOTE_SCAN_DEFAULTS: &[&str] = &["~/Projects", "~/dev", "~/code", "~"];

/// Build a shallow, read-only POSIX sh script that finds immediate project
/// folders under `roots` containing `.git`, `stack.toml`, or `stack.lock.json`.
pub fn build_scan_projects_script(roots: &[String]) -> String {
    let mut parts: Vec<String> = Vec::new();
    for r in roots {
        let expr = remote_path_expr(r);
        parts.push(format!(
            "R={expr}; if [ -d \"$R\" ]; then for d in \"$R\"/*; do [ -d \"$d\" ] || continue; b=$(basename \"$d\"); case \"$b\" in .*) continue;; esac; m=\"\"; [ -e \"$d/.git\" ] && m=\"$m,.git\"; [ -f \"$d/stack.toml\" ] && m=\"$m,stack.toml\"; [ -f \"$d/stack.lock.json\" ] && m=\"$m,stack.lock.json\"; [ -d \"$d/.agents/skills\" ] && m=\"$m,.agents/skills\"; [ -d \"$d/.claude/skills\" ] && m=\"$m,.claude/skills\"; [ -d \"$d/.stack\" ] && m=\"$m,.stack\"; case \"$m\" in *stack.toml*|*stack.lock.json*|*.git*) printf '%s\\t%s\\t%s\\n' \"$d\" \"$b\" \"${{m#,}}\";; esac; done; fi"
        ));
    }
    parts.join("; ")
}

/// Parse tab-separated `path\tname\tmarkers` lines from [`build_scan_projects_script`].
/// Deduplicates by path, sorts lock-holders first then alphabetically, and caps results.
pub fn parse_scan_projects_output(raw: &str) -> Vec<RemoteDiscoveredProject> {
    let mut seen = HashSet::new();
    let mut out: Vec<RemoteDiscoveredProject> = Vec::new();
    for line in raw.lines() {
        let mut cols = line.splitn(3, '\t');
        let Some(path) = cols.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(name) = cols.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let raw_markers = cols.next().unwrap_or("");
        if !seen.insert(path.to_string()) {
            continue;
        }
        let markers: Vec<String> = raw_markers
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();
        let has_lock = markers
            .iter()
            .any(|m| m == "stack.toml" || m == "stack.lock.json");
        out.push(RemoteDiscoveredProject {
            path: path.to_string(),
            name: name.to_string(),
            has_lock,
            markers,
        });
    }
    out.sort_by(|a, b| {
        b.has_lock
            .cmp(&a.has_lock)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.path.cmp(&b.path))
    });
    out.truncate(MAX_REMOTE_SCAN_RESULTS);
    out
}

/// Scan a remote host over SSH for project folders (`stack.toml` / `.git`).
pub fn remote_scan_projects(
    host: String,
    port: Option<u16>,
    roots: Option<Vec<String>>,
) -> Result<Vec<RemoteDiscoveredProject>, String> {
    let host = validate_ssh_host(&host)?;
    let clean_roots: Vec<String> = match roots {
        Some(list) if !list.is_empty() => {
            let mut v = Vec::new();
            for r in list.into_iter().take(8) {
                v.push(validate_remote_path(&r)?);
            }
            v
        }
        _ => REMOTE_SCAN_DEFAULTS.iter().map(|s| s.to_string()).collect(),
    };
    let script = build_scan_projects_script(&clean_roots);
    let out = run_ssh(
        &host,
        port,
        &sh_wrap(&script, false),
        None,
        SSH_READ_TIMEOUT,
        "ssh scan projects",
    )?;
    if out.code != 0 && out.stdout.trim().is_empty() {
        return Err(ssh_error(&out, &host));
    }
    Ok(parse_scan_projects_output(&out.stdout))
}

/// Read-only git branch & worktree probe script for a remote project.
pub fn build_remote_branches_script(project_path: &str) -> String {
    let p = remote_path_expr(project_path);
    let fmt = sh_quote(REF_FORMAT);
    format!(
        "P={p}; [ -d \"$P\" ] || exit 3; \
         git -C \"$P\" -c core.fsmonitor=false -c core.hooksPath=/dev/null rev-parse --is-inside-work-tree >/dev/null 2>&1 || {{ echo 'IS_GIT=0'; exit 0; }}; \
         echo 'IS_GIT=1'; \
         printf 'TOP=%s\\n' \"$(git -C \"$P\" -c core.fsmonitor=false -c core.hooksPath=/dev/null rev-parse --show-toplevel 2>/dev/null)\"; \
         if [ -n \"$(git -C \"$P\" -c core.fsmonitor=false -c core.hooksPath=/dev/null status --porcelain 2>/dev/null)\" ]; then echo 'DIRTY=1'; else echo 'DIRTY=0'; fi; \
         echo '---REFS---'; \
         git -C \"$P\" -c core.fsmonitor=false -c core.hooksPath=/dev/null for-each-ref --format={fmt} refs/heads refs/remotes 2>/dev/null; \
         echo '---END---'"
    )
}

pub fn parse_remote_branches_output(raw: &str, fallback_root: &str) -> ProjectBranchesReport {
    let mut is_git = false;
    let mut main_root = fallback_root.to_string();
    let mut dirty = false;
    let mut in_refs = false;
    let mut refs_buf = String::new();
    for line in raw.lines() {
        if line == "---REFS---" {
            in_refs = true;
            continue;
        }
        if line == "---END---" {
            in_refs = false;
            continue;
        }
        if in_refs {
            refs_buf.push_str(line);
            refs_buf.push('\n');
            continue;
        }
        if let Some(v) = line.strip_prefix("IS_GIT=") {
            is_git = v.trim() == "1";
        } else if let Some(v) = line.strip_prefix("TOP=") {
            if !v.trim().is_empty() {
                main_root = v.trim().to_string();
            }
        } else if let Some(v) = line.strip_prefix("DIRTY=") {
            dirty = v.trim() == "1";
        }
    }
    if !is_git {
        return ProjectBranchesReport {
            is_git: false,
            main_root: fallback_root.to_string(),
            current: None,
            branches: vec![],
            worktrees: vec![],
            dirty: false,
        };
    }
    let (current, branches) = parse_branch_refs(&refs_buf);
    let wt = WorktreeInfo {
        path: main_root.clone(),
        branch: current.clone(),
        detached: current.is_none(),
        is_main: true,
        is_t3: false,
        has_lock: true,
        is_current: true,
    };
    ProjectBranchesReport {
        is_git: true,
        main_root,
        current,
        branches,
        worktrees: vec![wt],
        dirty,
    }
}

/// Read-only git branches for a remote project over SSH.
pub fn remote_project_branches(target: RemoteTarget) -> Result<ProjectBranchesReport, String> {
    validate_target(&target)?;
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Ok(ProjectBranchesReport {
            is_git: false,
            main_root: target.project_path,
            current: None,
            branches: vec![],
            worktrees: vec![],
            dirty: false,
        });
    }
    let (host, path) = ssh_parts(&target)?;
    let out = run_ssh(
        &host,
        target.port,
        &sh_wrap(&build_remote_branches_script(&path), false),
        None,
        SSH_READ_TIMEOUT,
        "ssh branches",
    )?;
    if out.code != 0 {
        return Err(ssh_error(&out, &host));
    }
    Ok(parse_remote_branches_output(&out.stdout, &path))
}

/// Read one confined file inside a remote project (for missing-file checks and
/// Review changes diffs). Rejects symlinks and files over [`REMOTE_FILE_READ_CAP`].
pub fn remote_read_project_file(target: RemoteTarget, rel_path: String) -> Result<ProjectFile, String> {
    validate_target(&target)?;
    let clean = validate_dest(&rel_path)?;
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Err(T3_NEEDS_SSH.to_string());
    }
    let (host, path) = ssh_parts(&target)?;
    let p = remote_path_expr(&path);
    let rel = sh_quote(&clean);
    let script = format!(
        "P={p}; F=\"$P/\"{rel}; \
         if [ ! -e \"$F\" ] && [ ! -L \"$F\" ]; then exit 44; fi; \
         if [ -L \"$F\" ] || [ ! -f \"$F\" ]; then exit 45; fi; \
         SZ=$(wc -c < \"$F\" | tr -d ' '); \
         if [ \"$SZ\" -gt {REMOTE_FILE_READ_CAP} ]; then printf '%s' \"$SZ\"; exit 46; fi; \
         cat \"$F\""
    );
    let out = run_ssh_bytes(
        &host,
        target.port,
        &sh_wrap(&script, false),
        None,
        SSH_READ_TIMEOUT,
        "ssh read file",
    )?;
    match out.code {
        0 => {
            let size = out.stdout.len() as u64;
            if out.stdout.iter().take(4096).any(|b| *b == 0) {
                Ok(ProjectFile {
                    exists: true,
                    size,
                    binary: true,
                    truncated: false,
                    text: None,
                })
            } else {
                Ok(ProjectFile {
                    exists: true,
                    size,
                    binary: false,
                    truncated: false,
                    text: Some(String::from_utf8_lossy(&out.stdout).into_owned()),
                })
            }
        }
        44 => Ok(ProjectFile {
            exists: false,
            size: 0,
            binary: false,
            truncated: false,
            text: None,
        }),
        45 => Ok(ProjectFile {
            exists: true,
            size: 0,
            binary: true,
            truncated: false,
            text: None,
        }),
        46 => {
            let size = String::from_utf8_lossy(&out.stdout)
                .trim()
                .parse::<u64>()
                .unwrap_or(REMOTE_FILE_READ_CAP + 1);
            Ok(ProjectFile {
                exists: true,
                size,
                binary: false,
                truncated: true,
                text: None,
            })
        }
        _ => Err(ssh_error(
            &SshOut {
                code: out.code,
                stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
                stderr: out.stderr,
            },
            &host,
        )),
    }
}

/// Option A (default): build the remote shell script to run the allowlisted
/// `stack` CLI command directly on the remote machine.
pub(crate) fn build_remote_cli_script(project_path: &str, sub: &str, argv: &BuiltArgv) -> String {
    let p = remote_path_expr(project_path);
    let mut cmd_parts: Vec<String> = vec!["\"$CLI\"".to_string(), sh_quote(sub)];
    for f in &argv.flags {
        cmd_parts.push(sh_quote(f));
    }
    cmd_parts.push("--project".to_string());
    cmd_parts.push("\"$P\"".to_string());
    if !argv.positionals.is_empty() {
        cmd_parts.push("--".to_string());
        for pos in &argv.positionals {
            cmd_parts.push(sh_quote(pos));
        }
    }
    format!(
        "P={p}; [ -d \"$P\" ] || {{ echo 'Remote project folder does not exist' >&2; exit 3; }}; \
         CLI=''; \
         if command -v stack-cli >/dev/null 2>&1; then CLI=stack-cli; \
         elif command -v stack >/dev/null 2>&1; then CLI=stack; \
         else echo '{REMOTE_CLI_MISSING_MARKER}' >&2; exit 127; fi; \
         cd \"$P\" && {}",
        cmd_parts.join(" ")
    )
}

/// Extract `(id, path)` pairs from `[[imports]]` tables in `stack.toml` without
/// pulling in an external TOML crate.
fn parse_stack_toml_import_rows(text: &str) -> Vec<(Option<String>, Option<String>)> {
    let mut rows = Vec::new();
    let mut in_imports = false;
    let mut cur_id: Option<String> = None;
    let mut cur_path: Option<String> = None;

    let flush = |rows: &mut Vec<(Option<String>, Option<String>)>,
                 id: &mut Option<String>,
                 path: &mut Option<String>| {
        if id.is_some() || path.is_some() {
            rows.push((id.take(), path.take()));
        }
    };

    let parse_str_val = |raw: &str| -> Option<String> {
        let v = raw.trim();
        let v = v.split(" #").next().unwrap_or(v).trim();
        let v = v.trim_matches(|c| c == '"' || c == '\'');
        if v.is_empty() {
            None
        } else {
            Some(v.to_string())
        }
    };

    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') {
            if in_imports {
                flush(&mut rows, &mut cur_id, &mut cur_path);
            }
            in_imports = line == "[[imports]]";
            continue;
        }
        if !in_imports {
            continue;
        }
        let Some((k, rest)) = line.split_once('=') else {
            continue;
        };
        match k.trim() {
            "id" => cur_id = parse_str_val(rest),
            "path" | "to" => cur_path = parse_str_val(rest),
            _ => {}
        }
    }
    if in_imports {
        flush(&mut rows, &mut cur_id, &mut cur_path);
    }
    rows
}

/// Parse tracked relative destination paths from `stack.toml` and/or `stack.lock.json`,
/// strictly validated through [`validate_dest`].
pub fn collect_shadow_paths(
    stack_toml: Option<&str>,
    stack_lock_json: Option<&str>,
    extra_to: Option<&str>,
) -> Vec<String> {
    let mut set = BTreeSet::new();
    if let Some(t) = extra_to {
        if let Ok(clean) = validate_dest(t) {
            set.insert(clean);
        }
    }
    if let Some(toml_text) = stack_toml {
        for (id, path) in parse_stack_toml_import_rows(toml_text) {
            if let Some(p) = path {
                if let Ok(clean) = validate_dest(&p) {
                    set.insert(clean);
                }
            } else if let Some(id) = id {
                if let Ok((k, n)) = split_entry_id(&id) {
                    if let Ok(clean) = validate_dest(&default_dest(k, &n)) {
                        set.insert(clean);
                    }
                }
            }
        }
    }
    if let Some(lock_text) = stack_lock_json {
        if let Ok(val) = serde_json::from_str::<Value>(lock_text) {
            if let Some(arr) = val.get("imports").and_then(|v| v.as_array()) {
                for row in arr {
                    if let Some(p) = row.get("path").and_then(|v| v.as_str()) {
                        if let Ok(clean) = validate_dest(p) {
                            set.insert(clean);
                        }
                    }
                }
            }
        }
    }
    set.into_iter().collect()
}

/// Extract a ustar/GNU tar archive into `dest_root` with strict confinement:
/// rejects `..`, absolute paths, symlinks, hardlinks, and caps total files/bytes.
pub fn extract_tar_confined(tar: &[u8], dest_root: &Path) -> Result<usize, String> {
    let mut pos = 0usize;
    let mut files = 0usize;
    let mut total_bytes = 0u64;
    let mut long_name: Option<String> = None;

    while pos + 512 <= tar.len() {
        let hdr = &tar[pos..pos + 512];
        pos += 512;
        if hdr.iter().all(|&b| b == 0) {
            break;
        }
        let size_str = std::str::from_utf8(&hdr[124..136])
            .unwrap_or("")
            .trim_matches(|c: char| c == '\0' || c.is_ascii_whitespace());
        let size = if size_str.is_empty() {
            0u64
        } else {
            u64::from_str_radix(size_str, 8)
                .map_err(|_| "corrupt tar header size".to_string())?
        };
        let padded = ((size as usize) + 511) & !511;
        if pos + padded > tar.len() {
            return Err("truncated tar stream".to_string());
        }
        let body = &tar[pos..pos + (size as usize)];
        pos += padded;

        let typeflag = hdr[156];
        if typeflag == b'L' {
            // GNU longname extension: body holds the filename for the next entry.
            let s = String::from_utf8_lossy(body)
                .trim_end_matches('\0')
                .to_string();
            long_name = Some(s);
            continue;
        }
        if typeflag == b'x' || typeflag == b'g' {
            // PAX extended header: skip metadata payload.
            continue;
        }
        let raw_name = if let Some(ln) = long_name.take() {
            ln
        } else {
            let name_part = String::from_utf8_lossy(&hdr[0..100])
                .trim_end_matches('\0')
                .to_string();
            let prefix_part = String::from_utf8_lossy(&hdr[345..500])
                .trim_end_matches('\0')
                .to_string();
            if prefix_part.is_empty() {
                name_part
            } else {
                format!("{prefix_part}/{name_part}")
            }
        };
        let trimmed = raw_name.trim_start_matches("./").trim_end_matches('/');
        if trimmed.is_empty() || trimmed == "." {
            continue;
        }
        // Reject symlinks/hardlinks or unsafe paths outright.
        if typeflag == b'1' || typeflag == b'2' {
            continue;
        }
        let clean = validate_dest(trimmed)?;
        let out_path = dest_root.join(&clean);
        if typeflag == b'5' {
            std::fs::create_dir_all(&out_path).map_err(|e| format!("shadow mkdir: {e}"))?;
        } else if typeflag == b'0' || typeflag == 0 {
            files += 1;
            total_bytes = total_bytes.saturating_add(size);
            if files > MAX_PUSH_FILES || total_bytes > MAX_PUSH_BYTES {
                return Err("remote shadow payload exceeded safety cap".to_string());
            }
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("shadow mkdir: {e}"))?;
            }
            std::fs::write(&out_path, body).map_err(|e| format!("shadow write: {e}"))?;
        }
    }
    Ok(files)
}

struct TempShadowDir(PathBuf);
impl Drop for TempShadowDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn create_shadow_dir() -> Result<TempShadowDir, String> {
    let seq = SHADOW_SEQ.fetch_add(1, Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!("stack-shadow-{}-{seq}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("create shadow workspace: {e}"))?;
    Ok(TempShadowDir(dir))
}

fn collect_relative_files(root: &Path, rel_paths: &[String]) -> Result<Vec<PackFile>, String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut total = 0u64;
    for rel in rel_paths {
        let full = root.join(rel);
        if !full.exists() {
            continue;
        }
        if full.is_file() {
            if seen.insert(rel.clone()) {
                let meta = std::fs::metadata(&full).map_err(|e| format!("stat shadow {rel}: {e}"))?;
                total = total.saturating_add(meta.len());
                if out.len() >= MAX_PUSH_FILES || total > MAX_PUSH_BYTES {
                    return Err("shadow sync exceeded size cap".to_string());
                }
                #[cfg(unix)]
                let exec = {
                    use std::os::unix::fs::PermissionsExt;
                    meta.permissions().mode() & 0o111 != 0
                };
                #[cfg(not(unix))]
                let exec = false;
                let mtime = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                out.push(PackFile {
                    rel: rel.clone(),
                    full,
                    exec,
                    mtime,
                });
            }
        } else if full.is_dir() {
            let sub = collect_files(&full)?;
            for pf in sub {
                let joined = format!("{rel}/{}", pf.rel);
                if seen.insert(joined.clone()) {
                    let meta = std::fs::metadata(&pf.full).map_err(|e| format!("stat shadow {joined}: {e}"))?;
                    total = total.saturating_add(meta.len());
                    if out.len() >= MAX_PUSH_FILES || total > MAX_PUSH_BYTES {
                        return Err("shadow sync exceeded size cap".to_string());
                    }
                    out.push(PackFile {
                        rel: joined,
                        full: pf.full,
                        exec: pf.exec,
                        mtime: pf.mtime,
                    });
                }
            }
        }
    }
    Ok(out)
}

fn pull_remote_shadow(
    host: &str,
    port: Option<u16>,
    remote_path: &str,
    shadow_root: &Path,
    extra_to: Option<&str>,
) -> Result<(Vec<String>, HashSet<String>), String> {
    let p = remote_path_expr(remote_path);
    // Step 1: pull stack.toml, stack.lock.json, and .gitignore if present.
    let meta_script = format!(
        "P={p}; [ -d \"$P\" ] || exit 3; cd \"$P\" && \
         L=''; for f in stack.toml stack.lock.json .gitignore; do [ -f \"$f\" ] && L=\"$L $f\"; done; \
         if [ -n \"$L\" ]; then tar -cf - $L; fi"
    );
    let meta_out = run_ssh_bytes(
        host,
        port,
        &sh_wrap(&meta_script, false),
        None,
        SSH_READ_TIMEOUT,
        "ssh shadow pull metadata",
    )?;
    if meta_out.code == 3 {
        return Err(format!("{remote_path} does not exist on {host}."));
    }
    if meta_out.code != 0 {
        return Err(ssh_error(
            &SshOut {
                code: meta_out.code,
                stdout: String::new(),
                stderr: meta_out.stderr,
            },
            host,
        ));
    }
    if !meta_out.stdout.is_empty() {
        extract_tar_confined(&meta_out.stdout, shadow_root)?;
    }
    let toml_text = std::fs::read_to_string(shadow_root.join("stack.toml")).ok();
    let lock_text = std::fs::read_to_string(shadow_root.join("stack.lock.json")).ok();
    let tracked = collect_shadow_paths(toml_text.as_deref(), lock_text.as_deref(), extra_to);

    // Step 2: pull tracked destination folders/files over SSH as a tar stream.
    if !tracked.is_empty() {
        let quoted: Vec<String> = tracked.iter().map(|s| sh_quote(s)).collect();
        let pull_script = format!(
            "P={p}; cd \"$P\" && \
             set --; for f in {}; do [ -e \"$f\" ] && set -- \"$@\" \"$f\"; done; \
             if [ \"$#\" -gt 0 ]; then tar -cf - \"$@\"; fi",
            quoted.join(" ")
        );
        let files_out = run_ssh_bytes(
            host,
            port,
            &sh_wrap(&pull_script, false),
            None,
            SSH_WRITE_TIMEOUT,
            "ssh shadow pull files",
        )?;
        if files_out.code != 0 {
            return Err(ssh_error(
                &SshOut {
                    code: files_out.code,
                    stdout: String::new(),
                    stderr: files_out.stderr,
                },
                host,
            ));
        }
        if !files_out.stdout.is_empty() {
            extract_tar_confined(&files_out.stdout, shadow_root)?;
        }
    }
    let before_files: HashSet<String> = collect_relative_files(shadow_root, &tracked)?
        .into_iter()
        .map(|f| f.rel)
        .collect();
    Ok((tracked, before_files))
}

fn push_remote_shadow(
    host: &str,
    port: Option<u16>,
    remote_path: &str,
    shadow_root: &Path,
    old_tracked: &[String],
    before_files: &HashSet<String>,
    extra_to: Option<&str>,
) -> Result<(), String> {
    let toml_text = std::fs::read_to_string(shadow_root.join("stack.toml")).ok();
    let lock_text = std::fs::read_to_string(shadow_root.join("stack.lock.json")).ok();
    let mut all_paths: BTreeSet<String> = old_tracked.iter().cloned().collect();
    for p in collect_shadow_paths(toml_text.as_deref(), lock_text.as_deref(), extra_to) {
        all_paths.insert(p);
    }
    for meta in ["stack.toml", "stack.lock.json", ".gitignore"] {
        if shadow_root.join(meta).is_file() {
            all_paths.insert(meta.to_string());
        }
    }
    let path_vec: Vec<String> = all_paths.into_iter().collect();
    let after_files = collect_relative_files(shadow_root, &path_vec)?;
    let after_set: HashSet<String> = after_files.iter().map(|f| f.rel.clone()).collect();
    let removed: Vec<String> = before_files
        .iter()
        .filter(|f| !after_set.contains(*f))
        .cloned()
        .collect();

    let p = remote_path_expr(remote_path);
    if !after_files.is_empty() {
        let tar = build_tar(&after_files)?;
        let push_script = format!("P={p}; [ -d \"$P\" ] || exit 3; tar -xf - -C \"$P\"");
        let out = run_ssh(
            host,
            port,
            &sh_wrap(&push_script, false),
            Some(tar),
            SSH_WRITE_TIMEOUT,
            "ssh shadow push",
        )?;
        if out.code != 0 {
            return Err(ssh_error(&out, host));
        }
    }
    if !removed.is_empty() {
        let mut clean_rm = Vec::new();
        for f in &removed {
            if let Ok(c) = validate_dest(f) {
                clean_rm.push(sh_quote(&c));
            }
        }
        if !clean_rm.is_empty() {
            let rm_script = format!(
                "P={p}; cd \"$P\" && rm -f -- {}",
                clean_rm.join(" ")
            );
            let out = run_ssh(
                host,
                port,
                &sh_wrap(&rm_script, false),
                None,
                SSH_READ_TIMEOUT,
                "ssh shadow cleanup",
            )?;
            if out.code != 0 {
                return Err(ssh_error(&out, host));
            }
        }
    }
    Ok(())
}

fn is_mutating_remote_sub(sub: &str, args: &[String]) -> bool {
    let dry = args.iter().any(|a| a == "--dry-run");
    if dry {
        return false;
    }
    matches!(
        sub,
        "import" | "update" | "restore" | "sync" | "remove" | "gitignore" | "init" | "preset"
    )
}

fn extract_to_arg(args: &[String]) -> Option<String> {
    let mut i = 0;
    while i + 1 < args.len() {
        if args[i] == "--to" {
            return Some(args[i + 1].clone());
        }
        i += 1;
    }
    None
}

/// Run an allowlisted `stack` command against a remote project.
/// - `"cli"` (default): runs `stack` / `stack-cli` on the remote over SSH.
/// - `"shadow"` (experimental): pulls `stack.toml` + tracked entry files into a
///   temporary local shadow workspace, runs the local `stack` CLI, and streams
///   changes back over SSH via tar.
pub fn remote_stack_run(
    target: RemoteTarget,
    mode: Option<String>,
    subcommand: String,
    args: Option<Vec<String>>,
    stack_dir: Option<String>,
) -> Result<StackRunOutput, String> {
    validate_target(&target)?;
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Err(T3_NEEDS_SSH.to_string());
    }
    let (host, path) = ssh_parts(&target)?;
    let raw_args = args.unwrap_or_default();
    let argv = build_argv_with(&subcommand, &raw_args, validate_dest)?;

    if mode.as_deref() == Some("shadow") {
        let extra_to = extract_to_arg(&raw_args);
        let shadow = create_shadow_dir()?;
        let (tracked, before_files) =
            pull_remote_shadow(&host, target.port, &path, &shadow.0, extra_to.as_deref())?;
        let out = stack_run(
            subcommand.clone(),
            Some(raw_args.clone()),
            shadow.0.display().to_string(),
            stack_dir,
        )?;
        if out.code == 0 && is_mutating_remote_sub(&subcommand, &raw_args) {
            push_remote_shadow(
                &host,
                target.port,
                &path,
                &shadow.0,
                &tracked,
                &before_files,
                extra_to.as_deref(),
            )?;
        }
        return Ok(out);
    }

    // Default Option A: run `stack` CLI directly on the remote host over SSH.
    let script = build_remote_cli_script(&path, &subcommand, &argv);
    let timeout = if matches!(subcommand.as_str(), "status" | "list" | "show" | "search") {
        SSH_READ_TIMEOUT
    } else {
        SSH_WRITE_TIMEOUT
    };
    let out = run_ssh(
        &host,
        target.port,
        &sh_wrap(&script, true),
        None,
        timeout,
        "ssh stack",
    )?;
    if out.code == 127 || out.stderr.contains(REMOTE_CLI_MISSING_MARKER) {
        return Err(format!(
            "stack CLI was not found on {host}. Install it there (npm i -g @escacs/stack-cli), or enable Experimental agentless shadow mode in Settings → Integrations."
        ));
    }
    if out.code == 255 {
        return Err(ssh_error(&out, &host));
    }
    Ok(StackRunOutput {
        code: out.code,
        stdout: out.stdout,
        stderr: out.stderr,
        truncated: false,
    })
}

/// Install a marketplace entry into a remote project (Option A CLI default, Option B shadow experimental).
pub fn remote_marketplace_install(
    target: RemoteTarget,
    mode: Option<String>,
    source: String,
    to: Option<String>,
    dry_run: Option<bool>,
) -> Result<StackRunOutput, String> {
    validate_target(&target)?;
    let clean_source = validate_marketplace_source(&source)?;
    let clean_to = match to.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => Some(validate_dest(t)?),
        None => None,
    };
    if target.kind == KIND_T3 && !has_ssh_host(&target) {
        return Err(T3_NEEDS_SSH.to_string());
    }
    let (host, path) = ssh_parts(&target)?;

    if mode.as_deref() == Some("shadow") {
        let shadow = create_shadow_dir()?;
        let (tracked, before_files) =
            pull_remote_shadow(&host, target.port, &path, &shadow.0, clean_to.as_deref())?;
        let out = marketplace_install(
            clean_source,
            shadow.0.display().to_string(),
            clean_to.clone(),
            dry_run,
        )?;
        if out.code == 0 && !dry_run.unwrap_or(false) {
            push_remote_shadow(
                &host,
                target.port,
                &path,
                &shadow.0,
                &tracked,
                &before_files,
                clean_to.as_deref(),
            )?;
        }
        return Ok(out);
    }

    let p = remote_path_expr(&path);
    let mut parts = vec![
        "\"$CLI\"".to_string(),
        "marketplace".to_string(),
        "install".to_string(),
        sh_quote(&clean_source),
        "--project".to_string(),
        "\"$P\"".to_string(),
    ];
    if let Some(ref t) = clean_to {
        parts.push("--to".to_string());
        parts.push(sh_quote(t));
    }
    if dry_run.unwrap_or(false) {
        parts.push("--dry-run".to_string());
    }
    let script = format!(
        "P={p}; [ -d \"$P\" ] || {{ echo 'Remote project folder does not exist' >&2; exit 3; }}; \
         CLI=''; \
         if command -v stack-cli >/dev/null 2>&1; then CLI=stack-cli; \
         elif command -v stack >/dev/null 2>&1; then CLI=stack; \
         else echo '{REMOTE_CLI_MISSING_MARKER}' >&2; exit 127; fi; \
         cd \"$P\" && {}",
        parts.join(" ")
    );
    let out = run_ssh(
        &host,
        target.port,
        &sh_wrap(&script, true),
        None,
        SSH_WRITE_TIMEOUT,
        "ssh marketplace install",
    )?;
    if out.code == 127 || out.stderr.contains(REMOTE_CLI_MISSING_MARKER) {
        return Err(format!(
            "stack CLI was not found on {host}. Install it there (npm i -g @escacs/stack-cli), or enable Experimental agentless shadow mode in Settings → Integrations."
        ));
    }
    if out.code == 255 {
        return Err(ssh_error(&out, &host));
    }
    Ok(StackRunOutput {
        code: out.code,
        stdout: out.stdout,
        stderr: out.stderr,
        truncated: false,
    })
}

const SSH_SETUP_TIMEOUT: Duration = Duration::from_secs(90);

/// Classify a failed SSH probe stderr into a compact UI hint bucket.
pub fn classify_ssh_error(stderr: &str, exit_code: i32) -> &'static str {
    if exit_code != 255 {
        return "other";
    }
    if stderr.contains("Permission denied")
        || stderr.contains("Authentication failed")
        || stderr.contains("publickey")
    {
        return "auth";
    }
    if stderr.contains("Host key verification failed")
        || stderr.contains("REMOTE HOST IDENTIFICATION HAS CHANGED")
    {
        return "hostkey";
    }
    "unreachable"
}

/// Fixed read-only host readiness probe script (no user input interpolated).
pub fn build_host_probe_script() -> &'static str {
    "printf '@@ok=1\\n'; \
     printf '@@uname=%s\\n' \"$(uname -sm 2>/dev/null || true)\"; \
     if command -v git >/dev/null 2>&1; then printf '@@git=1\\n'; else printf '@@git=0\\n'; fi; \
     if command -v tar >/dev/null 2>&1; then printf '@@tar=1\\n'; else printf '@@tar=0\\n'; fi; \
     if command -v node >/dev/null 2>&1; then printf '@@node=%s\\n' \"$(node -v 2>/dev/null | head -n1)\"; else printf '@@node=\\n'; fi; \
     if command -v npm >/dev/null 2>&1; then printf '@@npm=1\\n'; else printf '@@npm=0\\n'; fi; \
     if command -v stack-cli >/dev/null 2>&1; then printf '@@cli=1\\n@@cliver=%s\\n' \"$(stack-cli --version 2>/dev/null | head -n1)\"; \
     elif command -v stack >/dev/null 2>&1; then printf '@@cli=1\\n@@cliver=%s\\n' \"$(stack --version 2>/dev/null | head -n1)\"; \
     else printf '@@cli=0\\n@@cliver=\\n'; fi"
}

/// Parse stdout of [`build_host_probe_script`] into a [`RemoteHostProbe`].
pub fn parse_host_probe_output(stdout: &str, latency_ms: u64) -> Option<RemoteHostProbe> {
    if probe_value(stdout, "ok") != Some("1") {
        return None;
    }
    let flag = |k: &str| probe_value(stdout, k) == Some("1");
    let clean = |k: &str| {
        probe_value(stdout, k)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    let node_version = clean("node");
    let cli_version = clean("cliver");
    Some(RemoteHostProbe {
        reachable: true,
        latency_ms,
        remote_os: clean("uname"),
        git_available: flag("git"),
        tar_available: flag("tar"),
        node_available: node_version.is_some(),
        node_version,
        npm_available: flag("npm"),
        cli_available: flag("cli"),
        cli_version,
        error_kind: None,
        error: None,
    })
}

/// Probe an SSH host's reachability and tooling (OS, git, tar, node, npm, stack-cli).
pub fn remote_probe_host(host: String, port: Option<u16>) -> Result<RemoteHostProbe, String> {
    let host = validate_ssh_host(&host)?;
    if port == Some(0) {
        return Err("port must be between 1 and 65535".to_string());
    }
    let started = Instant::now();
    let out = run_ssh(
        &host,
        port,
        &sh_wrap(build_host_probe_script(), true),
        None,
        SSH_READ_TIMEOUT,
        "ssh host probe",
    );
    let latency_ms = started.elapsed().as_millis() as u64;
    let out = match out {
        Ok(o) => o,
        Err(e) => {
            return Ok(RemoteHostProbe {
                latency_ms,
                error_kind: Some("unreachable".to_string()),
                error: Some(e),
                ..RemoteHostProbe::default()
            });
        }
    };
    if out.code != 0 {
        return Ok(RemoteHostProbe {
            latency_ms,
            error_kind: Some(classify_ssh_error(&out.stderr, out.code).to_string()),
            error: Some(ssh_error(&out, &host)),
            ..RemoteHostProbe::default()
        });
    }
    match parse_host_probe_output(&out.stdout, latency_ms) {
        Some(probe) => Ok(probe),
        None => Ok(RemoteHostProbe {
            latency_ms,
            error_kind: Some("other".to_string()),
            error: Some(ssh_error(&out, &host)),
            ..RemoteHostProbe::default()
        }),
    }
}

/// Fixed non-interactive remote `stack-cli` install script (no user input interpolated).
pub fn build_setup_cli_script() -> &'static str {
    "if ! command -v npm >/dev/null 2>&1; then \
       echo '@@err=npm was not found on this machine. Install Node.js 22+ first, or enable Experimental Shadow sync.' >&2; \
       exit 2; \
     fi; \
     npm install -g @escacs/stack-cli >/dev/null 2>&1 || { \
       echo '@@err=npm install -g @escacs/stack-cli failed. Check npm permissions or run it manually over SSH.' >&2; \
       exit 3; \
     }; \
     if command -v stack-cli >/dev/null 2>&1; then \
       printf '@@cli=1\\n@@cliver=%s\\n' \"$(stack-cli --version 2>/dev/null | head -n1)\"; \
     elif command -v stack >/dev/null 2>&1; then \
       printf '@@cli=1\\n@@cliver=%s\\n' \"$(stack --version 2>/dev/null | head -n1)\"; \
     else \
       echo '@@err=Installed @escacs/stack-cli, but stack-cli is not on PATH. Add your npm global bin folder to PATH.' >&2; \
       exit 4; \
     fi"
}

/// Install `@escacs/stack-cli` globally on a remote SSH host via npm.
pub fn remote_setup_cli(host: String, port: Option<u16>) -> Result<RemoteSetupResult, String> {
    let host = validate_ssh_host(&host)?;
    if port == Some(0) {
        return Err("port must be between 1 and 65535".to_string());
    }
    let out = run_ssh(
        &host,
        port,
        &sh_wrap(build_setup_cli_script(), true),
        None,
        SSH_SETUP_TIMEOUT,
        "ssh install stack-cli",
    )?;
    if out.code != 0 {
        let custom = out
            .stderr
            .lines()
            .find_map(|l| l.trim().strip_prefix("@@err="))
            .map(str::to_string);
        return Ok(RemoteSetupResult {
            ok: false,
            cli_available: false,
            cli_version: None,
            message: custom.unwrap_or_else(|| ssh_error(&out, &host)),
        });
    }
    let cli_available = probe_value(&out.stdout, "cli") == Some("1");
    let cli_version = probe_value(&out.stdout, "cliver")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Ok(RemoteSetupResult {
        ok: cli_available,
        cli_available,
        cli_version: cli_version.clone(),
        message: match cli_version {
            Some(v) => format!("Installed stack-cli ({v}) on {host}."),
            None if cli_available => format!("Installed stack-cli on {host}."),
            None => format!("stack-cli did not report ready on {host}."),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssh_host_validation() {
        for ok in [
            "devbox",
            "prod-vps",
            "me@example.com",
            "10.0.0.2",
            "[fe80::1%eth0]",
            "host_1.lan",
        ] {
            assert!(validate_ssh_host(ok).is_ok(), "{ok}");
        }
        assert_eq!(validate_ssh_host("  devbox ").unwrap(), "devbox");
        for bad in [
            "",
            "-oProxyCommand=sh",
            "-p",
            "host name",
            "host\tname",
            "a;b",
            "a|b",
            "a&b",
            "$(id)",
            "`id`",
            "a'b",
            "a\"b",
            "a\\b",
            "a>b",
            "a\0b",
            "a@b@c",
            "@host",
            "user@",
            "a*b",
        ] {
            assert!(
                validate_ssh_host(bad).is_err(),
                "{bad:?} should be rejected"
            );
        }
        assert!(validate_ssh_host(&"a".repeat(256)).is_err());
    }

    #[test]
    fn remote_path_validation() {
        assert_eq!(validate_remote_path("~/code/app").unwrap(), "~/code/app");
        assert_eq!(validate_remote_path("/srv/app/").unwrap(), "/srv/app");
        assert_eq!(validate_remote_path("/").unwrap(), "/");
        assert_eq!(validate_remote_path("code/my app").unwrap(), "code/my app");
        assert_eq!(validate_remote_path("~").unwrap(), "~");
        assert_eq!(validate_remote_path("/srv/it's").unwrap(), "/srv/it's");
        for bad in [
            "", "   ", "/a\0b", "/a\nb", "/a\rb", "C:\\x", "-rf", "~root/x",
        ] {
            assert!(
                validate_remote_path(bad).is_err(),
                "{bad:?} should be rejected"
            );
        }
    }

    #[test]
    fn sh_quote_escapes_single_quotes_and_metachars() {
        assert_eq!(sh_quote("plain"), "'plain'");
        assert_eq!(sh_quote(""), "''");
        assert_eq!(sh_quote("it's"), "'it'\"'\"'s'");
        assert_eq!(
            sh_quote("$(rm -rf /); `x` & | ;"),
            "'$(rm -rf /); `x` & | ;'"
        );
        assert_eq!(remote_path_expr("~"), "\"$HOME\"");
        assert_eq!(remote_path_expr("~/a b"), "\"$HOME\"/'a b'");
        assert_eq!(remote_path_expr("/srv/$x"), "'/srv/$x'");
    }

    #[test]
    fn sh_quote_round_trips_through_a_real_shell() {
        if !Path::new("/bin/sh").exists() {
            return;
        }
        for s in [
            "it's",
            "a b",
            "$(echo pwned)",
            "`id`",
            "x'\"'\"y",
            "semi;colon&amp|pipe",
            "*?[a]",
        ] {
            let out = Command::new("/bin/sh")
                .arg("-c")
                .arg(format!("printf %s {}", sh_quote(s)))
                .output()
                .unwrap();
            assert_eq!(String::from_utf8_lossy(&out.stdout), s);
        }
    }

    #[test]
    fn dest_validation() {
        assert_eq!(
            validate_dest(".agents/skills/foo/").unwrap(),
            ".agents/skills/foo"
        );
        assert!(validate_dest("src/components/ui/button").is_ok());
        for bad in [
            "", "/abs", "~/x", "../x", "a/../b", "a//b", "a/./b", "a b", "a;b", "-x",
        ] {
            assert!(validate_dest(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn entry_ids_split_and_default_dests() {
        assert_eq!(
            split_entry_id("skill/foo").unwrap(),
            ("skill", "foo".to_string())
        );
        assert_eq!(
            split_entry_id("skills/foo").unwrap(),
            ("skill", "foo".to_string())
        );
        assert_eq!(
            split_entry_id("libraries/ui").unwrap(),
            ("library", "ui".to_string())
        );
        assert!(split_entry_id("foo").is_err());
        assert!(split_entry_id("skill/../x").is_err());
        assert!(split_entry_id("bogus/x").is_err());
        assert!(split_entry_id("skill/a b").is_err());
        assert_eq!(default_dest("skill", "foo"), ".agents/skills/foo");
        assert_eq!(
            default_dest("component", "ui/button"),
            "src/components/ui/button"
        );
        assert_eq!(default_dest("style", "alabaster"), "src/styles/alabaster");
        assert_eq!(default_dest("template", "saas"), "saas");
        assert_eq!(kind_dir("library"), "libraries");
        assert_eq!(kind_dir("skill"), "skills");
    }

    #[test]
    fn ssh_config_hosts_are_concrete_aliases_only() {
        let cfg = "\
# comment
Host devbox
  HostName 10.0.0.2
  User me
Host *
  ServerAliveInterval 30
host prod-vps staging  # trailing comment
Host=bastion
Host *.internal !secret web?
Match host foo
HOST devbox
  Host \"quoted\"
Host bad;name
";
        assert_eq!(
            parse_ssh_config_hosts(cfg),
            vec!["devbox", "prod-vps", "staging", "bastion", "quoted"]
        );
        assert!(parse_ssh_config_hosts("").is_empty());
        assert!(parse_ssh_config_hosts("HostName x\nHostKeyAlias y").is_empty());
    }

    #[test]
    fn t3_connect_status_reads_only_state() {
        let raw = r#"{"desired":true,"authenticated":true,"linked":true,"revoked":false,
            "cloudUserId":"user_secret","relayUrl":"https://relay.t3.codes",
            "reachability":{"status":"Reachable","readyConnections":4}}"#;
        let st = parse_t3_connect_status(raw).unwrap();
        assert_eq!(
            st,
            T3ConnectState {
                authenticated: true,
                linked: true,
                revoked: false,
                reachability: Some("reachable".to_string()),
            }
        );
        let json = serde_json::to_string(&st).unwrap();
        assert!(!json.contains("user_secret") && !json.contains("relay"));

        // Missing fields read as false; odd status words are dropped.
        let st = parse_t3_connect_status(r#"{"reachability":{"status":"a b"}}"#).unwrap();
        assert_eq!(st, T3ConnectState::default());
        let st = parse_t3_connect_status(r#"{"authenticated":"yes","reachability":7}"#).unwrap();
        assert!(!st.authenticated && st.reachability.is_none());

        for bad in ["", "{oops", "[]", "42", "null"] {
            assert!(parse_t3_connect_status(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn t3_connect_state_prefers_signed_in_home() {
        let off = T3ConnectState::default();
        let signed = T3ConnectState { authenticated: true, ..Default::default() };
        let linked = T3ConnectState {
            authenticated: true,
            linked: true,
            reachability: Some("reachable".to_string()),
            ..Default::default()
        };
        assert_eq!(better_connect_state(off.clone(), signed.clone()), signed);
        assert_eq!(better_connect_state(linked.clone(), signed.clone()), linked);
        assert!(better_connect_state(signed, off).authenticated);
    }

    #[test]
    fn t3_link_url_validation() {
        for ok in [
            "https://mac-studio.tail0.ts.net:3773",
            "https://example.com",
            "https://example.com/path?x=1",
            "HTTPS://Example.com:443/",
            "http://localhost:3773",
            "http://127.0.0.1:3773",
            "http://[::1]:3773",
            "http://192.168.1.20:3773",
            "http://10.0.0.5",
            "http://100.101.102.103:3773",
            "http://gpu-box.tail0.ts.net:3773",
            "http://devbox.local:3773",
            "  https://example.com  ",
        ] {
            assert!(validate_t3_link_url(ok).is_ok(), "{ok}");
        }
        assert_eq!(
            validate_t3_link_url("  https://example.com ").unwrap(),
            "https://example.com"
        );
        let long = format!("https://example.com/{}", "a".repeat(MAX_T3_URL_LEN));
        for bad in [
            "",
            "example.com",
            "ftp://example.com",
            "--url=https://evil",
            "-https://example.com",
            "https://",
            "https://exa mple.com",
            "https://example.com/\n--access full-access",
            "https://user:pass@example.com",
            "https://example.com:0",
            "https://example.com:99999",
            "https://example.com:abc",
            "https://ex;ample.com",
            "https://-example.com",
            "http://example.com",
            "http://8.8.8.8:3773",
            "http://100.200.1.1",
            long.as_str(),
        ] {
            assert!(validate_t3_link_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn t3_pairing_code_and_access_validation() {
        for ok in ["ABCD-1234", "abc_def", "x", "  K7Q2  "] {
            assert!(validate_pairing_code(ok).is_ok(), "{ok}");
        }
        assert_eq!(validate_pairing_code(" K7Q2 ").unwrap(), "K7Q2");
        let long = "a".repeat(MAX_PAIRING_CODE_LEN + 1);
        for bad in ["", "-x", "--access", "ab cd", "ab;cd", "ab$cd", "é", long.as_str()] {
            assert!(validate_pairing_code(bad).is_err(), "{bad}");
        }
        for ok in T3_ACCESS_MODES {
            assert_eq!(validate_t3_access(ok).unwrap(), ok);
        }
        for bad in ["", "full", "FULL-ACCESS", "--help", "auto;rm"] {
            assert!(validate_t3_access(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn t3_link_argv_is_fixed() {
        assert_eq!(
            build_t3_link_argv("https://h:3773", None, None),
            vec!["environment", "link", "https://h:3773"]
        );
        assert_eq!(
            build_t3_link_argv("https://h", Some("K7Q2"), Some("approval-required")),
            vec![
                "environment",
                "link",
                "--pairing-code",
                "K7Q2",
                "--access",
                "approval-required",
                "https://h"
            ]
        );
    }

    #[test]
    fn t3_environments_parse_common_shapes() {
        assert!(parse_t3_environments_json("[]").unwrap().is_empty());
        assert!(parse_t3_environments_json("").unwrap().is_empty());
        let raw = r#"[
          {"environmentId":"env-1","name":"Mac Studio (office)","url":"https://mac.example","reachable":true,"access":"full"},
          {"id":"env-2","label":"prod-vps","status":"offline","accessMode":"read-only"},
          {"name":"no id, skipped"}
        ]"#;
        let envs = parse_t3_environments_json(raw).unwrap();
        assert_eq!(envs.len(), 2);
        assert_eq!(
            envs[0],
            T3LinkedEnv {
                environment_id: "env-1".into(),
                name: "Mac Studio (office)".into(),
                url: Some("https://mac.example".into()),
                reachable: true,
                access: Some("full".into()),
            }
        );
        assert_eq!(envs[1].environment_id, "env-2");
        assert_eq!(envs[1].name, "prod-vps");
        assert!(!envs[1].reachable);
        assert_eq!(envs[1].access.as_deref(), Some("read-only"));
        let wrapped = r#"{"environments":[{"environment_id":"e3","online":true}]}"#;
        let envs = parse_t3_environments_json(wrapped).unwrap();
        assert_eq!(envs[0].name, "e3");
        assert!(envs[0].reachable);
        assert!(parse_t3_environments_json("{oops").is_err());
        assert!(parse_t3_environments_json("42").is_err());
    }

    #[test]
    fn stack_toml_and_status_json_imports() {
        let toml = "\
[stack]
repo = \"me/stack\"

[[imports]]
id = \"skill/starter\"
path = \".agents/skills/starter\"

[[imports]]
id = 'style/alabaster' # note
files = [\"tokens.css\"]

[other]
id = \"ignored\"
";
        assert_eq!(
            parse_stack_toml_imports(toml),
            vec!["skill/starter", "style/alabaster"]
        );
        let status = r#"{"command":"status","rows":[{"id":"skills/a"},{"id":"styles/b"}]}"#;
        assert_eq!(
            parse_status_json_ids(status).unwrap(),
            vec!["skills/a", "styles/b"]
        );
        assert!(parse_status_json_ids("not json").is_none());
    }

    #[test]
    fn probe_markers_ignore_banners() {
        let out =
            "Welcome!\n@@path=1\r\n@@cli=0\n@@begin-toml\n[[imports]]\nid = \"x\"\n@@end-toml\n";
        assert_eq!(probe_value(out, "path"), Some("1"));
        assert_eq!(probe_value(out, "cli"), Some("0"));
        assert_eq!(probe_value(out, "node"), None);
        assert_eq!(probe_block(out, "toml").unwrap(), "[[imports]]\nid = \"x\"");
        assert!(probe_block(out, "status").is_none());
    }

    #[test]
    fn ssh_argv_is_fixed_and_host_follows_double_dash() {
        let argv = build_ssh_argv("devbox", Some(2222), "sh -c 'true'");
        assert_eq!(
            argv,
            vec![
                "-T",
                "-o",
                "BatchMode=yes",
                "-o",
                "ConnectTimeout=8",
                "-o",
                "StrictHostKeyChecking=accept-new",
                "-p",
                "2222",
                "--",
                "devbox",
                "sh -c 'true'"
            ]
        );
        assert!(!build_ssh_argv("h", None, "x").contains(&"-p".to_string()));
    }

    #[test]
    fn scripts_quote_every_user_value() {
        let s = build_push_script("~/it's here", ".agents/skills/foo");
        assert!(s.contains("P=\"$HOME\"/'it'\"'\"'s here';"), "{s}");
        assert!(s.contains("D=\"$P\"/'.agents/skills/foo'"), "{s}");
        assert!(s.contains("tar -xf - -C \"$D\""));
        let wrapped = sh_wrap(&s, false);
        assert!(wrapped.starts_with("sh -c '"));
        assert!(
            !wrapped.contains('\\'),
            "no backslashes for fish: {wrapped}"
        );
        assert!(build_test_script("/srv/app").contains("P='/srv/app';"));
        assert!(build_status_script("/srv/app").contains("stack-cli status --json"));
    }

    #[test]
    fn scripts_run_under_sh_against_a_local_folder() {
        if !Path::new("/bin/sh").exists() || resolve_bin("tar").is_none() {
            return;
        }
        let mut root = std::env::temp_dir();
        root.push(format!("stack-remote-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let proj = root.join("proj it's");
        std::fs::create_dir_all(&proj).unwrap();
        std::fs::write(proj.join("stack.toml"), "[[imports]]\nid = \"skill/a\"\n").unwrap();
        let src = root.join("entry");
        std::fs::create_dir_all(src.join("refs")).unwrap();
        std::fs::write(src.join("SKILL.md"), "# hi\n").unwrap();
        std::fs::write(src.join("refs/notes.md"), "x".repeat(1500)).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/passwd", src.join("leak")).unwrap();
        let files = collect_files(&src).unwrap();
        assert_eq!(
            files.iter().map(|f| f.rel.as_str()).collect::<Vec<_>>(),
            vec!["SKILL.md", "refs/notes.md"]
        );
        let tar = build_tar(&files).unwrap();
        assert_eq!(tar.len() % 512, 0);

        let p = proj.to_str().unwrap();
        let run = |script: String, stdin: Option<Vec<u8>>| {
            let mut cmd = Command::new("/bin/sh");
            cmd.arg("-c").arg(script);
            run_with_timeout_input(&mut cmd, stdin, Duration::from_secs(10), "sh", "").unwrap()
        };
        let (code, out, _) = run(build_push_script(p, ".agents/skills/a"), Some(tar));
        assert_eq!(code, 0);
        assert!(String::from_utf8_lossy(&out.bytes).contains("@@dest="));
        assert_eq!(
            std::fs::read_to_string(proj.join(".agents/skills/a/SKILL.md")).unwrap(),
            "# hi\n"
        );
        assert_eq!(
            std::fs::read_to_string(proj.join(".agents/skills/a/refs/notes.md"))
                .unwrap()
                .len(),
            1500
        );
        assert!(!proj.join(".agents/skills/a/leak").exists());

        let (code, out, _) = run(build_test_script(p), None);
        assert_eq!(code, 0);
        let s = String::from_utf8_lossy(&out.bytes).into_owned();
        assert_eq!(probe_value(&s, "path"), Some("1"));
        assert_eq!(probe_value(&s, "toml"), Some("1"));

        let (_, out, _) = run(build_status_script(p), None);
        let s = String::from_utf8_lossy(&out.bytes).into_owned();
        assert_eq!(
            parse_stack_toml_imports(&probe_block(&s, "toml").unwrap()),
            vec!["skill/a"]
        );

        let (code, _, _) = run(
            build_push_script(root.join("missing").to_str().unwrap(), "x"),
            Some(vec![0; 1024]),
        );
        assert_eq!(code, 3);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn ustar_headers_are_valid() {
        let h = ustar_header("SKILL.md", 5, 0o644, 0).unwrap();
        assert_eq!(&h[..8], b"SKILL.md");
        assert_eq!(&h[257..263], b"ustar\0");
        assert_eq!(&h[124..136], b"00000000005\0");
        let long = format!("{}/{}", "d".repeat(120), "f".repeat(50));
        let h = ustar_header(&long, 0, 0o644, 0).unwrap();
        assert_eq!(&h[345..465], "d".repeat(120).as_bytes());
        assert!(ustar_header(&"x".repeat(300), 0, 0o644, 0).is_err());
    }

    #[test]
    fn targets_are_validated() {
        let mut t = RemoteTarget {
            id: "r".into(),
            label: "devbox".into(),
            kind: KIND_SSH.into(),
            host: "devbox".into(),
            port: None,
            project_path: "~/app".into(),
            environment_id: None,
        };
        assert!(ssh_parts(&t).is_ok());
        t.kind = "ftp".into();
        assert!(validate_target(&t).is_err());
        t.kind = KIND_T3.into();
        t.host = String::new();
        assert!(!has_ssh_host(&t));
        t.port = Some(0);
        assert!(validate_target(&t).is_err());
        t.port = None;
        t.environment_id = Some("bad id".into());
        assert!(validate_target(&t).is_err());
        t.environment_id = Some("env-1".into());
        assert!(validate_target(&t).is_ok());
        let r = remote_push_entry(None, t, "skill/x".into(), None).unwrap();
        assert!(!r.ok);
        assert!(r.message.contains("SSH host"));
    }


    fn scratch(name: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("stack-app-remote-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[cfg(unix)]
    #[test]
    fn bin_lookup_falls_back_to_user_bin_dirs() {
        use std::os::unix::fs::PermissionsExt;
        let home = scratch("home");
        let bin = home.join(".local").join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        let t3 = bin.join("t3-fake-for-test");
        std::fs::write(&t3, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&t3, std::fs::Permissions::from_mode(0o755)).unwrap();
        let empty = std::ffi::OsStr::new("");
        // A GUI launch with a bare PATH still finds ~/.local/bin/<name>.
        let found = resolve_bin_in("t3-fake-for-test", Some(std::ffi::OsStr::new("/nonexistent")), empty, Some(&home));
        assert_eq!(found.as_deref(), Some(t3.as_path()));
        // No PATH at all is not a dead end either.
        assert_eq!(resolve_bin_in("t3-fake-for-test", None, empty, Some(&home)).as_deref(), Some(t3.as_path()));
        // A relative home is never used.
        assert!(resolve_bin_in("t3-fake-for-test", None, empty, Some(Path::new("rel"))).is_none());
        let dirs = fallback_bin_dirs(Some(&home));
        assert!(dirs.iter().all(|d| d.is_absolute()));
        assert!(dirs.contains(&home.join(".bun").join("bin")));
        assert!(dirs.contains(&PathBuf::from("/opt/homebrew/bin")));
        assert!(dirs.contains(&PathBuf::from("/usr/local/bin")));
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn ssh_config_entries_keep_first_hostname_user_port() {
        let text = "\
Host devbox dev2
  HostName 10.0.0.5
  User mel
  Port 2222
  HostName ignored.example
Host *.internal
  User nobody
Host prod-vps   # comment
  hostname=prod.example.com
Match host foo
  User leaked
Host bad;rm
Host devbox
  User other
";
        let hosts = parse_ssh_config_entries(text);
        let aliases: Vec<&str> = hosts.iter().map(|h| h.alias.as_str()).collect();
        assert_eq!(aliases, vec!["devbox", "dev2", "prod-vps"]);
        assert_eq!(hosts[0].host_name.as_deref(), Some("10.0.0.5"));
        assert_eq!(hosts[0].user.as_deref(), Some("mel"));
        assert_eq!(hosts[0].port, Some(2222));
        assert_eq!(hosts[1].user.as_deref(), Some("mel"));
        assert_eq!(hosts[2].host_name.as_deref(), Some("prod.example.com"));
        assert_eq!(hosts[2].user, None, "Match blocks do not leak into hosts");
    }

    #[test]
    fn tailscale_peers_are_online_only_and_merge_under_ssh_aliases() {
        let raw = r#"{
          "Self": { "HostName": "me", "DNSName": "me.tail.ts.net.", "Online": true },
          "Peer": {
            "a": { "HostName": "prod-vps", "DNSName": "prod-vps.tail.ts.net.", "OS": "linux", "Online": true, "TailscaleIPs": ["100.64.0.2"] },
            "b": { "HostName": "laptop", "DNSName": "laptop.tail.ts.net.", "OS": "macOS", "Online": false, "TailscaleIPs": ["100.64.0.3"] },
            "c": { "HostName": "gpu", "DNSName": "", "OS": "linux", "Online": true, "TailscaleIPs": ["fd7a::1", "100.64.0.4"] },
            "d": { "HostName": "evil", "DNSName": "-oProxy.ts.net.", "Online": true, "TailscaleIPs": [] }
          }
        }"#;
        let peers = parse_tailscale_peers(raw);
        let hosts: Vec<(&str, &str)> = peers.iter().map(|p| (p.name.as_str(), p.host.as_str())).collect();
        assert_eq!(hosts, vec![("gpu", "100.64.0.4"), ("prod-vps", "prod-vps.tail.ts.net")]);
        assert!(peers.iter().all(|p| p.source == "tailscale" && p.online == Some(true)));
        assert_eq!(peers[0].os.as_deref(), Some("linux"));
        assert!(parse_tailscale_peers("not json").is_empty());
        assert!(parse_tailscale_peers("{}").is_empty());

        let ssh = parse_ssh_config_entries("Host prod\n  HostName prod-vps\nHost devbox\n");
        let merged = merge_discovered_hosts(ssh, peers);
        let names: Vec<(&str, &str)> = merged.iter().map(|h| (h.name.as_str(), h.source.as_str())).collect();
        assert_eq!(
            names,
            vec![("prod", "ssh-config"), ("devbox", "ssh-config"), ("gpu", "tailscale")],
            "prod-vps is already reachable as the ssh alias prod"
        );
        let json = serde_json::to_value(&merged[0]).unwrap();
        assert_eq!(json["hostName"], "prod-vps");
        assert!(json.get("os").is_none() && json.get("online").is_none());
    }

    #[test]
    fn t3_base_dirs_need_a_server_runtime() {
        let home = scratch("t3homes");
        for d in [".t3", ".t3-2", ".t3-empty", ".t3x", "t3-3"] {
            std::fs::create_dir_all(home.join(d).join("userdata")).unwrap();
        }
        for d in [".t3-2", ".t3x", "t3-3"] {
            std::fs::write(home.join(d).join("userdata").join("server-runtime.json"), "{}").unwrap();
        }
        assert_eq!(discover_t3_base_dirs(&home), vec![home.join(".t3-2")]);
        std::fs::write(home.join(".t3").join("userdata").join("server-runtime.json"), "{}").unwrap();
        assert_eq!(discover_t3_base_dirs(&home), vec![home.join(".t3"), home.join(".t3-2")]);
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn t3_environments_merge_across_homes() {
        let env = |id: &str, reachable: bool, url: Option<&str>| T3LinkedEnv {
            environment_id: id.into(),
            name: id.into(),
            url: url.map(str::to_string),
            reachable,
            access: None,
        };
        let merged = merge_t3_environments(vec![
            vec![env("env-a", false, None), env("env-b", true, None)],
            vec![env("env-a", true, Some("https://a")), env("env-c", false, None)],
        ]);
        let ids: Vec<&str> = merged.iter().map(|e| e.environment_id.as_str()).collect();
        assert_eq!(ids, vec!["env-a", "env-b", "env-c"]);
        assert!(merged[0].reachable);
        assert_eq!(merged[0].url.as_deref(), Some("https://a"));
    }

    #[test]
    fn scan_projects_output_sorts_lock_holders_first_and_dedups() {
        let raw = "\
/home/dev/code/zeta\tzeta\t.git
/home/dev/code/alpha\talpha\t.git,stack.toml
/home/dev/code/alpha\talpha\t.git,stack.toml
/home/dev/code/beta\tbeta\t.git
";
        let got = parse_scan_projects_output(raw);
        assert_eq!(got.len(), 3);
        assert_eq!(got[0].name, "alpha");
        assert!(got[0].has_lock);
        assert_eq!(got[1].name, "beta");
        assert!(!got[1].has_lock);
        assert_eq!(got[2].name, "zeta");
    }

    #[test]
    fn remote_branches_output_parses_refs_and_non_git() {
        let non_git = parse_remote_branches_output("IS_GIT=0\n", "/srv/app");
        assert!(!non_git.is_git);
        assert!(non_git.branches.is_empty());

        let git_raw = "\
IS_GIT=1
TOP=/home/dev/code/folio
DIRTY=1
---REFS---
refs/heads/main\torigin/main\t*\t/home/dev/code/folio
refs/heads/feat/x\t\t \t
---END---
";
        let rep = parse_remote_branches_output(git_raw, "~/code/folio");
        assert!(rep.is_git);
        assert!(rep.dirty);
        assert_eq!(rep.main_root, "/home/dev/code/folio");
        assert_eq!(rep.current.as_deref(), Some("main"));
        assert_eq!(rep.branches.len(), 2);
    }

    #[test]
    fn remote_cli_script_quotes_subcommand_and_args_safely() {
        let argv = build_argv_with(
            "import",
            &["skills/file-pr".into(), "--to".into(), ".agents/skills/file-pr".into(), "--json".into()],
            validate_dest,
        )
        .unwrap();
        let script = build_remote_cli_script("~/code/folio", "import", &argv);
        assert!(script.contains("'$HOME'/code/folio") || script.contains("\"$HOME\"/'code/folio'"));
        assert!(script.contains("'import'"));
        assert!(script.contains("'--to' '.agents/skills/file-pr'"));
        assert!(script.contains("--project \"$P\" -- 'skills/file-pr'"));
    }

    #[test]
    fn shadow_paths_confine_destinations_and_reject_traversal() {
        let toml = r#"
[[imports]]
id = "skills/file-pr"
path = ".agents/skills/file-pr"

[[imports]]
id = "skills/bad"
path = "../../etc/passwd"
"#;
        let paths = collect_shadow_paths(Some(toml), None, Some(".agents/skills/extra"));
        assert_eq!(
            paths,
            vec![".agents/skills/extra".to_string(), ".agents/skills/file-pr".to_string()]
        );
    }

    #[test]
    fn extract_tar_confined_round_trips_and_rejects_escape() {
        let src = scratch("tar-src");
        let dst = scratch("tar-dst");
        std::fs::write(src.join("stack.toml"), "version = 1\n").unwrap();
        std::fs::create_dir_all(src.join(".agents/skills/a")).unwrap();
        std::fs::write(src.join(".agents/skills/a/SKILL.md"), "# hi\n").unwrap();
        let files = collect_files(&src).unwrap();
        let tar = build_tar(&files).unwrap();
        let n = extract_tar_confined(&tar, &dst).unwrap();
        assert_eq!(n, 2);
        assert_eq!(std::fs::read_to_string(dst.join("stack.toml")).unwrap(), "version = 1\n");
        assert_eq!(std::fs::read_to_string(dst.join(".agents/skills/a/SKILL.md")).unwrap(), "# hi\n");

        // Malicious tar entry with .. crafted directly in raw header must be rejected.
        let mut bad_hdr = [0u8; 512];
        bad_hdr[0..13].copy_from_slice(b"../escape.txt");
        bad_hdr[124..135].copy_from_slice(b"00000000002");
        bad_hdr[156] = b'0';
        let mut bad_tar = Vec::new();
        bad_tar.extend_from_slice(&bad_hdr);
        let mut blk = [0u8; 512];
        blk[0..2].copy_from_slice(b"no");
        bad_tar.extend_from_slice(&blk);
        bad_tar.extend_from_slice(&[0u8; 1024]);
        assert!(extract_tar_confined(&bad_tar, &dst).is_err());
        let _ = std::fs::remove_dir_all(&src);
        let _ = std::fs::remove_dir_all(&dst);
    }

    #[test]
    fn host_probe_parses_readiness_and_classifies_ssh_errors() {
        let out = "Welcome banner\n@@ok=1\n@@uname=Linux x86_64\n@@git=1\n@@tar=1\n@@node=v22.14.0\n@@npm=1\n@@cli=1\n@@cliver=0.4.3\n";
        let p = parse_host_probe_output(out, 24).unwrap();
        assert!(p.reachable);
        assert_eq!(p.latency_ms, 24);
        assert_eq!(p.remote_os.as_deref(), Some("Linux x86_64"));
        assert!(p.git_available && p.tar_available && p.node_available && p.npm_available && p.cli_available);
        assert_eq!(p.node_version.as_deref(), Some("v22.14.0"));
        assert_eq!(p.cli_version.as_deref(), Some("0.4.3"));

        let no_cli = "@@ok=1\n@@uname=Darwin arm64\n@@git=1\n@@tar=1\n@@node=\n@@npm=0\n@@cli=0\n@@cliver=\n";
        let p2 = parse_host_probe_output(no_cli, 12).unwrap();
        assert!(p2.reachable && p2.git_available && p2.tar_available);
        assert!(!p2.node_available && !p2.npm_available && !p2.cli_available);
        assert!(parse_host_probe_output("not a probe", 5).is_none());

        assert_eq!(classify_ssh_error("Permission denied (publickey).", 255), "auth");
        assert_eq!(classify_ssh_error("Host key verification failed.", 255), "hostkey");
        assert_eq!(classify_ssh_error("Connection timed out", 255), "unreachable");
        assert_eq!(classify_ssh_error("some script error", 1), "other");
        assert!(build_setup_cli_script().contains("npm install -g @escacs/stack-cli"));
    }

    #[test]
    fn desktop_catalog_detection_finds_encrypted_t3_client_catalog() {
        let root = scratch("t3-catalog");
        let home = root.join("home");
        std::fs::create_dir_all(&home).unwrap();
        assert!(!has_t3_desktop_catalog(Some(&home), None));

        // T3 Desktop client catalog without server-runtime.json is still detected.
        let userdata = home.join(".t3").join("userdata");
        std::fs::create_dir_all(&userdata).unwrap();
        std::fs::write(
            userdata.join("connection-catalog.json"),
            r#"{"version":1,"encryptedCatalog":"opaque"}"#,
        )
        .unwrap();
        assert!(discover_t3_base_dirs(&home).is_empty());
        assert!(has_t3_desktop_catalog(Some(&home), None));

        // Explicit T3CODE_HOME is detected too.
        let custom = root.join("custom-t3");
        std::fs::create_dir_all(custom.join("userdata")).unwrap();
        std::fs::write(custom.join("userdata").join("connection-catalog.json"), "{}").unwrap();
        assert!(has_t3_desktop_catalog(None, Some(&custom)));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn fallback_bin_dirs_includes_nvm_and_fnm_bins() {
        let root = scratch("bin-nvm");
        let home = root.join("home");
        let nvm_bin = home.join(".nvm/versions/node/v22.24.0/bin");
        let fnm_bin = home.join("Library/Application Support/fnm/node-versions/v24.0.0/installation/bin");
        std::fs::create_dir_all(&nvm_bin).unwrap();
        std::fs::create_dir_all(&fnm_bin).unwrap();

        let dirs = fallback_bin_dirs(Some(&home));
        assert!(dirs.contains(&nvm_bin), "nvm bin included: {dirs:?}");
        assert!(dirs.contains(&fnm_bin), "fnm bin included: {dirs:?}");
        let _ = std::fs::remove_dir_all(&root);
    }
}
