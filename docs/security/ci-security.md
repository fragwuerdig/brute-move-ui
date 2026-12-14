# CI and Security Scanning

This document covers what runs on every push and pull request, what runs every night, how secrets are kept out of the repository, and the one-time repository settings. Requirements: `docs/brainstorms/2026-12-09-ci-security-scanning-requirements.md`.

**This repository is public.** Issues, check output and workflow logs are world-readable. Consequences:

- No finding is ever posted as an issue.
- Secret scans print only the detector, file, line and commit, never the secret value (`scripts/security/scan-secrets.sh` keeps raw TruffleHog output in a temp file and prints only the output of `sanitize-secrets.mjs`).
- Dependency advisories may appear in logs and check output, since anyone can derive them from the public lockfile.
- Traces of failed browser tests are public for 3 days. They contain only fake data, so never point the tests at real accounts or servers.
- Full details live in the private **Dependabot alerts** and **Secret scanning alerts** under the repository's Security tab.

## What runs when

| When | Workflow / job | Blocks on |
|---|---|---|
| Every PR and every push to `main` | `ci.yml` / `build` | `npm ci`, lint, typecheck and build, and the security-script tests (`npm run test:security`, including the exception-list sync check) |
| Every PR and every push to `main` | `ci.yml` / `e2e` | The browser tests in `e2e/` (`npm run test:e2e`). All outside systems are faked, and any other request fails the test |
| Every PR and every push to `main` | `ci.yml` / `secrets` | Any secret in the pushed commits (TruffleHog, sanitized output) |
| Every PR | `ci.yml` / `dependency-review` | A High or Critical advisory on a dependency the PR adds or changes (runtime and development scopes), unless the advisory is a reviewed exception |
| Nightly on `main` (and manual dispatch) | `security-nightly.yml` / `deps` | Fixable High or Critical advisories (Trivy, devDependencies included). A first, non-blocking step lists all of them, including unfixable ones and reviewed exceptions |
| Nightly on `main` | `security-nightly.yml` / `secrets-history` | Any secret anywhere in the Git history |
| Nightly on `main` | `security-nightly.yml` / `node-eol` | Never blocks. Annotates when the `.nvmrc` Node major is within 180 days of end-of-life (an error annotation once it is past EOL) |
| `git push` locally | `.githooks/pre-push` | A secret in the commits being pushed (when TruffleHog is installed) |
| Server-side on push | GitHub push protection | Known secret formats, before they reach the repository |

Vulnerabilities already present on `main` never fail an unrelated PR. They surface in the nightly run and in Dependabot alerts.

A failing nightly run is signalled only by GitHub's workflow-failure email. Make sure notifications for failed Actions runs and for security alerts are enabled for your account (GitHub → Settings → Notifications).

**Scheduled workflows stop after 60 days without repository activity.** GitHub disables them silently, so no failure email arrives. Dependabot alerts remain the primary signal during quiet periods. Re-enable "Security nightly" from the Actions tab when it shows as disabled.

## Reviewed exceptions (unfixable advisories)

`scripts/security/unfixable-advisories.txt` is the record. Each entry has the GHSA ID, the CVE alias, the package, a reason with a reachability note, and a review-by date. Two copies must change in the same PR:

- `allow-ghsas` in `.github/dependency-review-config.yml` (GHSA ID)
- `scripts/security/trivyignore` (the ID Trivy reports, usually the CVE, with `exp:<review-by date>`)

`scripts/security/exceptions-sync.test.mjs` fails the `build` job when the three disagree. On every Dependabot cycle, check each entry against `npm audit` and remove it once the dependency chain can take the fix. When a trivyignore entry expires, the nightly run fails again. That is intentional: re-review the entry, then extend it or remove it.

## Secrets

Three layers: the local pre-push hook, the CI `secrets` job and GitHub push protection. The hook can be bypassed (`--no-verify`, TruffleHog not installed), which is why CI scans every pushed commit.

