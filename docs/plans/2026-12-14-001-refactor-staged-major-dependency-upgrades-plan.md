---
title: "refactor: Staged major dependency upgrades with a UI test safety net"
type: refactor
date: 2026-12-14
---

# refactor: Staged major dependency upgrades with a UI test safety net

## Summary

This plan replaces Dependabot PR #49 with a series of small pull requests that can each be reverted on their own. Browser tests come first and record today's behavior. The upgrades follow: remove MUI, TypeScript 6, `eslint-plugin-react-hooks` 7 with all 27 errors fixed, ESLint 10, `react-chessboard` 5, and Vite 8. TypeScript 7 waits for `typescript-eslint` support.

---

## Problem Frame

PR #49 bundles 11 major updates and fails at `npm ci`, because `typescript-eslint` 8.75 requires `typescript <6.1.0` and the PR installs 7.0.2. Build and lint never ran on it, so the failure hides the other breakages.

A trial of each upgrade in a scratch copy covered install, typecheck, lint and build. The running app was not tested.

| Upgrade | Trial result |
|---|---|
| MUI 7 → 9 | Nothing in `src/` imports `@mui/*` or `@emotion/*`. The build passes without the four packages. |
| TypeScript 5.8 → 6.0.3 | Typecheck, lint and build pass with no code changes on the current toolchain. |
| `eslint-plugin-react-hooks` 5 → 7 | 27 errors in 17 files. The result is the same under ESLint 9 and 10. |
| ESLint 9 → 10 | Adds no errors beyond the 27. |
| `react-chessboard` 4 → 5 | One `<Chessboard>` usage needs the new API, and four type imports no longer resolve. |
| Vite 6 → 8 | The build passes, but JS grows from 1,107 KB (290 KB gzip) to 4,938 KB (569 KB gzip). |

The repository has no UI tests. The lint fixes change effect logic in wallet, game and engine code, so they need a safety net before they start.

---

## Requirements

**Test safety net**

- R1. Browser tests cover these flows against the built app: connect and restore the wallet, create a game, join a game, move and promote, resign, accept a draw, settle a timeout, claim a reward, browse history, chat, engine analysis, and profiles and names.
- R2. The tests pass on the unmodified application code before any upgrade merges.
- R3. The tests never contact a real chain, wallet, chat or font server. An unexpected outside request fails the test.
- R4. The tests run in CI on every pull request and every push to `main`.

**Upgrades**

- R5. Every major in PR #49 except TypeScript 7 is adopted, or removed when unused. Vite 8 and `plugin-react` 6 are excepted if they fail R8.
- R6. All 27 `react-hooks` 7 errors are fixed in code. No rule is downgraded, disabled or suppressed inline.
- R7. The upgrades do not change what the user sees or can do, and do not drop supported browsers. U5 names one intended exception.
- R8. Vite 8 merges only if the main JS bundle is at most 319 KB gzip, which is 10% above today's 290 KB.

**Process**

- R9. Each upgrade is a separate pull request that passes CI and can be reverted on its own. Once U10 enforces `react-hooks` 7, a revert of U5 or U6 needs a revert of U10 first. Once U7 has landed, U7 must be reverted too, because `react-hooks` 5 does not accept ESLint 10 as a peer.
- R10. Dependabot stops proposing TypeScript versions that `typescript-eslint` does not support.

---

## Key Technical Decisions

