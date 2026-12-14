import { connectWallet, expect, test } from '../fixtures/app.ts'
import { GAME, ME, OPPONENT } from '../fixtures/scenario.ts'

test('home page shows its navigation', async ({ page, uncaughtErrors, consoleErrors }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Play Chess On-Chain' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Game mode' })).toBeVisible()
  await page.getByRole('button', { name: 'Play Daily' }).click()
  await expect(page).toHaveURL('/play')
  expect(uncaughtErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

// Every route in src/App.tsx, with a selector that matches only on that page.
const routes: [path: string, landmark: string][] = [
  ['/', 'text=Play Chess On-Chain'],
  ['/create', 'h1:has-text("Create Challenge")'],
  [`/game/${GAME}`, '[data-square="e2"] [data-piece="wP"]'],
  ['/join/e2e-1', 'text=Accept this chess challenge'],
  ['/leaderboard', 'text=950'],
  ['/play', 'text=Find an open game and jump right in'],
  ['/games', 'text=Track ongoing and past games'],
  ['/profile', 'text=Connect your wallet to manage your profile.'],
  [`/profile/${OPPONENT}`, 'text=This player has not set up a profile yet.'],
  ['/faq', 'text=Frequently Asked Questions'],
]

for (const [path, landmark] of routes) {
  test(`${path} loads directly`, async ({ page, scenario, uncaughtErrors }) => {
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
    expect(uncaughtErrors).toEqual([])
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
