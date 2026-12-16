import { advanceTime, connectWallet, expect, installClock, test } from '../fixtures/app.ts'
import { HIGHLIGHT, clickSquares, piece, square, squareStyle } from '../fixtures/board.ts'
import { GAME, ME, OPPONENT } from '../fixtures/scenario.ts'

const RPC = 'https://rebel-rpc.luncgoblins.com'

// After these moves White's pawn on b7 can take the rook on a8 and promote.
const BEFORE_PROMOTION = ['a2a4', 'b7b5', 'a4b5', 'a7a6', 'b5a6', 'c8b7', 'a6b7', 'b8c6']

const historyIndicator = (page: import('@playwright/test').Page) => page.locator('.board-history-indicator')
const sidebarClocks = (page: import('@playwright/test').Page) => page.locator('.game-sidebar .player-time')
const sidebarTimer = (page: import('@playwright/test').Page) => page.locator('.game-sidebar .timer-badge')

test.describe('moving', () => {
  test('a selected pawn marks its legal targets and moves on the second click', async ({ page, scenario }) => {
    scenario.addGame()
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await square(page, 'e2').click()
    expect(await squareStyle(page, 'e2')).toContain(HIGHLIGHT.selected)
    expect(await squareStyle(page, 'e3')).toContain(HIGHLIGHT.legalTarget)
    expect(await squareStyle(page, 'e4')).toContain(HIGHLIGHT.legalTarget)
    expect(await squareStyle(page, 'e5')).not.toContain(HIGHLIGHT.legalTarget)

    await square(page, 'e4').click()
    await expect.poll(() => scenario.executions.map((e) => e.msg)).toEqual([{ move: { uci: 'e2e4', offer_draw: false } }])
  })

  test('the board shows a move at once and keeps it after the next poll', async ({ page, scenario, network }) => {
    scenario.addGame()
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    const signing = network.hold((url) => url.origin === RPC)
    await clickSquares(page, 'e2', 'e4')
    await signing.requested
    // Nothing has reached the chain yet, and the board already shows the move.
    await expect(piece(page, 'e4', 'wP')).toBeVisible()
    expect(scenario.executions).toEqual([])
    signing.release()

    await expect(historyIndicator(page)).toHaveText('1 / 1')
    await advanceTime(page, scenario, 6)
    await expect(piece(page, 'e4', 'wP')).toBeVisible()
    await expect(piece(page, 'e2', 'wP')).toHaveCount(0)
  })

  test('an illegal target clears the selection and broadcasts nothing', async ({ page, scenario }) => {
    scenario.addGame()
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await clickSquares(page, 'e2', 'e5')
    expect(await squareStyle(page, 'e2')).not.toContain(HIGHLIGHT.selected)
    expect(await squareStyle(page, 'e4')).not.toContain(HIGHLIGHT.legalTarget)
    await expect(piece(page, 'e2', 'wP')).toBeVisible()
    await advanceTime(page, scenario, 6)
    expect(scenario.attempts).toEqual([])
  })

  test('a pawn on the last rank asks for the piece and promotes to it', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: BEFORE_PROMOTION })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await clickSquares(page, 'b7', 'a8')
    await expect(page.getByText('Promote Pawn')).toBeVisible()
    await page.locator('.promotion-piece img[alt="n"]').click()

    await expect.poll(() => scenario.executions.map((e) => e.msg)).toEqual([{ move: { uci: 'b7a8n', offer_draw: false } }])
    await expect(piece(page, 'a8', 'wN')).toBeVisible()
  })

  test('the player cannot select a piece on the opponent\'s turn', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: ['e2e4'] })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(historyIndicator(page)).toHaveText('1 / 1')

    await square(page, 'd2').click()
    expect(await squareStyle(page, 'd2')).not.toContain(HIGHLIGHT.selected)
    await square(page, 'e7').click()
    expect(await squareStyle(page, 'e7')).not.toContain(HIGHLIGHT.selected)
  })

  test('the player cannot move while viewing an earlier position', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(historyIndicator(page)).toHaveText('2 / 2')

    await page.getByTitle('Previous move').click()
    await expect(historyIndicator(page)).toHaveText('1 / 2')
    await square(page, 'd2').click()
    expect(await squareStyle(page, 'd2')).not.toContain(HIGHLIGHT.selected)
    await square(page, 'd4').click()
    await advanceTime(page, scenario, 6)
    expect(scenario.attempts).toEqual([])
  })

  test('a new position from polling clears the selection', async ({ page, scenario }) => {
    scenario.addGame()
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await square(page, 'g1').click()
    expect(await squareStyle(page, 'g1')).toContain(HIGHLIGHT.selected)
    // Both sides move elsewhere, for example from another device.
    scenario.applyMove(GAME, 'e2e4')
    scenario.applyMove(GAME, 'e7e5')
    await advanceTime(page, scenario, 6)

    await expect(historyIndicator(page)).toHaveText('2 / 2')
    expect(await squareStyle(page, 'g1')).not.toContain(HIGHLIGHT.selected)
  })
})

