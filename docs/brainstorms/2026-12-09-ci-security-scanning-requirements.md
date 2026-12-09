---
date: 2026-12-09
topic: ci-security-scanning
---

# CI and Security Scanning

## Summary

This adds brute-move-ui's first CI. Every push and pull request (PR) runs lint, typecheck and build, plus a TruffleHog secret scan. PRs also get GitHub's dependency-review check, which blocks newly introduced High/Critical findings. A nightly Trivy scan of `main` fails the run when it finds High/Critical vulnerabilities that have a fix. Dependabot opens weekly grouped version-update PRs and opens security-update PRs immediately, one per advisory. A TruffleHog pre-push hook catches secrets locally. `main` is protected, so changes arrive through PRs that must pass these checks.

The work ships as two PRs. A green-first PR fixes the existing lint errors and the High/Critical dependency vulnerabilities that have a fix, and is merged first. The CI PR follows.

---

## Problem Frame

The repository has no CI: no `.github/` directory, no workflows and no hooks. Nothing checks that a change still builds. Nothing reports a dependency that gains a known vulnerability, and nothing stops a credential from being pushed. `.env` is ignored in git, but by convention only, not enforced.

The current baseline is not clean. `npm run lint` reports 12 errors and `npm audit` reports 41 vulnerabilities (26 High, 2 Critical, in vite, react-router, rollup and others). Typecheck passes. Adding required checks without fixing this first would block every PR from the start and make the nightly scan fail every night.

The same measures already run in swap-frontend (`docs/brainstorms/2026-12-02-ci-security-scanning-requirements.md` there). This repo differs in four ways:
- It is **public**. Issues, check output and workflow logs are all world-readable. GitHub's native dependency review, Dependabot alerts and secret push protection are free here.
- It uses npm instead of pnpm.
- It has no Docker image.
- It has no tests.

The `dev` branch was identical to `main` and has been deleted. Testnet is no longer supported, so `main` is the only long-lived branch.

---

## Key Decisions

**Green first, as a separate PR merged before the CI PR.** Required checks and the nightly scan are only meaningful once they start green.

**GitHub-native PR scanning instead of swap-frontend's custom diff scripts.** Dependency review already checks only what a PR changes. That removes roughly 1k lines of scan-diff and issue-sync scripts that this repo would otherwise maintain.

**No issues for findings. Secret values never appear in any public surface.** Issues, check output and workflow logs are public on this repository. Dependency advisories may appear in check output and logs: anyone can already derive them from the public lockfile. Secret findings may show only the detector, file and commit, never the value. Full details live in GitHub's private Dependabot and secret-scanning alerts. The nightly run signals problems by failing, which triggers GitHub's failure email.

**Nightly Trivy stays as a second opinion** on top of Dependabot alerts.

**PRs with required checks, binding the admin too.** Dependency review runs only on PRs, so direct pushes to `main` would skip the changed-dependency scan.

**No test step yet.** CI runs lint, typecheck and build. A test step is added when tests exist.

**Secrets have three layers:** the local TruffleHog hook, the CI TruffleHog scan, and GitHub's server-side push protection. Unlike the hook, push protection cannot be bypassed with `--no-verify`. On a public repo, a secret that reaches GitHub counts as exposed, even if CI catches it.

---

## Requirements

**Green-first PR**

- R1. `npm run lint` exits cleanly.
- R2. No High or Critical vulnerability with an available fix remains in the lockfile. Vulnerabilities without a fix are recorded rather than blocking.
- R3. The app still builds and still works after the dependency updates. Since no tests exist, this is checked manually.
- R4. The green-first PR is merged before the CI PR.

**Push and PR checks**

- R5. Every push and PR runs install from the lockfile, then lint, typecheck and build.
- R6. Every PR runs a dependency review that fails on High/Critical advisories the PR introduces or changes. Reviewed advisories without a fix are listed as explicit exceptions, so they do not block. Existing findings on `main` never turn an unrelated PR red.
- R7. Every push and PR runs a TruffleHog scan over the pushed commits and fails on a detected secret. Its output never contains the secret value.
- R8. Findings that do not block are visible in the check output, subject to the same secret-redaction rule.

**Workflow trust (public repo)**

- R21. Workflows run with a read-only default token and elevate permissions per job only where needed.
- R22. Third-party actions are pinned to commit SHAs.
- R23. No PR workflow checks out or runs PR code with elevated rights (no `pull_request_target` with PR checkout).
- R24. Workflow runs from outside contributors require approval.

