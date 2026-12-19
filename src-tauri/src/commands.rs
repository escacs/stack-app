//! Async entry points for the commands that start subprocesses (node, t3,
//! gh/git). `#[tauri::command(async)]` on a plain `fn` runs the body on a
//! tokio worker, and these bodies block for the whole child run (polling
//! `try_wait`, joining the drain threads). A few at once (the Project page's
//! pooled dry runs, the T3 read, a lock refresh) could occupy every worker on
//! a 4-8 core machine and stall even trivial IPC such as `get_config`. Each
//! wrapper runs the blocking body on the blocking pool instead, the same way
//! the folder pickers do. The sync functions stay as they are: tests and the
//! e2e suite call them directly.

use tauri::AppHandle;

use crate::auth::{AuthReport, RepoSyncStatus};
use crate::branches::{ProjectBranchesReport, RepoBranchesReport, RepoSwitchReport};
use crate::config::RemoteTarget;
use crate::project::ProjectFile;
use crate::provision::ProvisionReport;
use crate::remote::{
    RemoteDiscoveredProject, RemoteHostProbe, RemotePushResult, RemoteSetupResult,
    RemoteStatusReport, RemoteTestReport, T3EnvironmentsReport,
};
use crate::stack::{NodeStatus, StackReport, StackRunOutput};
use crate::t3::{T3Status, T3ThreadActionResult, T3WorkspaceReport};

/// Run `f` on the blocking pool; a panicked task becomes an error string.
async fn blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("background task failed: {e}"))
}

#[tauri::command]
pub async fn node_status() -> Result<NodeStatus, String> {
    blocking(crate::stack::node_status).await
}

#[tauri::command]
pub async fn validate_stack(stack_dir: Option<String>) -> Result<StackReport, String> {
    blocking(move || crate::stack::validate_stack(stack_dir)).await
}

/// Flat args (Tauri maps camelCase JS keys to these): invoke as
/// `{ subcommand, args, projectDir, stackDir? }`.
#[tauri::command]
pub async fn stack_run(
    subcommand: String,
    args: Option<Vec<String>>,
    project_dir: String,
    stack_dir: Option<String>,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::stack::stack_run(subcommand, args, project_dir, stack_dir)).await?
}

#[tauri::command]
pub async fn provision_stack(
    app: AppHandle,
    repo: Option<String>,
    dest: Option<String>,
) -> Result<ProvisionReport, String> {
    blocking(move || crate::provision::provision_stack(app, repo, dest)).await
}

#[tauri::command]
pub async fn init_stack_repo(app: AppHandle, dest_dir: String) -> Result<ProvisionReport, String> {
    blocking(move || crate::provision::init_stack_repo(app, dest_dir)).await?
}

#[tauri::command]
pub async fn pull_stack(stack_dir: Option<String>) -> Result<String, String> {
    blocking(move || crate::provision::pull_stack(stack_dir)).await?
}

#[tauri::command]
pub async fn t3_status() -> Result<T3Status, String> {
    blocking(crate::t3::t3_status).await
}

#[tauri::command]
pub async fn t3_workspace(project_dir: String) -> Result<T3WorkspaceReport, String> {
    blocking(move || crate::t3::t3_workspace(project_dir)).await?
}

#[tauri::command]
pub async fn t3_send_thread(
    thread_id: String,
    message: String,
) -> Result<T3ThreadActionResult, String> {
    blocking(move || crate::t3::t3_send_thread(thread_id, message)).await?
}

#[tauri::command]
pub async fn t3_start_thread(
    project_dir: String,
    message: String,
    title: Option<String>,
    worktree: Option<String>,
    branch: Option<String>,
    provider: Option<String>,
    model: Option<String>,
) -> Result<T3ThreadActionResult, String> {
    blocking(move || {
        crate::t3::t3_start_thread(
            project_dir,
            message,
            title,
            worktree,
            branch,
            provider,
            model,
        )
    })
    .await?
}

#[tauri::command]
pub async fn t3_register_project(
    project_dir: String,
    title: Option<String>,
) -> Result<String, String> {
    blocking(move || crate::t3::t3_register_project(project_dir, title)).await?
}

#[tauri::command]
pub async fn t3_open_app(project_dir: String) -> Result<(), String> {
    blocking(move || crate::t3::t3_open_app(project_dir)).await?
}

#[tauri::command]
pub async fn marketplace_fetch(url: String) -> Result<String, String> {
    blocking(move || crate::marketplace::marketplace_fetch(url)).await?
}

#[tauri::command]
pub async fn marketplace_install(
    source: String,
    project_dir: String,
    to: Option<String>,
    dry_run: Option<bool>,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::marketplace::marketplace_install(source, project_dir, to, dry_run))
        .await?
}

#[tauri::command]
pub async fn auth_status(stack_dir: Option<String>) -> Result<AuthReport, String> {
    blocking(move || crate::auth::auth_status(stack_dir)).await?
}

#[tauri::command]
pub async fn repo_manage_admins(
    stack_dir: Option<String>,
    action: String,
    target: Option<String>,
    publish_mode: Option<String>,
) -> Result<AuthReport, String> {
    blocking(move || crate::auth::repo_manage_admins(stack_dir, action, target, publish_mode))
        .await?
}