test.describe('history and orientation', () => {
  test('the history buttons step through positions, and a new move updates the counter', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(historyIndicator(page)).toHaveText('2 / 2')

    await page.getByTitle('Go to start').click()
    await expect(historyIndicator(page)).toHaveText('0 / 2')
    await expect(piece(page, 'e2', 'wP')).toBeVisible()
    await page.getByTitle('Next move').click()
    await expect(historyIndicator(page)).toHaveText('1 / 2')
    await expect(piece(page, 'e4', 'wP')).toBeVisible()
    await expect(piece(page, 'e7', 'bP')).toBeVisible()
    await page.getByTitle('Go to latest').click()
    await expect(historyIndicator(page)).toHaveText('2 / 2')

    await clickSquares(page, 'g1', 'f3')
    await expect(historyIndicator(page)).toHaveText('3 / 3')
    scenario.applyMove(GAME, 'b8c6')
    await advanceTime(page, scenario, 6)
    await expect(historyIndicator(page)).toHaveText('4 / 4')
    await expect(piece(page, 'c6', 'bN')).toBeVisible()
  })

  test('the last move is highlighted', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: ['e2e4'] })
    await page.goto(`/game/${GAME}`)
    await expect(historyIndicator(page)).toHaveText('1 / 1')
    expect(await squareStyle(page, 'e2')).toContain(HIGHLIGHT.lastMove)
    expect(await squareStyle(page, 'e4')).toContain(HIGHLIGHT.lastMove)
  })

  test('the board is oriented for Black when the player is Black', async ({ page, scenario }) => {
    scenario.addGame(GAME, { white: OPPONENT, black: ME })
    await page.goto(`/game/${GAME}`)
    await expect(piece(page, 'e2', 'wP')).toBeVisible()
    const top = async (name: string) => (await square(page, name).boundingBox())!.y

    // A spectator sees White at the bottom.
    expect(await top('a1')).toBeGreaterThan(await top('a8'))
    await connectWallet(page)
    await expect.poll(async () => (await top('a1')) < (await top('a8'))).toBe(true)
  })
})

test.describe('clocks', () => {
  test('both clocks show their time, only the active one counts down, and a poll resynchronizes them', async ({ page, scenario }) => {
    const game = scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    // Daily games give each move 24 hours. Real time keeps running, so White's
    // clock may already have dropped below one day.
    await expect(sidebarClocks(page)).toHaveText([/^(1d 00:00|23:59:\d\d)$/, '1d 00:00'])
    await advanceTime(page, scenario, 120)
    await expect(sidebarClocks(page).first()).toHaveText(/^23:5[78]:\d\d$/)
    await expect(sidebarClocks(page).last()).toHaveText('1d 00:00')

    // The chain reports less time than the page counted down.
    game.info.remaining_times = [3600, 86400]
    game.info.last_move_time = scenario.now()
    await advanceTime(page, scenario, 5)
    await expect(sidebarClocks(page).first()).toHaveText(/^00:59:\d\d$/)
  })

  test('the first move counts down the no-show time instead of the player clocks', async ({ page, scenario }) => {
    scenario.addGame()
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await expect(sidebarTimer(page)).toContainText('No-Show')
    await expect(sidebarClocks(page)).toHaveCount(0)
  })
})

