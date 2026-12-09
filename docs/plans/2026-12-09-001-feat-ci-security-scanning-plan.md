---
title: "feat: CI, dependency and secret scanning"
type: feat
date: 2026-12-09
origin: docs/brainstorms/2026-12-09-ci-security-scanning-requirements.md
---

# feat: CI, dependency and secret scanning

## Summary

This plan adds brute-move-ui's first CI and security tooling and delivers it as two stacked PRs:

1. **Green-first PR** (`chore/green-baseline`). It fixes the 12 ESLint errors, applies the fixable High/Critical dependency updates, pins Node, and records the advisories that remain unfixable.
2. **CI PR** (`ci/security-scanning`, branched from the green-first branch). It adds:
   - a `ci.yml` workflow with `build`, `dependency-review` and `secrets` jobs,
   - a `security-nightly.yml` workflow with Trivy, a secret history scan and a Node end-of-life check,
   - `dependabot.yml` and `CODEOWNERS`,
   - a TruffleHog pre-push hook,
   - security scripts ported from swap-frontend,
   - the security documentation.

The free repository security settings are enabled once. Branch protection is documented as a post-merge admin step, because GitHub can only require checks that have already run (see origin: `docs/brainstorms/2026-12-09-ci-security-scanning-requirements.md`).

---

## Problem Frame

There is no CI, no hook and no security setting today. `npm run lint` fails with 12 errors across 9 files. `npm audit` lists 41 vulnerabilities (26 High, 2 Critical), and nearly all of them are fixable in-range: vite 6.4.6 and react-router 7.18.7 are within the current `^` ranges. The exception is `@goblinhunt/cosmes`, whose fix is semver-major. The repo is public, so every log and check output is world-readable. swap-frontend already has a working implementation of the same measures; it is private, pnpm-based and builds a Docker image.

---

## Requirements

All origin requirements carry forward: R1–R25 and AE1–AE4. Grouped by delivery:

- **Green-first PR:** R1, R2, R3, R4.
- **CI PR:** R5–R8 (push/PR checks), R11–R13 (nightly), R14–R16 (hook), R17–R20 (Dependabot), R21–R23 (workflow trust), R25 (secret response, as documentation).
- **Repository settings:** R10 and R24 are applied during this work. R9 is documented and applied after the CI PR merges.

---

## Key Technical Decisions

- **Two stacked PRs.** The CI PR targets the green-first branch. GitHub retargets it to `main` when the green-first branch merges and is deleted. R4 holds because the CI PR is only merged after the green-first PR. AE4 is confirmed by re-running the CI PR's checks after the retarget, so they run against `main`.
- **Pin Node 24 via `.nvmrc`.** Node 24 is a maintenance LTS (EOL 2028-04) and matches the local toolchain. Moving to Node 26 is a later Dependabot or EOL-driven change. CI reads it with `node-version-file`, and `node-eol.mjs` reads the same file. This resolves the origin's deferred Node-pin question.
- **Port swap-frontend's secret tooling almost verbatim:** `scan-secrets.sh`, `sanitize-secrets.mjs`, `install-tool.sh`, `tool-versions.env`, the allowlist and exclude files, and the pre-push hook. They already guarantee that "no secret value leaves the temp file" (R7, Key Decisions). `node-eol.mjs` is ported with the Dockerfile parsing removed, so it reads `.nvmrc` only.
- **Convert ported tests from vitest to `node:test`.** The repo has no test runner, and the origin rules out adding one. A `test:security` npm script (`node --test 'scripts/security/*.test.mjs'`) runs in the `build` job. A bare directory argument does not discover test files on Node 21+, so the gate scripts stay tested without adding an app test framework.
- **PR scanning uses `actions/dependency-review-action`** with `fail-on-severity: high`. Reviewed unfixable advisories go in its `allow-ghsas` list (R6). It has no "has a fix" filter, so exceptions are explicit.
- **A single reviewed exception record**, `scripts/security/unfixable-advisories.txt`. Each entry has the GHSA ID, the CVE alias, the package, a reason, a reachability note and a review date. It is the source of truth, and two hand-maintained copies change in the same PR: `allow-ghsas` in `.github/dependency-review-config.yml`, and `scripts/security/trivyignore` (keyed by the ID Trivy reports, with an `exp:` date). A `node:test` sync check fails the `build` job when they drift. Trivy's `--ignore-unfixed` covers advisories without any fixed version. The trivyignore copy covers advisories whose fix is deliberately deferred, such as a breaking `@goblinhunt/cosmes` major. This resolves the origin's "where to record" question.
- **Nightly runs as three independent jobs:** `deps` (Trivy filesystem scan of the lockfile: `--scanners vuln`, High/Critical, `--ignore-unfixed`, fails on findings), `secrets-history` (full-history `scan-secrets.sh --all`) and `node-eol` (warn-only annotations). Each job reports its own status, so a secret finding is not hidden behind CVE churn. This resolves the origin's deferred question.
- **Trivy and TruffleHog are installed by `install-tool.sh`** from pinned, checksum-verified releases. The Trivy GitHub Actions are not used: their tags were hijacked in March 2026.
- **Every third-party action is pinned to a full commit SHA**, with the version in a comment. Each workflow declares `permissions: contents: read` at the top level (R21, R22). Triggers are `push` and `pull_request` only, never `pull_request_target` (R23).
- **Push protection layering stays as decided.** The hook warns and lets the push through when TruffleHog is missing (R16), and CI is the backstop.

