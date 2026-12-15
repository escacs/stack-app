# Security policy

Stack runs on your machine, reads your project folders and talks to GitHub, SSH hosts and T3 Code on your behalf. We take reports about it seriously.

## Supported versions

Only the latest release of the desktop app and of `@escacs/stack-cli` gets security fixes. The app updates itself, so most users move to a fix within a day of its release.

| Version | Supported |
| --- | --- |
| Latest release (currently 0.4.x) | Yes |
| Older releases and nightlies | No, please update |

## Reporting a vulnerability

Please do not open a public issue, discussion or pull request for a security problem.

Report it privately through GitHub: open the repository's [Security tab](https://github.com/escacs/stack-app/security) and choose **Report a vulnerability**, or go straight to the [new advisory form](https://github.com/escacs/stack-app/security/advisories/new). Only the Escacs maintainers can read it.

A useful report includes:

- the version and platform (for example Stack 0.4.0 on macOS 15, Apple Silicon),
- what an attacker can do and what they need first (a crafted stack entry, a malicious marketplace, a hostile SSH host, local access),
- steps or a proof of concept that shows it,
- any fix or mitigation you have in mind.

## What happens next

- We acknowledge the report within 3 working days.
- We confirm the problem, agree a severity with you and aim to ship a fix within 30 days for high or critical issues.
- We credit you in the advisory and release notes unless you ask us not to.
- Please give us a reasonable time to release a fix before you talk about it in public.

## Scope

In scope:

- the desktop app in this repository (`src/`, `src-tauri/`), including the updater and installers,
- `@escacs/stack-cli` (`packages/cli/`) and the `install.sh` / `install.ps1` scripts,
- escapes from the app's security contract: writing outside the chosen project, running project code, leaking credentials, or shell injection through stack entries, marketplace data, remote hosts or paths. The contract is described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-contract).

Out of scope:

- the contents of third-party marketplaces and registries,
- problems that need an attacker who already controls your user account,
- the escacs/stack library and the website, which have their own repositories.