- **Browser tests with Playwright, not component tests.** Tests that use only the rendered page stay valid when the board library and the bundler change. They also catch a bundle that builds but does not run.
- **Fake at the network and `window.keplr` boundary.** Outside traffic passes through LCD `fetch` calls, Tendermint JSON-RPC, the chat REST and WebSocket endpoints, and the Keplr extension object. Two static hosts come on top: Google Fonts, and `chessboardjs.com` for the promotion images. Faking there needs no change to application code and keeps the real `@goblinhunt/cosmes` code under test.
- **Encode RPC replies with the app's own protobuf classes.** `@goblinhunt/cosmes/protobufs` imports cleanly in Node, so the fixtures build real account, simulate and transaction responses with it.
- **Select board squares by `data-square`.** `react-chessboard` 4 and 5 both render this attribute. Other elements are selected by role, label or visible text.
- **Build the tests' own bundle with pinned settings.** Vite bakes `VITE_*` values into the bundle, and a developer's `.env` points the chat at real servers. A committed `.env.e2e` mode file overrides it. Building on every run also rules out testing a stale bundle.
- **Serve tests from a separate Vite config.** `vite-plugin-mkcert` applies to Vite's `serve` command and would try to install a local certificate authority in CI. The test server uses plain HTTP on `localhost`, which browsers treat as a secure context.
- **Fix the hooks errors before ESLint 10.** `react-hooks` 7.1 supports ESLint 9. Separating the two keeps the risky code change apart from the mechanical tool bump.
- **Fix effects by pattern, not one by one.** Four patterns cover almost all cases (see the table below). A fix that only hides the `setState` call from the linter, for example behind a timer or microtask, is not acceptable.
- **Redirect the `cosmes` protobuf entry point to its SDK47 module under Vite 8.** This entry point can switch between two SDK versions at runtime and therefore references every message of both. Rollup drops the unused assignments and Rolldown keeps them. The app sets no `sdkVersion`, so it always uses SDK47. In the trial, the redirect brought the bundle to 965 KB (263 KB gzip) with the browser target below. The redirected bundle was built but not run.
- **The redirect fails the build when it does not match.** If a later `cosmes` release moves or reshapes that file, the build must stop instead of silently shipping a 5 MB bundle.
- **Keep Vite 6's browser target.** Vite 8's default target emits media queries such as `(width<=600px)` and newer JS syntax, which older phones cannot read. The trial build with the old target contains neither.
- **Ignore TypeScript `>=6.1.0` in Dependabot, not only 7.x.** The supported range ends below 6.1.0, so a future 6.1 would break `npm ci` in the same way.

---

## High-Level Technical Design

### Delivery order

```mermaid
flowchart TB
  U1[U1 Test harness and fakes] --> U2[U2 Flow tests on current code]
  U2 --> U3[U3 Remove MUI and Emotion]
  U2 --> U4[U4 TypeScript 6 and Dependabot ignore]
  U2 --> U5[U5 Hooks fixes: core]
  U5 --> U6[U6 Hooks fixes: pages]
  U6 --> U10[U10 react-hooks plugin 7]
  U10 --> U7[U7 ESLint 10 and globals]
  U10 --> U8[U8 react-chessboard 5]
  U3 --> U9[U9 Vite 8 and plugins]
  U4 --> U9
  U7 --> U9
  U8 --> U9
  U9 --> gate{JS at most 319 KB gzip?}
  gate -->|yes| merge[Merge]
  gate -->|no| stay[Stay on Vite 6, ignore newer majors]
```

### Test boundary

```mermaid
flowchart LR
  T[Playwright test] --> P[Built app in Chromium]
  P -->|window.keplr| K[Fake Keplr]
  P -->|LCD smart queries, balances| L[Fake LCD]
  P -->|JSON-RPC: account, simulate, broadcast, tx| R[Fake RPC]
  P -->|REST and WebSocket| C[Fake chat]
  L --- S[(Scenario state)]
  R --- S
  C --- S
  P -->|fonts, promotion images| F[Local stubs]
  P -->|anything else| X[Test fails]
```

A broadcast changes the scenario state, and the next LCD poll returns it. This lets a test follow a move from the click to the confirmed position.

### Fix patterns for the 27 errors