---

## High-Level Technical Design

```mermaid
flowchart TB
  dev[Developer push] --> hook{pre-push hook<br/>TruffleHog installed?}
  hook -->|no| warn[warn, allow push]
  hook -->|yes, secret| block[block push]
  hook -->|yes, clean| gh[GitHub]
  warn --> gh
  gh --> pp{push protection}
  pp -->|known key| reject[rejected server-side]
  pp -->|pass| ci[ci.yml]
  ci --> build[build: npm ci, lint, typecheck, build, node --test scripts]
  ci --> secrets[secrets: scan-secrets.sh over pushed range]
  ci --> dr[dependency-review: PR only, High+, allow-ghsas]
  nightly[security-nightly.yml cron on main] --> deps[deps: Trivy fs, High/Critical, ignore-unfixed]
  nightly --> hist[secrets-history: scan-secrets.sh --all]
  nightly --> eol[node-eol: annotations only]
```

---

## Implementation Units

### U1. Fix lint errors

**Goal:** Make `npm run lint` exit 0 without disabling rules repo-wide.

**Requirements:** R1

**Dependencies:** none

**Files:**
- `src/AddTestnet.ts`
- `src/Common.ts`
- `src/Create.tsx`
- `src/GameModeContext.tsx`
- `src/LeaderboardPage.tsx`
- `src/WalletProvider.tsx`
- `src/hooks/ChatContext.tsx`
- `src/hooks/useNameService.ts`
- `src/hooks/useOnChainGame.ts`

**Approach:**
- Replace `any` with concrete types or `unknown` plus narrowing.
- Use `const` where the linter asks for it.
- Drop or underscore-ignore unused parameters. Where `_`-prefixed parameters are intentional, a targeted `argsIgnorePattern: '^_'` in `eslint.config.js` is acceptable.
- Warnings (exhaustive-deps) are not errors and stay out of scope; behavior must not change.

**Patterns to follow:** existing typed helpers in `src/Common.ts`.

**Test expectation:** none, since this is a type/lint-only change. Verification is via lint, typecheck and build.

**Verification:** `npm run lint` and `tsc -b` both exit 0, and the build succeeds.

### U2. Dependency baseline and Node pin

**Goal:** Remove every High/Critical advisory that has a fix, and pin Node.

**Requirements:** R2, R3

**Dependencies:** U1

**Files:**
- `package.json`
- `package-lock.json`
- `.nvmrc` (new)
- `scripts/security/unfixable-advisories.txt` (new)
- `scripts/security/trivyignore` (new; entries mirrored from the advisories file)

**Approach:**
- Run the non-forced audit fix and in-range updates first.
- Handle `@goblinhunt/cosmes` separately: evaluate its semver-major fix. If it breaks the wallet connection, record its advisories as unfixable with a reason instead of forcing it.
- Record any remaining High/Critical advisory, whether it has no fix or its fix is deliberately deferred, in `unfixable-advisories.txt`. Mirror each entry into `scripts/security/trivyignore` with the Trivy ID and an expiry date.
- Add `engines.node` matching `.nvmrc`.

