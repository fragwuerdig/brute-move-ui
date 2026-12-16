import type { JoinableGame } from '../../src/Common.ts'
import { connectWallet, expect, test } from '../fixtures/app.ts'
import { FACTORY, ME, OPPONENT, THIRD, type Scenario } from '../fixtures/scenario.ts'

function offer(scenario: Scenario, fields: Partial<JoinableGame> = {}): JoinableGame {
  const game: JoinableGame = {
    id: 'e2e-7',
    opponent: OPPONENT,
    opponent_color: null,
    recipient: null,
    create_time: scenario.now(),
    bet: 5_000_000,
    fee: 500_000,
    ...fields,
  }
  scenario.joinableGames.push(game)
  return game
}

function profile(scenario: Scenario, address: string, displayName: string) {
  scenario.profiles.set(address, { address, name: displayName.toLowerCase(), display_name: displayName, bio: null, image: null })
}

test.describe('create', () => {
  test('creating a game broadcasts the chosen stake, color and time control', async ({ page, scenario }) => {
    await page.goto('/create')
    await page.getByRole('button', { name: 'Connect Wallet' }).click()
    await page.getByRole('button', { name: 'Keplr Extension' }).click()

    await page.getByRole('button', { name: 'Black' }).click()
    await page.getByPlaceholder('Enter amount...').fill('50')
    await page.getByRole('button', { name: '48 h' }).click()
    await expect(page.getByText('5.0000 LUNC', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Create Game' }).click()

    await expect(page.getByRole('heading', { name: 'Game Created!' })).toBeVisible()
    await expect(page.locator('.create-modal__game-id')).toHaveText('e2e-1')
    expect(scenario.executions).toEqual([{
      sender: ME,
      contract: FACTORY.daily,
      msg: { create_joinable_game: { bet: '50000000', with_color: 'Black', recipient: null, move_timeout: 172800 } },
      funds: [{ denom: 'uluna', amount: '55000000' }],
    }])

    await page.getByRole('button', { name: 'Go to Game' }).click()
    await expect(page).toHaveURL('/join/e2e-1')
    await expect(page.getByText('This is your own challenge. Wait for an opponent to join.')).toBeVisible()
  })

  test('a stake above the balance disables the button and says why', async ({ page, scenario }) => {
    scenario.balances.set(ME, 3_000_000)
    await page.goto('/create')
    await connectWallet(page)
    await page.getByPlaceholder('Enter amount...').fill('50')
    await expect(page.getByText('Insufficient balance (3.00 LUNC)')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create Game' })).toBeDisabled()
  })

  test('the recipient from the URL is filled in and challenged', async ({ page, scenario }) => {
    profile(scenario, OPPONENT, 'Magnus')
    await page.goto(`/create?recipient=${OPPONENT}`)
    await connectWallet(page)

    await expect(page.getByPlaceholder('Username or terra1... address')).toHaveValue('Magnus')
    await page.getByPlaceholder('Enter amount...').fill('10')
    await page.getByRole('button', { name: 'Create Game' }).click()

    await expect(page.getByText('Challenge sent to Magnus!')).toBeVisible()
    expect(scenario.executions[0].msg).toEqual({
      create_joinable_game: { bet: '10000000', with_color: null, recipient: OPPONENT },
    })
  })

  test('typing a name shows matching profiles, and clearing it hides them', async ({ page, scenario }) => {
    profile(scenario, OPPONENT, 'Magnus')
    profile(scenario, THIRD, 'Hikaru')
    await page.goto('/create')
    await connectWallet(page)
    const input = page.getByPlaceholder('Username or terra1... address')
    const results = page.locator('.recipient-dropdown__item')

    await input.fill('m')
    await page.waitForTimeout(400)
    await expect(results).toHaveCount(0)
    await input.fill('ma')
    await expect(results).toHaveCount(1)
    await expect(results).toContainText('Magnus')
    await input.fill('')
    await expect(results).toHaveCount(0)

    await input.fill('hi')
    await results.click()
    await expect(input).toHaveValue('Hikaru')
    await expect(results).toHaveCount(0)
  })
})

test.describe('join', () => {
  test('joining broadcasts and navigates to the new game', async ({ page, scenario }) => {
    const game = offer(scenario)
    await page.goto(`/join/${game.id}`)
    await connectWallet(page)
    await page.getByRole('button', { name: 'Join Game' }).click()

    await expect(page).toHaveURL(/\/game\/terra1e2egame\w+\?joinId=e2e-7$/)
    const address = scenario.startedGames.get(game.id)!
    expect(new URL(page.url()).pathname).toBe(`/game/${address}`)
    expect(scenario.executions).toEqual([{
      sender: ME,
      contract: FACTORY.daily,
      msg: { join_game: { id: game.id, with_color: null } },
      funds: [{ denom: 'uluna', amount: '5500000' }],
    }])
    await expect(page.locator('.game-sidebar .player-name--you')).toHaveText('You')
  })

  test('the creator sees that the challenge is their own and can retract it', async ({ page, scenario }) => {
    scenario.account = OPPONENT
    scenario.balances.set(OPPONENT, 100_000_000)
    const game = offer(scenario)
    await page.goto(`/join/${game.id}`)
    await connectWallet(page)

    await expect(page.getByText('This is your own challenge. Wait for an opponent to join.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Join Game' })).toBeDisabled()
    await page.getByRole('button', { name: 'Retract' }).click()

    await expect(page).toHaveURL('/')
    expect(scenario.executions.map((e) => e.msg)).toEqual([{ remove_unaccepted_challenge: { game_id: game.id } }])
  })

  test('a challenge for another player cannot be joined', async ({ page, scenario }) => {
    const game = offer(scenario, { recipient: THIRD })
    await page.goto(`/join/${game.id}`)
    await connectWallet(page)
    await expect(page.getByText('This challenge is for a specific player. You cannot join.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Join Game' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Retract' })).toBeDisabled()
  })

  test('the stake above the balance blocks joining', async ({ page, scenario }) => {
    scenario.balances.set(ME, 1_000_000)
    const game = offer(scenario)
    await page.goto(`/join/${game.id}`)
    await connectWallet(page)
    await expect(page.getByText('Insufficient balance (1.00 LUNC)')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Join Game' })).toBeDisabled()
  })

  // The color-conflict message in src/Join.tsx cannot appear: the conflicting
  // choices are disabled, and the preselected Random stays selected even
  // though its button is disabled. These tests record that behavior.
  test('when the creator chose White, only Black can be picked and no conflict message shows', async ({ page, scenario }) => {
    const game = offer(scenario, { opponent_color: 'White' })
    await page.goto(`/join/${game.id}`)
    await connectWallet(page)

    await expect(page.getByRole('button', { name: 'White' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Random' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Black' })).toBeEnabled()
    await expect(page.locator('.join-error')).toHaveCount(0)

    await page.getByRole('button', { name: 'Black' }).click()
    await page.getByRole('button', { name: 'Join Game' }).click()
    await expect.poll(() => scenario.executions.map((e) => e.msg)).toEqual([{ join_game: { id: game.id, with_color: 'Black' } }])
  })

  test('an accepted challenge forwards to its game', async ({ page, scenario }) => {
    scenario.addGame('terra1e2egameaccepted000000000000000000000000')
    scenario.startedGames.set('e2e-9', 'terra1e2egameaccepted000000000000000000000000')
    await page.goto('/join/e2e-9')
    await expect(page).toHaveURL('/game/terra1e2egameaccepted000000000000000000000000?joinId=e2e-9')
  })

  test('an unknown challenge shows "not available"', async ({ page }) => {
    await page.goto('/join/e2e-404')
    await expect(page.getByText('This challenge ID is not available in the selected mode.')).toBeVisible()
  })
})