| Pattern | Use when | Sites |
|---|---|---|
| Derive during render | State only mirrors props or other state | `src/Join.tsx` (message), `src/ProfileView.tsx` (missing address), `src/Profile.tsx` (name format errors), `src/Create.tsx` (empty search results) |
| Reset by key or by stored previous value | State must restart when an input changes | `src/components/ChessBoard/ChessBoard.tsx` (selection on new FEN), `src/TurnIndicator.tsx` (two clocks), `src/Profile.tsx` (form), `src/Create.tsx` (recipient from URL) |
| Set state only from async results | The effect loads data | `src/JoinRoute.tsx`, `src/LeaderboardPage.tsx`, `src/Play.tsx`, `src/WalletProvider.tsx`, `src/hooks/useNameService.ts` (own profile), `src/hooks/useOnChainGame.ts`, `src/components/AddressDisplay.tsx` |
| Move the write to the event that causes it | The effect reacts to an event or external object | `src/Game.tsx` (evaluation cache), `src/hooks/useStockfish.ts` (worker error, two refs), `src/hooks/useChatService.ts` (disconnect on disable) |

The remaining six errors are not `setState` calls:

- `src/Play.tsx` and `src/MyGames.tsx` read `Date.now()` in a function called during render. Capture the time when the list loads and compute the relative times from it.
- `src/hooks/useNameService.ts` uses `resolveAddresses` before its declaration, which causes two errors.
- `src/Game.tsx` has two `useMemo` calls whose dependencies the compiler cannot match.

---

## Output Structure

```text
e2e/
  playwright.config.ts
  vite.preview.config.ts
  tsconfig.json
  fixtures/
    app.ts          # test fixture: page, fakes, network guard
    scenario.ts     # games, profiles, balances and messages
    keplr.ts
    lcd.ts
    rpc.ts
    chat.ts
  tests/
    smoke.spec.ts
    wallet.spec.ts
    create-join.spec.ts
    game.spec.ts
    chat.spec.ts
    engine.spec.ts
    lists-profile.spec.ts
```

---

## Implementation Units

### Phase 1: Safety net

### U1. Test harness, fakes and CI job

**Goal:** Run one browser test against the built app, locally and in CI, with every outside system faked.

**Requirements:** R1, R3, R4

**Dependencies:** none

**Files:**
- `e2e/playwright.config.ts`, `e2e/vite.preview.config.ts`, `e2e/tsconfig.json` (new)
- `e2e/fixtures/*.ts` (new)
- `e2e/tests/smoke.spec.ts` (new)
- `.env.e2e` (new)
- `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `.gitignore`
- `.github/workflows/ci.yml`
- `docs/security/ci-security.md`, `README.md`

**Approach:**
- Add `@playwright/test` and `@types/node`.
- The `test:e2e` script builds in `e2e` mode into the git-ignored `dist-e2e/` and serves that directory.
- `.env.e2e` sets `VITE_NETWORK_ID` to `rebel-2` and the four `VITE_CHAT_*` values to the defaults in `src/config.ts`.
- Use Chromium only.
- The fake Keplr object returns a fixed address and public key, plus signature bytes of the right length. No private key exists in the repository, so the secret scan stays quiet.
- The fake LCD decodes the base64 smart query from the URL and answers by message name.
- The fake RPC answers `abci_query` by path, `broadcast_tx_sync`, and the transaction lookup that `pollTx` uses.
- The network guard fails the test on any request that no fake handles. It answers the Google Fonts stylesheet with an empty response and `https://chessboardjs.com/img/chesspieces/**` with a placeholder image.
- Add a separate `e2e` job to `ci.yml` with the same pinned actions, read-only permissions and `persist-credentials: false` as `build`.
- Traces and screenshots are world-readable on this public repository. Upload them only on failure, with short retention. They contain only fake data.
- Give `e2e/` its own ESLint block, because the React hooks rules misread the `use` callback of Playwright fixtures.

**Patterns to follow:** the job layout in `.github/workflows/ci.yml`, and the review rules in `docs/security/ci-security.md`.

**Test scenarios:**
- The home page renders with its navigation and without console errors.
- Each route in `src/App.tsx` loads directly by URL without an uncaught error.
- A request to an unfaked host makes the test fail and names the URL.

**Verification:**
- The `e2e` job passes on the pull request and runs without access to real services.
- The `secrets` and `dependency-review` jobs stay green.

### U2. Flow tests on the current code

**Goal:** Record today's behavior of every flow that the later units touch.

**Requirements:** R1, R2

**Dependencies:** U1