**Any secret detected by CI, the nightly scan or push protection counts as compromised.** By the time CI sees it, it is already public. Rotate it immediately at its issuer. Removing the commit or rewriting history does not undo the exposure.

False positives go into `scripts/security/secret-allowlist.txt` as `detector|file|commit` with a reason. `scripts/security/trufflehog-exclude.txt` lists vendored paths that are never scanned (the Stockfish build and the lockfile).

## Dependabot

`.github/dependabot.yml` opens weekly version-update PRs against `main`, grouping minor and patch updates per ecosystem (`npm` and `github-actions`). Security updates open immediately as individual PRs. Nothing auto-merges.

## Local setup

`npm install` sets `core.hooksPath` to `.githooks` through the `prepare` script. Install TruffleHog to activate the hook:

```bash
brew install trufflehog
# or the pinned release used by CI (Linux amd64):
scripts/security/install-tool.sh trufflehog ~/.local/bin
```

Without TruffleHog the hook warns and lets the push through. Run the script tests with `npm run test:security`.

## Reviewing PRs that touch the gate

CI runs from the PR's own checkout, so a PR can change its own gate. With a single maintainer and no required approvals, `.github/CODEOWNERS` only flags these paths and does not enforce review. Before merging a PR that touches `.github/`, `.githooks/` or `scripts/security/`, check that:

- no workflow gains `pull_request_target`, write permissions, secrets or a tag-pinned (non-SHA) action,
- every new allowlist, exclude or exception entry has a reason and a review date,
- every tool pin change in `tool-versions.env` matches the release's official checksums file.

## One-time repository settings (admin)

Already applied (Settings → Code security, and Settings → Actions):

- Dependabot alerts and Dependabot security updates
- Secret scanning and push protection
- Approval required for workflow runs from **all external contributors**

Apply **after the CI PR has merged and the workflows have run on `main`**, because GitHub can only require checks it has seen:

1. **Settings → Rules → Rulesets → New branch ruleset** targeting `main` (or a classic branch protection rule):
   - Require a pull request before merging, with **0 required approvals** so the single maintainer can merge their own PRs.
   - Require status checks to pass: `build`, `e2e`, `secrets`, `dependency-review`.
   - Block force pushes, and restrict deletions.
   - Leave the bypass list **empty**, so the rule also applies to administrators. For a classic rule, enable "Do not allow bypassing the above settings".
2. Run "Security nightly" once from the Actions tab (`workflow_dispatch`) to confirm a green baseline.

## Maintaining the tools

Trivy and TruffleHog are installed from pinned releases, and their sha256 is checked against `scripts/security/tool-versions.env`. The Trivy GitHub Actions are not used: their tags were hijacked in March 2026 (GHSA-69fq-xp46-6x23). Dependabot does not bump these pins. To update one:

1. Pick the release on GitHub (`aquasecurity/trivy`, `trufflesecurity/trufflehog`). Avoid Trivy v0.69.4 and the 0.69.5/0.69.6 images.
2. Copy the Linux amd64 tarball's sha256 from the release's `*_checksums.txt` into `tool-versions.env`, together with the version.
3. Open a PR.

All third-party GitHub Actions are pinned by full commit SHA, with the version in a comment. Dependabot's `github-actions` updates keep them current.

The `e2e` job downloads the Chromium build that belongs to the locked `@playwright/test` version. It comes from Playwright's servers and has no checksum in this repository. The job holds no secrets and only a read-only token.

## Files

| Path | Purpose |
|---|---|
| `.github/workflows/ci.yml` | PR and push checks |
| `.github/workflows/security-nightly.yml` | nightly scans |
| `.github/dependency-review-config.yml` | dependency-review severity, scopes and reviewed exceptions |
| `.github/dependabot.yml` | update PRs |
| `.github/CODEOWNERS` | review flag for CI and security tooling |
| `.githooks/pre-push` | local secret scan |
| `scripts/security/` | pinned tool installer, sanitized secret scan, Node EOL check, exception record and their `node:test` tests |