**Branch protection**

- R9. `main` requires a PR, and the checks from R5–R7 are required status checks. The rule also applies to administrators. Force-pushes and deletion of `main` are blocked. No approving review is required, so the single maintainer can merge their own PRs. The protection is configured after the checks have run once, because GitHub can only select checks it has seen.
- R10. GitHub secret scanning with push protection and Dependabot alerts are enabled in the repository settings.

**Nightly scan**

- R11. Trivy scans the npm dependencies on `main` once per night. If the project pins a Node version, the nightly run also checks that version for end-of-life.
- R12. The nightly run also scans the full git history for secrets.
- R13. The nightly run fails on High/Critical vulnerabilities with an available fix, or on detected secrets. Unfixable findings are reported without failing the run. It opens no issues, and its logs follow the redaction rule in Key Decisions.

**Secret hook**

- R14. A TruffleHog pre-push hook blocks pushes whose new commits contain a secret, using the same rules as CI.
- R15. The hook installs itself through the normal `npm install`, with no extra manual step.
- R16. When the TruffleHog binary is missing, the hook warns with install instructions and allows the push.

**Secret response**

- R25. Any secret detected by CI, the nightly scan or push protection counts as compromised and is rotated immediately. Removing the commit is not enough.

**Dependabot**

- R17. Dependabot opens update PRs against `main` for npm dependencies and for the GitHub Actions used by the new workflows.
- R18. Version updates run weekly, with minor and patch updates grouped into one PR per ecosystem.
- R19. Security updates open immediately as individual PRs.
- R20. Dependabot never auto-merges.

---

## Acceptance Examples

- AE1. **Covers R6.** Given a PR that bumps a dependency to a version with a High advisory, when CI runs, then the dependency-review check fails and names the advisory, unless that advisory is a reviewed exception.
- AE2. **Covers R6, R13.** Given a High CVE with a fix is published overnight for a dependency already on `main`, when an unrelated PR runs CI, then it passes. The next nightly run fails and the finding appears in Dependabot alerts. No issue is opened.
- AE3. **Covers R7, R14, R16, R25.** Given a developer without TruffleHog installed pushes a commit containing an API key, when the push runs, then the hook warns but allows it. If GitHub push protection recognises the key type, it rejects the push server-side first. Otherwise the CI secret scan fails without printing the key, and the key is rotated.
- AE4. **Covers R4, R9.** When the CI PR is opened, its own required checks pass, because the green-first PR is already merged.

---

## Scope Boundaries

- Removing testnet code (`src/AddTestnet.ts` and related) is a separate cleanup.
- Adding a test runner or tests.
- Opening GitHub issues for any finding.
- Container image scanning, since there is no image.
- Static analysis of first-party code (CodeQL/SAST), even though it is free on public repos.
- Auto-merging Dependabot PRs.
- Deployment automation.

---

## Dependencies / Assumptions

- Repository admin access is available for branch protection and security settings.
- These swap-frontend files can be ported with npm-specific adjustments: `.githooks/pre-push`, `scripts/security/scan-secrets.sh`, `scripts/security/sanitize-secrets.mjs` (strips secret values and applies the allowlist), `scripts/security/node-eol.mjs` (Node end-of-life check), the pinned tool installer, and the TruffleHog exclude/allowlist files.
- Major-version updates needed for R2 (for example vite) may require code changes. They belong to the green-first PR.
- GitHub disables scheduled workflows on public repos after 60 days without repository activity. While the nightly run is disabled it sends no failure email, so Dependabot alerts (R10) are the primary signal during quiet periods. The maintainer re-enables the workflow when needed.
- A local TruffleHog scan of all existing commits found no secrets, and `.env` was never committed. If the R12 history scan still finds one, R25 applies.

---

## Outstanding Questions

### Deferred to Planning

- Whether to pin a Node version (`.nvmrc` / `engines`) so CI, local development and the nightly runtime check share one version.
- How to install the hook through `npm install` (a `prepare` script setting `core.hooksPath`, as in swap-frontend).
- Where to record the reviewed unfixable advisories (R2, R6) so the dependency-review exceptions and the Trivy nightly stay in sync.
- Whether the full-history secret scan runs as its own nightly job, so a secret finding is distinguishable from routine CVE failures.
