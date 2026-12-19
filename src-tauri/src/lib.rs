//! escacs stack desktop shell.
//!
//! Security model: the app touches only the user-selected project dir, the
//! stack dir, and its own config dir. All paths are canonicalized and
//! confined (see `paths`). It never runs project code. Subprocesses are
//! `node <stack>/tools/stack/cli.mjs`, read-only `git`/`gh` probes, the `t3`
//! CLI (see `t3`), fixed `gh`/`git` clone commands and a local `git init` +
//! initial commit during provisioning (see `provision`), and
//! `@escacs/stack-cli` for stack curation and `repo_publish` (see `auth`),
//! and `git` branch reads plus a non-forcing `git switch` in the stack
//! checkout, with hooks and fsmonitor disabled (see `branches`).
//! Release builds resolve `@escacs/stack-cli` from the app's bundled
//! `stack-cli/bin/stack.mjs` resource first, then `stack-cli` on PATH/fallback
//! dirs or `npx @escacs/stack-cli@0`, never from a script found near the CWD.
//! Remote projects (see `remote`) run `ssh` with a fixed argv and
//! `BatchMode=yes`, quote every value in the remote command, and stream
//! entry files as a tar archive on stdin; no credentials are stored.
//! `repo_publish` is the only command that pushes or opens a PR, and it runs
//! only after `auth_status` confirms contribution access on GitHub (direct
//! push or PR). GitHub clones whose access cannot be verified are read-only.
//! The app stores no credentials and relies on the user's existing `gh`/git
//! auth.

pub mod auth;
pub mod branches;
mod commands;
mod config;
pub mod marketplace;
pub mod paths;
pub mod project;
pub mod provision;
pub mod remote;
pub mod scan;
pub mod stack;
pub mod t3;

use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::UpdaterExt;

/// Event the startup check emits when a newer release exists. The frontend
/// listens for it (see `appUpdate` in src/store.ts) to badge the footer.
/// Keep the name in sync on both sides.
pub const UPDATE_AVAILABLE_EVENT: &str = "stack://update-available";

/// Payload for [`UPDATE_AVAILABLE_EVENT`], kept pure for tests.
pub fn update_available_payload(version: &str) -> serde_json::Value {
    serde_json::json!({ "version": version })
}

/// Window title of a nightly build, so the taskbar and window switcher say so too.
pub const NIGHTLY_TITLE: &str = "Stack Nightly";

/// Env var that opts a Linux build into the transparent, rounded window.
pub const ROUNDED_WINDOW_ENV: &str = "STACK_ROUNDED_WINDOW";

/// Whether the main window is transparent so the page can round its corners
/// (`src/windowShape.ts`, `#shell` in `src/app.css`).
///
/// - macOS: yes. The compositor handles a transparent window at no cost, and a
///   frameless opaque window would have square corners.
/// - Windows: no. With `"shadow": true` Windows 11 rounds the frameless window
///   itself, so the page stays square inside it.
/// - Linux: only when `STACK_ROUNDED_WINDOW=1`. A transparent window makes
///   WebKitGTK alpha-composite the whole surface on every frame, a known
///   source of scroll and animation jank (NVIDIA, Wayland, fractional scaling).
pub fn rounded_window(os: &str, linux_opt_in: Option<&str>) -> bool {
    match os {
        "macos" => true,
        "linux" => linux_opt_in.is_some_and(|v| v.trim() == "1"),
        _ => false,
    }
}

/// Builds the main window from its `tauri.conf.json` entry (`"create": false`),
/// choosing transparency at runtime. The page reads `__STACK_ROUNDED__`.
fn build_main_window(app: &tauri::App) -> tauri::Result<tauri::WebviewWindow> {
    let opt_in = std::env::var(ROUNDED_WINDOW_ENV).ok();
    let rounded = rounded_window(std::env::consts::OS, opt_in.as_deref());
    let conf = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
        .unwrap_or_default();
    let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &conf)?.transparent(rounded);
    if rounded {
        builder = builder.initialization_script("window.__STACK_ROUNDED__ = true;");
    }
    builder.build()
}