**Files:**
- `e2e/tests/wallet.spec.ts`, `e2e/tests/create-join.spec.ts`, `e2e/tests/game.spec.ts`, `e2e/tests/chat.spec.ts`, `e2e/tests/engine.spec.ts`, `e2e/tests/lists-profile.spec.ts` (new)
- `e2e/fixtures/scenario.ts`, `e2e/fixtures/rpc.ts`, `e2e/fixtures/lcd.ts`, `e2e/fixtures/chat.ts`, `e2e/fixtures/keplr.ts`, `e2e/fixtures/app.ts`

**Execution note:** Characterization first. Change no application code in this unit. If a test exposes an existing bug, record the current behavior and report the bug separately.

**Approach:**
- Extend the fake chain first. U1's `Scenario.execute` accepts only plain moves and rejects finished games. U2 models create, join, resign, the draw accept and claim, timeout settlement, reward claim and the name-service save. Each handler cites the contract source in `../brute-move-contracts` that it imitates. A helper seeds finished games (winner, result, final position) without playing them out.
- The fake transaction lookup returns the events the broadcast produced. Create needs a `wasm` event with `game_id`, and Join needs an `instantiate` event with `_contract_address`. `Scenario.execute` records them per transaction.
- Error-path tests request failures through explicit switches on the scenario, which the fakes check. They never rely on an unhandled request, because the network guard fails those. The worker-load failure uses a test-local route that answers the worker script with 404.
- A fixture can hold back the reply to a matching request until the test releases it. U5 and U6 need this for their race scenarios.
- The scenario keeps its own `now`, which the test sets together with the page clock. Game timestamps use it, and `game_info` subtracts the elapsed time from the side to move, as the contract does.
- Use Playwright's clock control for countdowns and the 5-second polls instead of waiting in real time. Let the clock run during broadcasts, because `cosmes` and the board rely on timers.
- Engine tests run the real Stockfish worker. They assert on the first evaluation, except the move-quality test, which needs depth 12.
- Read square highlights from the child of the `data-square` element. Both board versions style that child.

**Test scenarios:**

*Wallet*
- Choosing "Keplr Extension" connects and shows the fake address.
- Reloading after a connection restores the wallet without the dialog.
- Rejecting the connection shows the error toast and stays disconnected.
- A failed restore clears the stored wallet type.
- An account change in Keplr switches the displayed address.

*Create and join*
- Creating a game broadcasts the chosen stake, color and time control.
- `/create?recipient=<address>` fills in the recipient.
- Typing a name of two or more characters shows matching profiles. Clearing it hides them.
- Joining broadcasts and navigates to the new game address.
- The join page shows the right message for each case: own challenge, challenge for someone else, color conflict, insufficient balance.
- Changing from a conflicting to a valid color removes the message.

*Game*
- Clicking `e2` marks its legal targets. Clicking `e4` broadcasts `e2e4`.
- The board shows the move at once and keeps it after the next poll.
- A rejected broadcast returns the piece to its square and shows the error.
- Clicking an illegal target clears the selection and broadcasts nothing.
- A pawn on the last rank opens the piece choice. Choosing a knight broadcasts a move ending in `n`.
- The player cannot move on the opponent's turn or while viewing history.
- A new position from polling clears the current selection.
- History buttons step through positions. A new opponent move updates the move counter.
- The board is oriented for Black when the connected player is Black.
- Both clocks show their remaining time, only the active one counts down, and a poll resynchronizes them.
- Resigning broadcasts and shows the finished game.
- Accepting an open draw offer broadcasts and shows the draw.
- Settling a timed-out game broadcasts and refreshes the state.
- The winner can claim the reward while the contract holds a balance. The loser cannot, and neither can the winner of an empty contract.
- A finished game shows its result. An invalid game address shows "not found".

*Chat*
- Connecting signs the challenge, opens the socket and shows the history.
- A sent message appears once. An incoming message appears once even when delivered twice.
- A failed challenge shows the error state and allows a retry.
- Switching the wallet account disconnects the chat and clears its messages.

