import { connectWallet, expect, test } from '../fixtures/app.ts'
import { switchAccount } from '../fixtures/keplr.ts'
import { OPPONENT } from '../fixtures/scenario.ts'

const STORAGE_KEY = 'wallet_connected'
const address = (page: import('@playwright/test').Page) => page.locator('.header-wallet__address')
const connectButton = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Connect', exact: true })

test('choosing the Keplr extension connects and shows the address', async ({ page }) => {
  await page.goto('/')
  await connectWallet(page)
  await expect(address(page)).toHaveText('terra1...000me')
  await expect(page.getByText('Select Wallet')).toBeHidden()
  await expect(connectButton(page)).toBeHidden()
})

test('reloading restores the wallet without the dialog', async ({ page }) => {
  await page.goto('/')
  await connectWallet(page)
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe('extension')

  await page.reload()
  await expect(address(page)).toHaveText('terra1...000me')
  await expect(page.getByText('Select Wallet')).toBeHidden()
})

test('a rejected connection shows the error and stays disconnected', async ({ page, scenario }) => {
  scenario.failures.add('keplr:enable')
  await page.goto('/')
  await connectButton(page).click()
  await page.getByRole('button', { name: 'Keplr Extension' }).click()

  await expect(page.getByText('Transaction failed')).toBeVisible()
  await expect(page.getByText('Select Wallet')).toBeHidden()
  await expect(connectButton(page)).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull()
})

test('a failed restore clears the stored wallet type', async ({ page, scenario }) => {
  await page.goto('/')
  await connectWallet(page)

  scenario.failures.add('keplr:enable')
  await page.reload()
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull()
  await expect(connectButton(page)).toBeVisible()
})

test('disconnecting forgets the wallet', async ({ page }) => {
  await page.goto('/')
  await connectWallet(page)
  // The address inside the button opens the profile; the icon next to it disconnects.
  await page.locator('.header-wallet--desktop-only > svg').click()
  await expect(connectButton(page)).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull()
})

test('an account change in Keplr switches the displayed address', async ({ page, scenario }) => {
  await page.goto('/')
  await connectWallet(page)
  await expect(address(page)).toHaveText('terra1...000me')

  await switchAccount(page, scenario, OPPONENT)
  await expect(address(page)).toHaveText('terra1...00opp')
})
