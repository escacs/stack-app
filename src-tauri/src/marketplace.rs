//! External marketplace commands: HTTPS-only catalog fetching (without
//! loosening the webview CSP `connect-src`) and confined `marketplace install`
//! execution via the standalone `@escacs/stack-cli`.

use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use crate::paths::{canonical_dir, join_inside};
use crate::stack::{
    find_binary_in, probe_node, run_with_timeout_hint, unpoison_env, StackRunOutput, WRITE_TIMEOUT,
};

const FETCH_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_FETCH_BYTES: usize = 2 * 1024 * 1024; // 2 MiB

/// Validate a marketplace catalog URL: must be `https://`, no whitespace,
/// control characters, NUL, or leading `-`.
pub fn validate_marketplace_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.starts_with('-')
        || trimmed.contains('\0')
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("invalid marketplace URL".to_string());
    }
    if !trimmed.starts_with("https://") {
        return Err("marketplace URL must start with https://".to_string());
    }
    let rest = &trimmed["https://".len()..];
    if rest.is_empty() || rest.starts_with('/') {
        return Err("marketplace URL is missing a host".to_string());
    }
    Ok(trimmed.to_string())
}

/// Validate a marketplace install source (e.g. `owner/repo/skill`,
/// `marketplace:item`, or `https://.../button.json`). Rejects leading `-`,
/// NUL, newlines, whitespace, and control chars.
pub fn validate_marketplace_source(source: &str) -> Result<String, String> {
    let trimmed = source.trim();
    if trimmed.is_empty()
        || trimmed.len() > 1024
        || trimmed.starts_with('-')
        || trimmed.contains('\0')
        || trimmed.contains('\n')
        || trimmed.contains('\r')
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("invalid marketplace source".to_string());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("file://") {
        return Err("marketplace source URL must use https://".to_string());
    }
    Ok(trimmed.to_string())
}

fn resolve_bin(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    let appdir = std::env::var_os("APPDIR").unwrap_or_default();
    find_binary_in(name, &path, &appdir)
}

/// Cross-platform HTTPS fetch via Node 22+'s built-in `fetch`, capped at 2 MiB
/// and 15 s. Keeps the Tauri webview CSP `connect-src` locked down.
const NODE_FETCH_SCRIPT: &str = r#"
const url = process.argv[1];
const maxBytes = 2097152;
const res = await fetch(url, {
  headers: { Accept: 'application/json, text/plain;q=0.9, */*;q=0.8', 'User-Agent': 'stack-app' },
  signal: AbortSignal.timeout(15000),
});
if (!res.ok) {
  process.stderr.write(`HTTP ${res.status} ${res.statusText}\n`);
  process.exit(2);
}
const chunks = [];
let total = 0;
if (res.body) {
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      process.stderr.write(`response exceeded ${maxBytes} bytes\n`);
      process.exit(3);
    }
    chunks.push(chunk);
  }
}
process.stdout.write(Buffer.concat(chunks));
"#;