/// True for a nightly build: a `+nightly.N` version on top of the last stable
/// one, such as `0.2.0+nightly.1` (see docs/UPDATES.md); the `-nightly`
/// pre-release spelling counts too. Mirrors `isNightly` in src/updater.ts,
/// which badges the titlebar.
pub fn is_nightly(version: &str) -> bool {
    const TAG: &str = "nightly";
    version.match_indices(TAG).any(|(i, _)| {
        matches!(version[..i].chars().next_back(), Some('-') | Some('+'))
            && matches!(
                version[i + TAG.len()..].chars().next(),
                None | Some('.') | Some('+')
            )
    })
}

/// Native folder picker. Runs on a blocking thread so the webview stays
/// responsive while the dialog is open. Returns `None` on cancel.
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| format!("folder picker failed: {e}"))
}

/// Adopt picker: the same native dialog, starting in the open project. The
/// choice is confined like every other project path (see `paths`): outside
/// picks and symlink escapes are rejected with a short message. Returns the
/// project-relative posix path, or `None` on cancel.
#[tauri::command]
async fn pick_adopt_folder(
    app: tauri::AppHandle,
    project_dir: String,
) -> Result<Option<String>, String> {
    let start = paths::canonical_dir(std::path::Path::new(&project_dir), "resolve project dir")?;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_directory(start)
            .blocking_pick_folder()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| format!("folder picker failed: {e}"))?;
    match picked {
        None => Ok(None),
        Some(p) => {
            let rel = paths::relative_inside(
                std::path::Path::new(&project_dir),
                std::path::Path::new(&p),
            )?;
            Ok(Some(rel))
        }
    }
}

/// Relaunch the app cleanly after an update. On Linux, ensures an updated
/// AppImage keeps its executable bit, strips stale AppImage mount variables
/// (`APPDIR`, `LD_LIBRARY_PATH`, `GTK_*`, `XDG_DATA_DIRS`), and spawns
/// detached before exiting so the new instance never inherits pointers to
/// the exiting FUSE mount.
#[tauri::command]
fn relaunch_app(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        use std::process::{Command, Stdio};

        let env = app.env();
        let path = tauri::process::current_binary(&env)
            .map_err(|e| format!("could not locate the app binary to relaunch: {e}"))?;
        if let Err(e) = stack::ensure_executable(&path) {
            eprintln!("stack: could not set executable bit on {}: {e}", path.display());
        }
        let mut cmd = Command::new(&path);
        cmd.args(env.args_os.iter().skip(1))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0);
        stack::sanitize_relaunch_env(&mut cmd);
        cmd.spawn()
            .map_err(|e| format!("could not relaunch {}: {e}", path.display()))?;
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        app.request_restart();
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if let Ok(res_dir) = app.path().resource_dir() {
                stack::set_resource_dir(res_dir);
            }
            let window = build_main_window(app)?;
            if is_nightly(env!("CARGO_PKG_VERSION")) {
                if let Err(e) = window.set_title(NIGHTLY_TITLE) {
                    eprintln!("stack: could not title the nightly window: {e}");
                }
            }
            // Non-blocking update check at startup. Failures go to stderr
            // (a 404 here once meant the releases page was unreachable, and
            // swallowing it hid that for a whole release); a newer release
            // emits UPDATE_AVAILABLE_EVENT for the footer. The footer line
            // offers a manual check plus download/install/relaunch.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let updater = match handle.updater() {
                    Ok(u) => u,
                    Err(e) => {
                        eprintln!("stack: startup update check unavailable: {e}");
                        return;
                    }
                };
                match updater.check().await {
                    Ok(Some(update)) => {
                        eprintln!("stack: update available: {}", update.version);
                        let _ = handle.emit(
                            UPDATE_AVAILABLE_EVENT,
                            update_available_payload(&update.version),
                        );
                    }
                    Ok(None) => {}
                    Err(e) => eprintln!("stack: startup update check failed: {e}"),
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_folder,
            pick_adopt_folder,
            relaunch_app,
            config::get_config,
            config::save_config,
            config::add_recent_project,
            config::remove_recent_project,
            project::validate_project,
            project::project_folders,
            project::read_project_file,
            scan::scan_projects,
            scan::default_scan_roots,
            commands::node_status,
            stack::stack_location,
            commands::validate_stack,
            commands::stack_run,
            commands::provision_stack,
            commands::init_stack_repo,
            commands::pull_stack,
            provision::stack_cli_status,
            provision::link_stack_cli,
            commands::t3_status,
            commands::t3_workspace,
            commands::t3_send_thread,
            commands::t3_start_thread,
            commands::t3_register_project,
            commands::t3_open_app,
            commands::marketplace_fetch,
            commands::marketplace_install,
            commands::auth_status,
            commands::repo_manage_admins,
            commands::repo_curate_entry,
            commands::repo_update_entry,
            commands::repo_remove_entry,
            commands::repo_sync_status,
            commands::repo_publish,
            commands::repo_diff,
            commands::repo_branches,
            commands::repo_switch_branch,
            commands::project_branches,
            commands::remote_list_t3_environments,
            commands::remote_list_ssh_hosts,
            commands::remote_test,
            commands::remote_project_status,
            commands::remote_push_entry,
            commands::remote_scan_projects,
            commands::remote_project_branches,
            commands::remote_read_project_file,
            commands::remote_stack_run,
            commands::remote_marketplace_install,
            commands::remote_probe_host,
            commands::remote_setup_cli,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the stack app");
}