*Engine*
- Enabling the engine on a finished game shows an evaluation and a best move.
- Stepping to another position starts a new analysis for that position.
- After two consecutive positions each reach depth 12, the panel shows the move quality and the best move.
- Disabling the engine clears the evaluation. Enabling it again works.
- A worker that fails to load shows the error text.

*Lists and profile*
- The open-games list reloads when the period or mode changes, and shows relative times.
- The leaderboard loads its first page, then appends the next one on "load more".
- My Games shows ongoing, finished, sent and incoming entries.
- Addresses resolve to display names. An unknown address stays shortened.
- The profile form fills from the chain. Each invalid name shows its specific error.
- Saving broadcasts and updates the displayed name. A failed save keeps the form content.

**Verification:**
- All tests pass on unmodified application code, three times in a row in CI.
- Breaking a covered behavior on purpose, such as the rollback after a failed move, makes a test fail.

### Phase 2: Low-risk upgrades

### U3. Remove MUI and Emotion

**Goal:** Drop four unused packages and their leftover styles.

**Requirements:** R5, R7, R9

**Dependencies:** U2

**Files:** `package.json`, `package-lock.json`, `src/Main.css`

**Approach:** Remove `@mui/material`, `@mui/icons-material`, `@emotion/react` and `@emotion/styled`, and the `.Mui*` rules in `src/Main.css`.

**Test expectation:** none, since no code uses the packages. The existing suite covers regressions.

**Verification:** CI passes, and the lockfile contains no `@mui` or `@emotion` package.

### U4. TypeScript 6 and Dependabot ignore

**Goal:** Move to the newest TypeScript that `typescript-eslint` supports, and stop unsupported proposals.

**Requirements:** R5, R9, R10

**Dependencies:** U2

**Files:** `package.json`, `package-lock.json`, `.github/dependabot.yml`, `docs/security/ci-security.md`

**Approach:**
- Set `typescript` to `~6.0.3`.
- Ignore `typescript` `>=6.1.0` in the npm block, with a comment that names the `typescript-eslint` peer range as the condition for removal.
- Mention the ignore in the Dependabot section of the security document.

**Test expectation:** none, since this is tooling only.

**Verification:** Lint, typecheck and build pass with no source changes.

### Phase 3: Hooks errors

### U5. Fix hooks errors in core logic

**Goal:** Fix the errors in wallet, chain, engine, chat, name and board code without changing behavior, except for the one intended exception below.

**Requirements:** R6, R7, R9

**Dependencies:** U2

**Files:** `src/WalletProvider.tsx`, `src/Game.tsx`, `src/TurnIndicator.tsx`, `src/components/ChessBoard/ChessBoard.tsx`, `src/components/AddressDisplay.tsx`, `src/hooks/useOnChainGame.ts`, `src/hooks/useStockfish.ts`, `src/hooks/useChatService.ts`, `src/hooks/useNameService.ts`, and the matching `e2e/tests/*.spec.ts`

**Execution note:** Work one file at a time and run its flow tests after each. Lint with `react-hooks` 7 locally. The plugin version in `package.json` changes in U10.

**Approach:** Apply the patterns from the table. These points need care:
- `src/WalletProvider.tsx`: the first render must already show the restoring state, as it does now after the effect.
- `src/hooks/useOnChainGame.ts`: a slow history response must not overwrite a newer one, and must not arrive after the game address has changed.
- `src/hooks/useStockfish.ts`: `analyze` must keep its stable identity, because `src/Game.tsx` depends on it.
- `src/Game.tsx` evaluation cache: `useStockfish` reports each evaluation together with the position it analyzed, and the cache is written from that report at depth 12 or more.
- `src/TurnIndicator.tsx`: keep the two current rules. The central badge resets only when `secLeft` changes. The two player clocks reset on every poll response, so compare `remainingTimes` by reference.
- `src/components/AddressDisplay.tsx`: a late response for a previous address must not replace the current name.

**Intended exception to R7:** today, the previous position's evaluation can be stored under the new position, which can produce a wrong move-quality label. The new cache write removes this bug.

**Patterns to follow:** the `mounted` guard in the polling effect of `src/hooks/useOnChainGame.ts`.

