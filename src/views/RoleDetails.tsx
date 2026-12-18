import '../styles/lazy/repo.css';
import { For, createMemo } from 'solid-js';
import { authInfo, authLoading, refreshAuth } from '../store';
import { branchProtectionSummary, resolveCapabilities, resolveWorkflow, roleLabel, workflowLabel } from '../repoAccess';
import { Button } from '../ui';
import { KeyValue } from '../layout';
import { Icon } from '../icons';

/** Account, role, default branch, workflow and the capability list (used by RepoManage and Settings › Stack). */
export function RoleDetails() {
  const auth = () => authInfo();
  const caps = createMemo(() => resolveCapabilities(auth()));
  return (
    <div class="roledetails">
      <KeyValue
        rows={[
          { label: 'Account', value: auth()?.signedIn && auth()?.login ? <strong>@{auth()?.login}</strong> : <span class="dimtxt">Not signed in</span> },
          { label: 'Role', value: roleLabel(auth()?.role) },
          { label: 'Default branch', value: <span class="mono">{branchProtectionSummary(auth())}</span> },
          { label: 'Workflow', value: workflowLabel(resolveWorkflow(auth())) },
        ]}
      />
      <p class="roledetails__head">Capabilities</p>
      <ul class="caplist">
        <For each={caps()}>
          {(c) => (
            <li class="caplist__row" data-allowed={c.allowed ? '' : undefined}>
              <Icon name={c.allowed ? 'check' : 'x'} size={13} />
              <span>{c.label}</span>
            </li>
          )}
        </For>
      </ul>
      <div class="roledetails__foot">
        <Button size="sm" variant="ghost" disabled={authLoading()} onClick={() => void refreshAuth()}>
          <Icon name="refresh" size={13} /> {authLoading() ? 'Checking…' : 'Recheck'}
        </Button>
      </div>
    </div>
  );
}