#[tauri::command]
pub async fn repo_curate_entry(
    stack_dir: Option<String>,
    source: String,
    kind: Option<String>,
    name: Option<String>,
    summary: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<StackRunOutput, String> {
    blocking(move || {
        crate::auth::repo_curate_entry(stack_dir, source, kind, name, summary, tags)
    })
    .await?
}

#[tauri::command]
pub async fn repo_update_entry(
    stack_dir: Option<String>,
    id: String,
    summary: Option<String>,
    tags: Option<Vec<String>>,
    status: Option<String>,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::auth::repo_update_entry(stack_dir, id, summary, tags, status)).await?
}

#[tauri::command]
pub async fn repo_remove_entry(
    stack_dir: Option<String>,
    id: String,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::auth::repo_remove_entry(stack_dir, id)).await?
}

#[tauri::command]
pub async fn repo_sync_status(stack_dir: Option<String>) -> Result<RepoSyncStatus, String> {
    blocking(move || crate::auth::repo_sync_status(stack_dir)).await?
}

#[tauri::command]
pub async fn repo_publish(
    stack_dir: Option<String>,
    message: Option<String>,
    body: Option<String>,
    branch: Option<String>,
    pr: Option<bool>,
    draft: Option<bool>,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::auth::repo_publish(stack_dir, message, body, branch, pr, draft)).await?
}

#[tauri::command]
pub async fn repo_diff(stack_dir: Option<String>, path: Option<String>) -> Result<String, String> {
    blocking(move || crate::auth::repo_diff(stack_dir, path)).await?
}

/// Invoke as `{ stackDir? }`.
#[tauri::command]
pub async fn repo_branches(stack_dir: Option<String>) -> Result<RepoBranchesReport, String> {
    blocking(move || crate::branches::repo_branches(stack_dir)).await?
}

/// Invoke as `{ stackDir?, branch, create? }`.
#[tauri::command]
pub async fn repo_switch_branch(
    stack_dir: Option<String>,
    branch: String,
    create: Option<bool>,
) -> Result<RepoSwitchReport, String> {
    blocking(move || {
        crate::branches::repo_switch_branch(stack_dir, branch, create.unwrap_or(false))
    })
    .await?
}

/// Invoke as `{ projectDir }`.
#[tauri::command]
pub async fn project_branches(project_dir: String) -> Result<ProjectBranchesReport, String> {
    blocking(move || crate::branches::project_branches(project_dir)).await?
}

#[tauri::command]
pub async fn remote_list_t3_environments() -> Result<T3EnvironmentsReport, String> {
    blocking(crate::remote::remote_list_t3_environments).await
}

#[tauri::command]
pub async fn remote_link_t3_environment(
    url: String,
    pairing_code: Option<String>,
    access: Option<String>,
) -> Result<T3EnvironmentsReport, String> {
    blocking(move || crate::remote::remote_link_t3_environment(url, pairing_code, access)).await?
}

#[tauri::command]
pub async fn remote_list_ssh_hosts()-> Result<Vec<String>, String> {
    blocking(crate::remote::remote_list_ssh_hosts).await
}

#[tauri::command]
pub async fn remote_test(target: RemoteTarget) -> Result<RemoteTestReport, String> {
    blocking(move || crate::remote::remote_test(target)).await?
}

#[tauri::command]
pub async fn remote_project_status(target: RemoteTarget) -> Result<RemoteStatusReport, String> {
    blocking(move || crate::remote::remote_project_status(target)).await?
}

/// Invoke as `{ stackPathOverride?, target, entryId, destOverride? }`.
#[tauri::command]
pub async fn remote_push_entry(
    stack_path_override: Option<String>,
    target: RemoteTarget,
    entry_id: String,
    dest_override: Option<String>,
) -> Result<RemotePushResult, String> {
    blocking(move || {
        crate::remote::remote_push_entry(stack_path_override, target, entry_id, dest_override)
    })
    .await?
}

#[tauri::command]
pub async fn remote_scan_projects(
    host: String,
    port: Option<u16>,
    roots: Option<Vec<String>>,
) -> Result<Vec<RemoteDiscoveredProject>, String> {
    blocking(move || crate::remote::remote_scan_projects(host, port, roots)).await?
}

#[tauri::command]
pub async fn remote_project_branches(target: RemoteTarget) -> Result<ProjectBranchesReport, String> {
    blocking(move || crate::remote::remote_project_branches(target)).await?
}

#[tauri::command]
pub async fn remote_read_project_file(
    target: RemoteTarget,
    path: String,
) -> Result<ProjectFile, String> {
    blocking(move || crate::remote::remote_read_project_file(target, path)).await?
}

#[tauri::command]
pub async fn remote_stack_run(
    target: RemoteTarget,
    mode: Option<String>,
    subcommand: String,
    args: Option<Vec<String>>,
    stack_dir: Option<String>,
) -> Result<StackRunOutput, String> {
    blocking(move || {
        crate::remote::remote_stack_run(target, mode, subcommand, args, stack_dir)
    })
    .await?
}

#[tauri::command]
pub async fn remote_marketplace_install(
    target: RemoteTarget,
    mode: Option<String>,
    source: String,
    to: Option<String>,
    dry_run: Option<bool>,
) -> Result<StackRunOutput, String> {
    blocking(move || crate::remote::remote_marketplace_install(target, mode, source, to, dry_run))
        .await?
}

#[tauri::command]
pub async fn remote_probe_host(
    host: String,
    port: Option<u16>,
) -> Result<RemoteHostProbe, String> {
    blocking(move || crate::remote::remote_probe_host(host, port)).await?
}

#[tauri::command]
pub async fn remote_setup_cli(
    host: String,
    port: Option<u16>,
) -> Result<RemoteSetupResult, String> {
    blocking(move || crate::remote::remote_setup_cli(host, port)).await?
}