test.describe('ending a game', () => {
  test('resigning broadcasts and shows the finished game', async ({ page, scenario, dialogs }) => {
    scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await page.getByRole('button', { name: 'Resign' }).click()
    await expect(page.getByText('Resign Game?')).toBeVisible()
    await page.locator('.action-modal').getByRole('button', { name: 'Resign' }).click()

    await expect.poll(() => dialogs).toEqual(['You have resigned.'])
    expect(scenario.executions.map((e) => e.msg)).toEqual([{ give_up: {} }])
    await expect(sidebarTimer(page)).toHaveText('WinnerBlack')
  })

  test('accepting an open draw offer broadcasts and shows the draw', async ({ page, scenario, dialogs }) => {
    const game = scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    game.info.open_draw_offer = OPPONENT
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await expect(page.getByText('Your opponent has offered a draw.')).toBeVisible()
    await page.getByRole('button', { name: 'Accept' }).click()

    await expect.poll(() => dialogs).toEqual(['You have accepted the draw.'])
    expect(scenario.executions.map((e) => e.msg)).toEqual([{ claim_draw: {} }])
    await expect(sidebarTimer(page)).toHaveText('ResultDraw')
  })

  test('declining a draw offer hides it without a broadcast', async ({ page, scenario }) => {
    const game = scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    game.info.open_draw_offer = OPPONENT
    await installClock(page, scenario)
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await page.getByRole('button', { name: 'Decline' }).click()
    await expect(page.getByText('Your opponent has offered a draw.')).toBeHidden()
    await advanceTime(page, scenario, 6)
    // The dismissed offer stays dismissed after the next poll.
    await expect(page.getByText('Your opponent has offered a draw.')).toBeHidden()
    expect(scenario.attempts).toEqual([])
  })

  test('a move can carry a draw offer', async ({ page, scenario }) => {
    scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)

    await page.getByRole('button', { name: 'Toggle draw offer' }).click()
    await clickSquares(page, 'g1', 'f3')
    await expect.poll(() => scenario.executions.map((e) => e.msg)).toEqual([{ move: { uci: 'g1f3', offer_draw: true } }])
  })

  test('settling a timed-out game broadcasts and refreshes the state', async ({ page, scenario }) => {
    const game = scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
    game.info.timeout = true
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(sidebarTimer(page)).toHaveText('TimeoutMove')

    await page.getByRole('button', { name: 'Settle' }).click()
    await page.locator('.action-modal').getByRole('button', { name: 'Settle' }).click()

    await expect.poll(() => scenario.executions.map((e) => e.msg)).toEqual([{ settle: {} }])
    // White was to move and ran out of time.
    await expect(sidebarTimer(page)).toHaveText('WinnerBlack')
  })
})

test.describe('finished games', () => {
  test('the winner can claim the reward while the contract holds a balance', async ({ page, scenario, dialogs }) => {
    scenario.addFinishedGame(GAME, { winner: ME, balance: 10_000_000 })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(sidebarTimer(page)).toHaveText('WinnerWhite')

    const claim = page.getByRole('button', { name: 'Claim Reward' })
    await expect(claim).toBeEnabled()
    await claim.click()
    await page.locator('.action-modal').getByRole('button', { name: 'Claim' }).click()

    await expect.poll(() => dialogs).toEqual(['You have claimed rewards.'])
    expect(scenario.executions.map((e) => e.msg)).toEqual([{ claim_balance: {} }])
    expect(scenario.balances.get(GAME)).toBe(0)
    await expect(claim).toBeDisabled()
  })

  test('the loser cannot claim the reward', async ({ page, scenario }) => {
    scenario.addFinishedGame(GAME, { winner: OPPONENT })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(sidebarTimer(page)).toHaveText('WinnerBlack')
    await expect(page.getByRole('button', { name: 'Claim Reward' })).toBeDisabled()
  })

  test('the winner of an empty contract cannot claim', async ({ page, scenario }) => {
    scenario.addFinishedGame(GAME, { winner: ME, balance: 0 })
    await page.goto(`/game/${GAME}`)
    await connectWallet(page)
    await expect(sidebarTimer(page)).toHaveText('WinnerWhite')
    await expect(page.getByRole('button', { name: 'Claim Reward' })).toBeDisabled()
  })

  test('a finished game shows its result to a spectator', async ({ page, scenario }) => {
    scenario.addFinishedGame(GAME, { winner: '' })
    await page.goto(`/game/${GAME}`)
    await expect(sidebarTimer(page)).toHaveText('ResultDraw')
    await expect(page.getByRole('button', { name: 'Claim Reward' })).toHaveCount(0)
  })

  test('an invalid game address shows "not found"', async ({ page }) => {
    await page.goto('/game/terra1nosuchgame')
    await expect(page.getByText('This game contract could not be loaded')).toBeVisible()
  })
})