**Test expectation:** none, since this is a dependency change. Covered by a manual smoke check (R3).

**Verification:**
- `npm audit --audit-level=high` reports only advisories listed in `unfixable-advisories.txt`.
- Lint, typecheck and build pass.
- `vite build` output loads in the browser: home page renders, the board appears, and the wallet connect dialog opens.

### U3. Port the secret-scanning toolkit

**Goal:** Bring over swap-frontend's sanitized TruffleHog wrapper and pinned tool installer, with tests runnable via `node --test`.

**Requirements:** R7, R12, R14 (shared engine), redaction rule

**Dependencies:** none (CI branch)

**Files:**
- `scripts/security/scan-secrets.sh`
- `scripts/security/sanitize-secrets.mjs`
- `scripts/security/sanitize-secrets.test.mjs`
- `scripts/security/install-tool.sh`
- `scripts/security/tool-versions.env`
- `scripts/security/secret-allowlist.txt`
- `scripts/security/trufflehog-exclude.txt`

**Approach:**
- Copy the files and adjust paths.
- The exclude list covers the vendored `public/stockfish.wasm.js` and `public/stockfish.wasm`.
- The allowlist starts empty, with only its header.
- Rewrite the tests from vitest `describe/it/expect` to `node:test` and `node:assert/strict`, keeping every case.

**Patterns to follow:** the swap-frontend versions of each file (authoritative source).

**Test scenarios:**
- A raw TruffleHog JSON line with `Raw`, `RawV2`, `Redacted` and `ExtraData` yields a record with only detector, decoder, verified, file, line and commit.
- An allowlist entry `detector|file|commit-prefix` drops the matching finding; `*` matches any commit.
- A non-JSON log line is skipped. A `{`-prefixed unparsable line is an error (non-zero exit).
- `--summary` exits 1 when findings are present and 0 when empty, and never prints a secret value.

**Verification:**
- `npm run test:security` passes.
- `scan-secrets.sh --all` on this repo exits 0 locally.

### U4. Node end-of-life check

**Goal:** Warn when the `.nvmrc` Node major is end-of-life or close to it.

**Requirements:** R11 (runtime part)

**Dependencies:** U2 (`.nvmrc` exists on the base branch)

**Files:**
- `scripts/security/node-eol.mjs`
- `scripts/security/node-eol.test.mjs`

**Approach:**
- Port swap-frontend's `node-eol.mjs` and drop `dockerfileMajors` and the Dockerfile read.
- Keep the warn window (180 days), the GitHub annotation output and the "unavailable" status when endoflife.date is unreachable.
- The script never fails the build.

**Test scenarios:**
- `parseMajor` accepts `24`, `v24` and `24.11.0`, and rejects `lts/*` (null).
- A release with an EOL date in the past gives an error annotation. An EOL date within 180 days gives a warning. A later date gives no annotation.
- A fetch failure gives status `unavailable` and exit 0.

**Verification:** the tests pass, and running the script locally prints the Node 24 status.

### U5. CI workflow

**Goal:** Add the push/PR checks with a hardened trust model.

**Requirements:** R5, R6, R7, R8, R21, R22, R23; AE1, AE3, AE4

**Dependencies:** U3

**Files:**
- `.github/workflows/ci.yml`
- `.github/dependency-review-config.yml`
- `scripts/security/exceptions-sync.test.mjs`
- `package.json` (`test:security` script)

**Approach:**
- Triggers: `pull_request` and `push`, with `branches: [main]` for push. PR checks run for any base branch, so the stacked PR is checked too.
- Top-level `permissions: contents: read`. Concurrency cancels superseded PR runs, never push runs, as in swap-frontend.
- Job `build`: checkout (SHA-pinned, `persist-credentials: false`), setup-node from `.nvmrc` with npm cache, `npm ci`, lint, `tsc -b`, `vite build`, `npm run test:security` (this includes the exception-list sync check).
- Job `secrets`: full-depth checkout, `install-tool.sh trufflehog`, then the same range logic as swap-frontend's `secrets` job, calling `scan-secrets.sh --range`.
- Job `dependency-review`: runs on `pull_request` only, uses `actions/dependency-review-action` (SHA-pinned) with `config-file` pointing at the dependency-review config. The config holds `fail-on-severity: high` and `allow-ghsas` mirroring `unfixable-advisories.txt`.
- Job names are stable (`build`, `secrets`, `dependency-review`) because R9 references them.