pub fn marketplace_fetch(url: String) -> Result<String, String> {
    let valid_url = validate_marketplace_url(&url)?;
    let node_st = probe_node();
    if !node_st.ok {
        return Err(node_st
            .error
            .unwrap_or_else(|| "node 22+ is required to fetch marketplaces".to_string()));
    }
    let Some(node) = resolve_bin("node") else {
        return Err("node was not found on PATH".to_string());
    };
    let mut cmd = Command::new(node);
    unpoison_env(&mut cmd);
    cmd.arg("--input-type=module")
        .arg("-e")
        .arg(NODE_FETCH_SCRIPT)
        .arg("--")
        .arg(&valid_url);
    let (code, out, err) = run_with_timeout_hint(
        &mut cmd,
        FETCH_TIMEOUT,
        "marketplace fetch",
        "marketplace request timed out; check your network connection and retry.",
    )?;
    if code != 0 {
        let stderr_s = String::from_utf8_lossy(&err.bytes).trim().to_string();
        return Err(if stderr_s.is_empty() {
            format!("marketplace fetch failed (exit {code})")
        } else {
            stderr_s
        });
    }
    if out.bytes.len() > MAX_FETCH_BYTES || out.truncated {
        return Err(format!("marketplace response exceeded {MAX_FETCH_BYTES} bytes"));
    }
    String::from_utf8(out.bytes).map_err(|e| format!("marketplace response is not valid UTF-8: {e}"))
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

fn posix_rel(root: &Path, full: &Path) -> Result<String, String> {
    let rel = full
        .strip_prefix(root)
        .map_err(|_| "path escapes the project directory".to_string())?;
    let mut parts: Vec<String> = Vec::new();
    for c in rel.components() {
        match c {
            Component::Normal(s) => match s.to_str() {
                Some(v) => parts.push(v.to_string()),
                None => return Err("destination path is not valid UTF-8".to_string()),
            },
            Component::CurDir => {}
            _ => return Err("path escapes the project directory".to_string()),
        }
    }
    if parts.is_empty() {
        Ok(".".to_string())
    } else {
        Ok(parts.join("/"))
    }
}

/// Build the `marketplace install ...` argv after validation and confinement.
pub fn build_marketplace_install_args(
    source: &str,
    canon_project: &Path,
    to: Option<&str>,
    dry_run: bool,
) -> Result<Vec<String>, String> {
    let clean_source = validate_marketplace_source(source)?;
    let mut args = vec![
        "marketplace".to_string(),
        "install".to_string(),
        clean_source,
        "--project".to_string(),
        canon_project.display().to_string(),
    ];
    if let Some(raw_to) = to.map(str::trim).filter(|s| !s.is_empty()) {
        let joined = join_inside(canon_project, raw_to)?;
        let rel = posix_rel(canon_project, &joined)?;
        args.push("--to".to_string());
        args.push(rel);
    }
    if dry_run {
        args.push("--dry-run".to_string());
    }
    args.push("--json".to_string());
    Ok(args)
}

pub fn marketplace_install(
    source: String,
    project_dir: String,
    to: Option<String>,
    dry_run: Option<bool>,
) -> Result<StackRunOutput, String> {
    let canon_project = canonical_dir(Path::new(&project_dir), "resolve project dir")?;
    let cli_args = build_marketplace_install_args(
        &source,
        &canon_project,
        to.as_deref(),
        dry_run.unwrap_or(false),
    )?;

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
        return Err(
            "could not find stack-cli or npx on PATH to run marketplace install".to_string(),
        );
    };

    unpoison_env(&mut cmd);
    cmd.args(&cli_args);
    cmd.current_dir(&canon_project);

    let (code, out, err) = run_with_timeout_hint(
        &mut cmd,
        WRITE_TIMEOUT,
        "marketplace install",
        "marketplace install timed out; check your network connection and retry.",
    )?;

    Ok(StackRunOutput {
        stdout: String::from_utf8_lossy(&out.bytes).into_owned(),
        stderr: String::from_utf8_lossy(&err.bytes).into_owned(),
        code,
        truncated: out.truncated || err.truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_marketplace_url_requires_https_and_rejects_bad_inputs() {
        assert_eq!(
            validate_marketplace_url("https://ui.shadcn.com/r/registry.json").unwrap(),
            "https://ui.shadcn.com/r/registry.json"
        );
        assert!(validate_marketplace_url("http://ui.shadcn.com/r/registry.json").is_err());
        assert!(validate_marketplace_url("file:///etc/passwd").is_err());
        assert!(validate_marketplace_url("-https://example.com").is_err());
        assert!(validate_marketplace_url("https://example.com/a b").is_err());
        assert!(validate_marketplace_url("https://").is_err());
    }

    #[test]
    fn validate_marketplace_source_rejects_flags_and_control_chars() {
        assert_eq!(
            validate_marketplace_source("anthropics/skills/pdf").unwrap(),
            "anthropics/skills/pdf"
        );
        assert_eq!(
            validate_marketplace_source("https://ui.shadcn.com/r/button.json").unwrap(),
            "https://ui.shadcn.com/r/button.json"
        );
        assert!(validate_marketplace_source("-flag").is_err());
        assert!(validate_marketplace_source("a\nb").is_err());
        assert!(validate_marketplace_source("a\0b").is_err());
        assert!(validate_marketplace_source("http://example.com/x.json").is_err());
    }

    #[test]
    fn build_marketplace_install_args_confines_to_path() {
        let mut dir = std::env::temp_dir();
        dir.push(format!("stack-app-mkt-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let canon = dir.canonicalize().unwrap();

        let args = build_marketplace_install_args(
            "anthropics/skills/pdf",
            &canon,
            Some(".agents/skills/pdf"),
            true,
        )
        .unwrap();
        assert_eq!(
            args,
            vec![
                "marketplace",
                "install",
                "anthropics/skills/pdf",
                "--project",
                &canon.display().to_string(),
                "--to",
                ".agents/skills/pdf",
                "--dry-run",
                "--json",
            ]
        );
        assert!(build_marketplace_install_args("anthropics/skills/pdf", &canon, Some("../escape"), false).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
