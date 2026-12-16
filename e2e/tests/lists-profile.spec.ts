import type { Page } from '@playwright/test'
import type { JoinableGame } from '../../src/Common.ts'
import { connectWallet, expect, test } from '../fixtures/app.ts'
import { FACTORY, GAME, ME, NAME_SERVICE, OPPONENT, THIRD, type ChainGameRecord, type Scenario } from '../fixtures/scenario.ts'

const HOUR = 3600
const DAY = 24 * HOUR

function offer(scenario: Scenario, id: string, fields: Partial<JoinableGame> & { mode?: 'daily' | 'live' } = {}) {
  scenario.joinableGames.push({
    id,
    opponent: OPPONENT,
    opponent_color: null,
    recipient: null,
    create_time: scenario.now() - HOUR,
    bet: 5_000_000,
    fee: 500_000,
    ...fields,
  })
}

function profile(scenario: Scenario, address: string, displayName: string) {
  scenario.profiles.set(address, { address, name: displayName.toLowerCase(), display_name: displayName, bio: null, image: null })
}

function record(scenario: Scenario, fields: Partial<ChainGameRecord>): ChainGameRecord {
  const game: ChainGameRecord = {
    id: scenario.gameRecords.length + 1,
    game_address: GAME,
    factory_address: FACTORY.daily,
    player_white: ME,
    player_black: OPPONENT,
    is_ongoing: true,
    creation_time: scenario.now() - 2 * HOUR,
    winner: null,
    ...fields,
  }
  scenario.gameRecords.push(game)
  return game
}

const playGames = (page: Page) => page.locator('.play-game')