**Test scenarios:**
- All U2 wallet, game, chat and engine tests pass unchanged.
- Switching from game A to game B while A's history is still loading shows only B's moves.
- Changing the displayed address while the first name is loading shows the second name.
- Stepping to a new position never stores the old position's evaluation for it.
- A poll that repeats the same remaining times still resynchronizes the player clocks.
- Disabling the engine during an analysis leaves no stale evaluation after it is enabled again.

**Verification:**
- `react-hooks` 7 reports no errors in these files, and no new disable comment exists.
- The manual pass below is complete.

### U6. Fix hooks errors in pages

**Goal:** Fix the remaining errors without changing behavior.

**Requirements:** R6, R7, R9

**Dependencies:** U5

**Files:** `src/Create.tsx`, `src/Join.tsx`, `src/JoinRoute.tsx`, `src/LeaderboardPage.tsx`, `src/MyGames.tsx`, `src/Play.tsx`, `src/Profile.tsx`, `src/ProfileView.tsx`, and the matching `e2e/tests/*.spec.ts`

**Approach:**
- Apply the patterns from the table.
- Loading indicators must still appear when a filter or mode changes, not only on the first load.
- The profile form must not discard unsaved input when the profile refreshes with the same content.

**Test scenarios:**
- All U2 create, join, list and profile tests pass unchanged.
- Switching the period twice quickly shows only the result of the second choice.
- Switching the mode shows the loading state, then the new mode's entries.

**Verification:**
- A local lint with `react-hooks` 7 reports zero errors in the whole repository. Check for errors that appear only after the first ones are fixed.
- The manual pass below is complete.

### U10. Enforce react-hooks 7

**Goal:** Make version 7 the enforced version in a pull request of its own.

**Requirements:** R5, R6, R9

**Dependencies:** U6

**Files:** `package.json`, `package-lock.json`

**Approach:** Upgrade `eslint-plugin-react-hooks` to 7.1. Keeping this apart from the fixes allows a fast rollback of U5 or U6.

**Test expectation:** none, since this is tooling only.

**Verification:** CI lint passes with zero errors and at most 8 warnings.

### Phase 4: Remaining majors

### U7. ESLint 10 and globals 17

**Goal:** Finish the lint toolchain upgrade.

**Requirements:** R5, R9

**Dependencies:** U10

**Files:** `package.json`, `package-lock.json`, and `eslint.config.js` if needed

**Approach:** Upgrade `eslint`, `@eslint/js` and `globals` together.

**Test expectation:** none, since this is tooling only.

**Verification:** Lint reports zero errors and the same warnings as before.

### U8. react-chessboard 5

**Goal:** Move the board to the version 5 API with the same look and behavior.

**Requirements:** R5, R7, R9

**Dependencies:** U10

**Files:** `src/components/ChessBoard/ChessBoard.tsx`, `src/components/ChessBoard/ChessBoard.css`, `src/Game.tsx`, `src/hooks/useChessGame.ts`, `src/hooks/useOnChainGame.ts`, `package.json`, `package-lock.json`, `e2e/tests/game.spec.ts`

**Approach:**
- Take the `Square` type from `chess.js`, which `ChessBoard.tsx` already uses.
- Pass the settings through the new `options` prop.
- Version 5 has no board width setting. Size the wrapper instead, so the board and the evaluation bar keep the same height.
- The click handler now receives the piece as an object or `null`. Adapt the color check.
- Keep dragging disabled, and keep the current arrow-drawing and animation behavior.
- Replace the `'start'` fallbacks in `ChessBoard.tsx` and `useOnChainGame.ts` with the full starting position. Version 5 would parse `'start'` as a position string.
- Take before-and-after screenshots by hand. They are not part of the suite.

**Test scenarios:**
- All U2 game tests pass without selector changes.
- Tapping on a touch device selects and moves a piece. Version 5 handles taps in separate code.
- Dragging a piece does not move it.
- At a phone and a desktop width, the board stays square, fits its frame, and matches the height of the evaluation bar.
- Captures, check and the last move keep their square highlights.