#[cfg(test)]
mod tests {
    /// The frameless titlebar needs these grants or its drag and buttons are
    /// silently denied (`core:window:default` has none of them).
    #[test]
    fn capabilities_grant_the_window_chrome_permissions() {
        let caps = include_str!("../capabilities/default.json");
        for perm in [
            "core:window:allow-start-dragging",
            "core:window:allow-minimize",
            "core:window:allow-toggle-maximize",
            "core:window:allow-close",
        ] {
            assert!(caps.contains(&format!("\"{perm}\"")), "missing {perm}");
        }
    }

    use super::*;

    #[test]
    fn update_available_event_shape() {
        assert_eq!(UPDATE_AVAILABLE_EVENT, "stack://update-available");
        assert_eq!(
            update_available_payload("0.1.2"),
            serde_json::json!({ "version": "0.1.2" })
        );
    }

    #[test]
    fn rounded_window_per_platform() {
        assert!(rounded_window("macos", None));
        assert!(!rounded_window("windows", Some("1")));
        assert!(!rounded_window("linux", None));
        assert!(!rounded_window("linux", Some("0")));
        assert!(rounded_window("linux", Some("1")));
    }

    #[test]
    fn main_window_is_built_in_setup() {
        // `build_main_window` creates "main"; a second, config-created copy would fail.
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let win = &conf["app"]["windows"][0];
        assert_eq!(win["create"], serde_json::json!(false));
        assert_eq!(win["transparent"], serde_json::json!(false));
    }

    #[test]
    fn nightly_versions_are_spotted() {
        assert!(is_nightly("0.2.0+nightly.1"));
        assert!(is_nightly("0.2.0+nightly"));
        assert!(is_nightly("0.2.1-nightly.1"));
        assert!(is_nightly("0.2.1-nightly"));
        assert!(is_nightly("1.0.0-nightly.12+build.5"));
        assert!(!is_nightly("0.2.0"));
        assert!(!is_nightly("0.3.0-beta.1"));
        assert!(!is_nightly("0.3.0-nightlyish"));
        assert!(!is_nightly("0.3.0+build.nightly"));
    }
}