test.describe('open games', () => {
  test('the list reloads when the period changes and shows relative times', async ({ page, scenario }) => {
    offer(scenario, 'e2e-recent', { create_time: scenario.now() - 2 * HOUR })
    offer(scenario, 'e2e-older', { create_time: scenario.now() - 3 * DAY, bet: 7_000_000 })
    await page.goto('/play')

    await expect(playGames(page)).toHaveCount(1)
    await expect(playGames(page)).toContainText('2h ago')
    await page.getByRole('button', { name: '7 days' }).click()
    await expect(playGames(page)).toHaveCount(2)
    await expect(playGames(page).nth(1)).toContainText('3d ago')
    await expect(playGames(page).nth(1)).toContainText('7.00')
    await page.getByRole('button', { name: '24 hours' }).click()
    await expect(playGames(page)).toHaveCount(1)
  })

  test('the list follows the game mode', async ({ page, scenario }) => {
    offer(scenario, 'e2e-daily', { bet: 1_000_000 })
    offer(scenario, 'e2e-live', { bet: 2_000_000, mode: 'live' })
    await page.goto('/play')
    await expect(playGames(page)).toHaveText([/1\.00/])

    await page.getByRole('group', { name: 'Game mode' }).getByRole('button', { name: 'Live' }).click()
    await expect(playGames(page)).toHaveText([/2\.00/])
  })

  test('own offers and challenges for other players are hidden', async ({ page, scenario }) => {
    offer(scenario, 'e2e-open')
    offer(scenario, 'e2e-mine', { opponent: ME })
    offer(scenario, 'e2e-for-third', { recipient: THIRD })
    offer(scenario, 'e2e-for-me', { recipient: ME, bet: 9_000_000 })
    await page.goto('/play')
    await connectWallet(page)

    await expect(playGames(page)).toHaveCount(2)
    await expect(playGames(page).filter({ hasText: '9.00' })).toHaveCount(1)
    await playGames(page).first().getByRole('button', { name: 'Join' }).click()
    await expect(page).toHaveURL('/join/e2e-open')
  })

  test('an empty list offers to create a game', async ({ page }) => {
    await page.goto('/play')
    await expect(page.getByText('No open games')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Connect to Create' })).toBeVisible()
  })
})

test.describe('leaderboard', () => {
  test('loads its first page, then appends the next one on "load more"', async ({ page, scenario }) => {
    for (let i = 0; i < 30; i++) scenario.leaderboard.push([`terra1e2eranked${String(i).padStart(28, '0')}`, 2000 - i])
    await page.goto('/leaderboard')
    const rows = page.locator('.leaderboard__row:not(.leaderboard__row--header)')

    await expect(rows).toHaveCount(25)
    await expect(rows.first()).toContainText('2,000')
    await page.getByRole('button', { name: 'Load More' }).click()
    await expect(rows).toHaveCount(30)
    await expect(rows.last()).toContainText('1,971')
    await expect(page.getByRole('button', { name: 'Load More' })).toBeHidden()
  })
})

test.describe('my games', () => {
  test('shows incoming challenges, open challenges, ongoing and finished games', async ({ page, scenario }) => {
    offer(scenario, 'e2e-incoming', { recipient: ME, bet: 3_000_000 })
    offer(scenario, 'e2e-open', { opponent: ME, bet: 4_000_000 })
    record(scenario, { game_address: GAME, is_ongoing: true })
    record(scenario, { game_address: 'terra1e2egamefinished0000000000000000000000', is_ongoing: false, winner: ME, creation_time: scenario.now() - 2 * DAY })
    await page.goto('/games')
    await connectWallet(page)

    const section = (title: string) => page.locator('.mygames-section').filter({ has: page.getByRole('heading', { name: title }) })
    await expect(section('Incoming Challenges').locator('.mygames-game')).toHaveCount(1)
    await expect(section('Incoming Challenges')).toContainText('3.00 LUNC')
    await expect(section('Your Open Challenges').locator('.mygames-game')).toHaveCount(1)
    await expect(section('Your Open Challenges')).toContainText('Open challenge')
    await expect(section('Ongoing Games').locator('.mygames-game')).toHaveCount(1)
    await expect(section('Ongoing Games')).toContainText('2h ago')
    await expect(section('Game History').locator('.mygames-game')).toHaveCount(1)
    await expect(section('Game History')).toContainText('2d ago')
  })

  // src/MyGames.tsx lists a directed challenge both as an open challenge and as
  // a sent challenge, so it appears twice. This test records that behavior.
  test('a challenge sent to a player appears twice under open challenges', async ({ page, scenario }) => {
    offer(scenario, 'e2e-sent', { opponent: ME, recipient: OPPONENT })
    profile(scenario, OPPONENT, 'Magnus')
    await page.goto('/games')
    await connectWallet(page)

    const challenges = page.locator('.mygames-game--challenge')
    await expect(challenges).toHaveCount(2)
    await expect(challenges.first()).toContainText('to Magnus')
  })
})

test.describe('names', () => {
  test('addresses resolve to display names, and an unknown address stays shortened', async ({ page, scenario }) => {
    profile(scenario, OPPONENT, 'Magnus')
    scenario.leaderboard.push([OPPONENT, 1500], [THIRD, 1400])
    await page.goto('/leaderboard')
    await expect(page.locator('.address-display--named')).toHaveText(['Magnus'])
    await expect(page.locator('.leaderboard__row').filter({ hasText: '1,400' })).toContainText('terra1...third')
  })

  test('a profile page shows the name and bio, or that no profile exists', async ({ page, scenario }) => {
    scenario.profiles.set(OPPONENT, { address: OPPONENT, name: 'magnus', display_name: 'Magnus', bio: 'Plays e4', image: null })
    await page.goto(`/profile/${OPPONENT}`)
    await expect(page.locator('.profile-view__name')).toHaveText('Magnus')
    await expect(page.locator('.profile-view__bio')).toHaveText('Plays e4')

    await page.goto(`/profile/${THIRD}`)
    await expect(page.getByText('This player has not set up a profile yet.')).toBeVisible()
  })
})

test.describe('own profile', () => {
  const nameInput = (page: Page) => page.getByPlaceholder('Choose a unique username')

  test('the form fills from the chain', async ({ page, scenario }) => {
    scenario.profiles.set(ME, { address: ME, name: 'tester', display_name: 'Tester', bio: 'hello', image: null })
    await page.goto('/profile')
    await connectWallet(page)
    await expect(nameInput(page)).toHaveValue('Tester')
    await expect(page.getByPlaceholder('Tell us about yourself (optional)')).toHaveValue('hello')
    await expect(page.getByRole('button', { name: 'Update Profile' })).toBeVisible()
  })

  test('each invalid name shows its own error', async ({ page, scenario }) => {
    profile(scenario, OPPONENT, 'Magnus')
    await page.goto('/profile')
    await connectWallet(page)
    const create = page.getByRole('button', { name: 'Create Profile' })

    for (const [name, error] of [
      ['ab', 'Name must be at least 3 characters'],
      ['a'.repeat(33), 'Name must be at most 32 characters'],
      ['bad name!', 'Only letters, numbers, underscores and hyphens allowed'],
      ['magnus', 'This name is already taken'],
    ]) {
      await nameInput(page).fill(name)
      await expect(page.locator('.profile-error')).toHaveText(error)
      await expect(create).toBeDisabled()
    }
    await nameInput(page).fill('fresh_name')
    await expect(page.getByText('Name is available')).toBeVisible()
    await expect(create).toBeEnabled()
  })

  test('saving broadcasts and updates the displayed name', async ({ page, scenario }) => {
    await page.goto('/profile')
    await connectWallet(page)
    await nameInput(page).fill('NewName')
    await page.getByPlaceholder('Tell us about yourself (optional)').fill('my bio')
    await expect(page.getByText('Name is available')).toBeVisible()
    await page.getByRole('button', { name: 'Create Profile' }).click()

    await expect(page.getByRole('button', { name: 'Update Profile' })).toBeVisible()
    expect(scenario.executions).toEqual([{
      sender: ME,
      contract: NAME_SERVICE,
      msg: { set_profile: { name: 'NewName', bio: 'my bio', image: null } },
      funds: [],
    }])
    await expect(page.locator('.header-wallet__address')).toHaveText('NewName')
  })

  test('a failed save keeps the form content', async ({ page, scenario }) => {
    await page.goto('/profile')
    await connectWallet(page)
    await nameInput(page).fill('Contested')
    await expect(page.getByText('Name is available')).toBeVisible()
    // Someone else takes the name between the check and the save.
    profile(scenario, OPPONENT, 'Contested')
    await page.getByRole('button', { name: 'Create Profile' }).click()

    await expect(page.locator('.profile-save-error')).toContainText('Name is taken')
    await expect(nameInput(page)).toHaveValue('Contested')
    expect(scenario.executions).toEqual([])
  })
})