**Test scenarios (exceptions-sync):**
- Every GHSA ID in `unfixable-advisories.txt` is present in `allow-ghsas`, and every `allow-ghsas` entry is listed in the advisories file.
- Every advisories entry has a matching trivyignore line (CVE or GHSA ID).
- Empty lists on all three sides pass.

**Patterns to follow:** swap-frontend `.github/workflows/ci.yml` (`build-test` and `secrets` jobs, header comments, pin style).

**Test scenarios:**
- Covers AE4: the CI PR's own run is green on all three jobs.
- Covers AE1: a throwaway PR that downgrades a package to a known High-vulnerable version fails `dependency-review` and names the GHSA. This is verified manually after the PRs are open and not committed.
- Covers AE3: a CI run on a commit containing a fake but structurally valid key fails `secrets`, and the log shows the detector and file only. This is verified with a test branch that is deleted afterwards.

**Verification:** all three jobs pass on the CI PR. No workflow uses `pull_request_target`, and no third-party action is referenced by tag.

### U6. Nightly security workflow

**Goal:** Scan `main` nightly, with independent job statuses.

**Requirements:** R11, R12, R13; AE2

**Dependencies:** U3, U4

**Files:**
- `.github/workflows/security-nightly.yml`
- `scripts/security/trivy.yaml`
- `scripts/security/trivyignore`

**Approach:**
- Triggers: `schedule` (daily, off-minute) and `workflow_dispatch`. Top-level `contents: read`. No issue-writing job.
- `deps`: checkout `main`, install Trivy, cache the vulnerability DB per day, run a filesystem scan of the repo root restricted to vulnerabilities at HIGH and CRITICAL with `--include-dev-deps --ignore-unfixed --exit-code 1`, passing the config and ignore files explicitly. vite and the build toolchain are devDependencies, which Trivy skips by default. A second, non-failing Trivy step without `--ignore-unfixed` (`--exit-code 0`) lists unfixable and ignored High/Critical advisories in the log (R13).
- `secrets-history`: full-depth checkout, then `scan-secrets.sh --all`.
- `node-eol`: setup-node is not needed; plain `node` on the runner runs `node-eol.mjs`.
- No job writes anything except its log.

**Patterns to follow:** swap-frontend `.github/workflows/security-nightly.yml` (scan job, explicit `TRIVY_FLAGS`, DB cache), minus the image, compose and sync parts.

**Test scenarios:**
- A manual `workflow_dispatch` run after merge is green on all three jobs against the green baseline.
- Covers AE2: by construction, PR workflows never run Trivy on existing `main` dependencies.

**Verification:** `actionlint` (if available) or a dry review shows valid syntax, and the first dispatch after merge passes.

### U7. Pre-push hook

**Goal:** Install a local TruffleHog pre-push hook automatically via `npm install`.

**Requirements:** R14, R15, R16; AE3

**Dependencies:** U3

**Files:**
- `.githooks/pre-push`
- `package.json` (`prepare` script)

**Approach:**
- Port swap-frontend's hook verbatim.
- Add `"prepare": "git rev-parse --is-inside-work-tree >/dev/null 2>&1 && git config core.hooksPath .githooks || true"` so `npm ci` in CI or outside git does not fail.

**Test scenarios:**
- With TruffleHog installed, pushing a commit containing a test secret to a scratch remote is blocked with exit 1. The secret value is not printed.
- With TruffleHog absent from PATH, the push proceeds with the install-hint warning.
- A branch-deletion push scans nothing and succeeds.

**Verification:** after `npm install`, `git config core.hooksPath` is `.githooks`, and the scenarios above behave as described (verified manually, with no commit left behind).

### U8. Dependabot, CODEOWNERS and security docs

**Goal:** Configure update PRs and document the setup, admin steps and secret response.

**Requirements:** R17, R18, R19 (setting), R20, R25; operational parts of R9, R10, R24

**Dependencies:** U5, U6, U7