**Verification:** CI passes, before-and-after screenshots match at both widths, and the manual pass below is complete.

### U9. Vite 8 and plugins

**Goal:** Upgrade the bundler without growing the download.

**Requirements:** R5, R7, R8, R9

**Dependencies:** U3, U4, U7, U8

**Files:** `package.json`, `package-lock.json`, `vite.config.ts`, `e2e/vite.preview.config.ts`, `README.md` if the local setup changes; `.github/dependabot.yml` only if the gate fails

**Approach:**
- Upgrade `vite`, `@vitejs/plugin-react` and `vite-plugin-mkcert` together.
- Add the SDK47 redirect for the `cosmes` protobuf entry point as a small plugin. It also provides the version helper functions that `cosmes` imports from that file.
- Set `build.target` to Vite 6's default list: `es2020`, `edge88`, `firefox78`, `chrome87`, `safari14`.
- The plugin stops the build when it never matches, or when the original file no longer defaults to SDK47.
- Report the upstream cause to the `cosmes` fork. A fix there removes the need for the plugin.
- If the gate fails, close the pull request and ignore `vite` `>=7` and `@vitejs/plugin-react` `>=6` in Dependabot, with the reason. Land `vite-plugin-mkcert` 2 on its own, since it supports Vite 6.

**Test scenarios:**
- The full suite passes against the Vite 8 build. The wallet and broadcast tests matter most, since they run through the redirected code.
- With the redirect pattern broken on purpose, the build fails with a clear message.

**Verification:**
- The main JS file is at most 319 KB gzip with the browser target set.
- The built CSS contains no range media queries such as `(width<=600px)`.
- `npm run dev` serves over HTTPS with the local certificate, and the wallet connects.

---

## Manual Pass

The fakes cannot prove that real signing, WalletConnect or the live chat server work. Before merging U5, U6, U8 and U9, run this once on `rebel-2`:

1. Connect with the Keplr extension, reload, and switch accounts.
2. Connect with WalletConnect.
3. Create a game, join it from a second account, and play two moves each.
4. Exchange chat messages.
5. Resign one game and claim the reward as the winner.
6. Open a finished game and run the engine.

---

## Scope Boundaries

**Not in this plan**

- TypeScript 7.
- The 8 existing `exhaustive-deps` warnings.
- New features and visual changes.
- Tests against a live testnet, and browsers other than Chromium.

### Deferred to Follow-Up Work

- Remove the dependencies `chess` and `jsonwebtoken`, which no file in `src/` or `scripts/` imports. The package `chess.js` is a different one and stays.
- Serve the promotion images locally instead of from `chessboardjs.com`.
- Split the main bundle and shrink the two large images (2.4 MB and 4.7 MB).

---

## Risks & Dependencies

| Risk | Mitigation |
|---|---|
| A hooks fix changes timing that the tests do not see | Small pull requests, race scenarios in U5 and U6, manual pass |
| The tests are flaky and lose trust | Controlled clock, no real network, three consecutive green runs before U2 merges |
| The fakes drift from the real contracts | Record the response shapes from `rebel-2` once, and note the date in `e2e/fixtures/scenario.ts` |
| The SDK47 redirect breaks if the chain moves to SDK53 | The plugin comment names the condition. Setting `sdkVersion` on a chain means removing the redirect |
| Dependabot recreates or rebases #49 during the work | Leave #49 open and unmerged. It shrinks as each major lands |

---

## Operational Notes

- Close #49 once all replacement pull requests exist. Dependabot may close it earlier on its own.
- After the first green `e2e` run on `main`, add `e2e` to the required checks in the branch rules. This is an admin step. `docs/security/ci-security.md` lists the required checks and changes in U1.
- `HELP-ME-player-clocks.md` describes a two-clock display. `src/TurnIndicator.tsx` and `src/Game.tsx` already contain it, so it does not block this plan.

---

## Assumptions

- The default `rebel-2` build represents production closely enough. `columbus-5` differs only in addresses and endpoints.
- One maintainer reviews and merges, so the units run mostly in sequence even where the diagram allows parallel work.
