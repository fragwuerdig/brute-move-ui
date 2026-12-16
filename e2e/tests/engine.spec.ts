import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/app.ts'
import { GAME } from '../fixtures/scenario.ts'

// These tests run the real Stockfish worker. Running them one at a time keeps
// them from competing for the CPU with each other.
// Depth 12 can take long on a busy CI runner, hence the longer timeout.
test.describe.configure({ mode: 'serial', timeout: 90_000 })

const panel = (page: Page) => page.locator('.engine-panel')
const lines = (page: Page) => page.locator('.engine-line')
const DEPTH_12 = /Depth (1[2-9]|[2-9]\d)/

async function exploreFinishedGame(page: Page, scenario: import('../fixtures/scenario.ts').Scenario) {
  scenario.addFinishedGame(GAME, { moves: ['e2e4', 'e7e5'] })
  await page.goto(`/game/${GAME}`)
  await page.getByRole('button', { name: 'Explore position' }).click()
}

test('enabling the engine on a finished game shows an evaluation and the best lines', async ({ page, scenario }) => {
  await exploreFinishedGame(page, scenario)
  await page.getByRole('button', { name: 'Enable Engine' }).click()

  await expect(page.getByRole('button', { name: 'Engine On' })).toBeVisible()
  await expect(lines(page)).toHaveCount(3)
  // White is to move after 1. e4 e5, so every line starts with White's second move.
  await expect(lines(page).first().locator('.engine-line__moves')).toHaveText(/^2\. /)
  await expect(page.locator('.eval-bar__value')).toHaveText(/^[+-]?\d+\.\d$/)
})

test('the engine panel is offered only in exploration of a finished game', async ({ page, scenario }) => {
  scenario.addGame(GAME, { moves: ['e2e4', 'e7e5'] })
  await page.goto(`/game/${GAME}`)
  await page.getByRole('button', { name: 'Explore position' }).click()
  await expect(page.getByTitle('Undo')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
})

test('stepping to another position starts a new analysis for it', async ({ page, scenario }) => {
  await exploreFinishedGame(page, scenario)
  await page.getByRole('button', { name: 'Enable Engine' }).click()
  await expect(lines(page).first().locator('.engine-line__moves')).toHaveText(/^2\. /)

  await page.getByTitle('Undo').click()
  // After 1. e4 Black is to move.
  await expect(lines(page).first().locator('.engine-line__moves')).toHaveText(/^1\.\.\. /)
})

test('after two consecutive positions reach depth 12, the panel rates the move', async ({ page, scenario }) => {
  await exploreFinishedGame(page, scenario)
  await page.getByTitle('Undo').click()
  await page.getByRole('button', { name: 'Enable Engine' }).click()
  await expect(page.locator('.engine-panel__depth')).toHaveText(DEPTH_12, { timeout: 30_000 })

  await page.getByTitle('Redo').click()
  await expect(page.locator('.move-quality__move')).toHaveText('e5', { timeout: 30_000 })
  await expect(page.locator('.move-quality__badge')).toHaveText(/^(Brilliant|Best|Good|Book|Inaccuracy|Mistake|Blunder)$/)
})

test('disabling the engine clears the evaluation, and enabling it again works', async ({ page, scenario }) => {
  await exploreFinishedGame(page, scenario)
  await page.getByRole('button', { name: 'Enable Engine' }).click()
  await expect(lines(page)).toHaveCount(3)

  await page.getByRole('button', { name: 'Engine On' }).click()
  await expect(lines(page)).toHaveCount(0)
  await expect(page.locator('.eval-bar__value')).toHaveCount(0)

  await page.getByRole('button', { name: 'Enable Engine' }).click()
  await expect(lines(page)).toHaveCount(3)
  await expect(page.locator('.eval-bar__value')).toBeVisible()
})

test('a worker that fails to load shows the error text', async ({ page, scenario }) => {
  await page.route('**/stockfish.wasm.js', (route) => route.fulfill({ status: 404, body: '' }))
  await exploreFinishedGame(page, scenario)
  await page.getByRole('button', { name: 'Enable Engine' }).click()
  await expect(page.locator('.engine-panel__error')).toHaveText('Failed to load chess engine')
})