**Files:**
- `.github/dependabot.yml`
- `.github/CODEOWNERS`
- `docs/security/ci-security.md`
- `README.md` (short "Security & CI" pointer)

**Approach:**
- Dependabot: the `npm` ecosystem at `/` and `github-actions` at `/`, both weekly on Monday. Minor and patch updates are grouped. Commit prefixes are `chore(deps)` and `ci`. There is no auto-merge.
- CODEOWNERS covers `.github/`, `.githooks/` and `scripts/security/`.
- The doc adapts swap-frontend's `ci-security.md` and covers:
  - what runs when,
  - redaction rules,
  - how to maintain `unfixable-advisories.txt` and the dependency-review config together,
  - how to bump the tool pins,
  - secret response (any detected secret is rotated immediately, R25),
  - the 60-day schedule auto-disable,
  - the one-time admin settings: R10 and R24 (applied by U9), and R9 to apply after the first `main` run. R9 includes the required checks `build`, `secrets` and `dependency-review`, admin enforcement, no force-push or deletion, and no required approvals.

**Test expectation:** none, since this is config and docs only.

**Verification:** GitHub validates `dependabot.yml` after merge (the Insights → Dependency graph → Dependabot tab shows no config errors).

### U9. Apply repository security settings

**Goal:** Turn on the free native protections now, and record what is left for after merge.

**Requirements:** R10, R24; R9 deferred to post-merge

**Dependencies:** none (repo-level). Run it after the PRs are open.

**Files:** none

**Approach:**
- Use the `gh api` repository endpoints to enable vulnerability alerts, automated security fixes, secret scanning and secret-scanning push protection: `PUT /repos/{o}/{r}/vulnerability-alerts`, `PUT /repos/{o}/{r}/automated-security-fixes`, and `PATCH /repos/{o}/{r}` with `security_and_analysis`.
- Set fork-PR approval to all external contributors with `PUT /repos/{o}/{r}/actions/permissions/fork-pr-contributor-approval`.
- Read each setting back to confirm it.
- R9 branch protection is not applied here, because the checks must have run on `main` first. It stays a documented admin step in `docs/security/ci-security.md`.

**Test expectation:** none, since these are settings only.

**Verification:** a `gh api` read-back shows each setting enabled.

---

## Scope Boundaries

Carried from origin: no testnet removal, no test runner for app code, no issues for findings, no container scanning, no CodeQL/SAST, no Dependabot auto-merge, no deployment automation.

### Deferred to Follow-Up Work
- Applying branch protection (R9) once the CI PR is merged and the checks exist on `main`.
- A manual `workflow_dispatch` of the nightly workflow after merge, to confirm AE2's baseline.
- Removing the testnet code. Fixing its lint errors in U1 is minimal and does not preserve or extend it.

---

## Risks & Dependencies

| Risk | Mitigation |
|---|---|
| The semver-major `@goblinhunt/cosmes` fix breaks wallet integration | Evaluate in U2. If it breaks, record its advisories as unfixable with a reason instead of forcing the upgrade |
| The in-range vite and react-router bumps change behavior in an app with no tests | Manual smoke check (R3). The updates stay within the current majors |
| The exception copies (`allow-ghsas`, trivyignore) drift from `unfixable-advisories.txt` | A `node:test` sync check in the `build` job fails on drift |
| A PR edits its own gate config (allowlist, exclude list, exceptions, workflows) | CODEOWNERS is advisory with one maintainer and no required approvals. `ci-security.md` carries a review checklist for PRs touching `.github/`, `.githooks/` and `scripts/security/` |
| A Trivy release is compromised again | Pinned version plus sha256 verification. Never use the Trivy actions |
| Settings API calls need admin scope | U9 reports any call that fails, and the doc lists manual UI steps as a fallback |

---

## Sources & Research

- Origin: `docs/brainstorms/2026-12-09-ci-security-scanning-requirements.md`
- Reference implementation: swap-frontend's `.github/workflows/ci.yml`, `.github/workflows/security-nightly.yml`, `.github/dependabot.yml`, `.github/CODEOWNERS`, `.githooks/pre-push`, `scripts/security/*` and `docs/security/ci-security.md`
- Local baseline: the `npm audit` and `npm outdated` output, and the ESLint error list across the 9 files in U1
