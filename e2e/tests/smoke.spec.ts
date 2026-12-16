import { advanceTime, connectWallet, expect, installClock, test } from '../fixtures/app.ts'
import { GAME, ME, OPPONENT } from '../fixtures/scenario.ts'

test('home page shows its navigation', async ({ page, consoleErrors }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Play Chess On-Chain' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Game mode' })).toBeVisible()
  await page.getByRole('button', { name: 'Play Daily' }).click()
  await expect(page).toHaveURL('/play')
  expect(consoleErrors).toEqual([])
})

// Every route in src/App.tsx, with a selector that matches only on that page.
const routes: [path: string, landmark: string][] = [
  ['/', 'text=Play Chess On-Chain'],
  ['/create', 'h1:has-text("Create Challenge")'],
  [`/game/${GAME}`, '[data-square="e2"] [data-piece="wP"]'],
  ['/join/e2e-1', 'text=Accept this chess challenge'],
  ['/leaderboard', 'text=950'],
  ['/play', 'button:has-text("24 hours")'],
  ['/games', 'text=Track ongoing and past games'],
  ['/profile', 'text=Connect your wallet to manage your profile.'],
  [`/profile/${OPPONENT}`, 'text=This player has not set up a profile yet.'],
  ['/faq', 'text=Frequently Asked Questions'],
]

for (const [path, landmark] of routes) {
  test(`${path} loads directly`, async ({ page, scenario }) => {
    scenario.addGame()
    scenario.leaderboard.push([OPPONENT, 950])
    scenario.joinableGames.push({
      id: 'e2e-1',
      opponent: OPPONENT,
      opponent_color: null,
      recipient: null,
      create_time: Math.floor(Date.now() / 1000),
      bet: 5_000_000,
      fee: 1_000_000,
    })
    await page.goto(path)
    await expect(page.locator(landmark)).toBeVisible()
  })
}

test('a move travels from the click to the confirmed position', async ({ page, scenario }) => {
  scenario.addGame()
  await page.goto(`/game/${GAME}`)
  await connectWallet(page)

  await page.locator('[data-square="e2"]').click()
  await page.locator('[data-square="e4"]').click()

  await expect.poll(() => scenario.executions).toEqual([
    { sender: ME, contract: GAME, msg: { move: { uci: 'e2e4', offer_draw: false } }, funds: [] },
  ])
  // The move counter follows the history read back from the chain.
  await expect(page.locator('.board-history-indicator')).toHaveText('1 / 1')
  await expect(page.locator('[data-square="e4"] [data-piece="wP"]')).toBeVisible()
})

test('a move that the chain rejects returns to its square', async ({ page, scenario }) => {
  const game = scenario.addGame()
  await installClock(page, scenario)
  await page.goto(`/game/${GAME}`)
  await connectWallet(page)

  const alert = page.waitForEvent('dialog')
  await page.locator('[data-square="e2"]').click()
  // The chain moves on right before the player does, ahead of the next poll.
  game.info.turn = 'black'
  await page.locator('[data-square="e4"]').click()
  const dialog = await alert
  expect(dialog.message()).toContain('Not your turn')
  await dialog.accept()

  // The alert blocks the page before React draws the optimistic move, so the
  // old position shows for a moment either way. Let a poll render again first.
  game.info.turn = 'white'
  await advanceTime(page, scenario, 6)
  await expect(page.locator('[data-square="e4"] [data-piece="wP"]')).toHaveCount(0)
  await expect(page.locator('[data-square="e2"] [data-piece="wP"]')).toBeVisible()
  expect(scenario.executions).toEqual([])
})

test('the wallet uses the account of the scenario', async ({ page, scenario }) => {
  scenario.account = OPPONENT
  await page.goto('/')
  await connectWallet(page)
  await expect(page.locator('.header-wallet__address')).toHaveText('terra1...00opp')
})

test('chat connects to the fake server', async ({ page, scenario }) => {
  scenario.addGame()
  await page.goto(`/game/${GAME}`)
  await connectWallet(page)
  await page.getByRole('button', { name: 'Connect Chat' }).click()
  await expect(page.getByPlaceholder('Type a message...')).toBeVisible()
  await expect(page.getByText('No messages yet. Say hello!')).toBeVisible()
})

test('the guard reports requests that no fake handles', async ({ page, unexpectedRequests }) => {
  await page.goto('/')
  await page.evaluate(() => fetch('https://unknown.example/data').catch(() => {}))
  await page.evaluate(() => new Promise((done) => { new WebSocket('wss://unknown.example/socket').onclose = done }))
  // Emptying the list keeps the fixture from failing this test on purpose.
  expect(unexpectedRequests.splice(0)).toEqual([
    'GET https://unknown.example/data',
    'WebSocket wss://unknown.example/socket',
  ])
})
