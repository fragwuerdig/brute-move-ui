import type { Page } from '@playwright/test'
import { connectWallet, expect, test } from '../fixtures/app.ts'
import { deliverChat, openChatSockets } from '../fixtures/chat.ts'
import { switchAccount } from '../fixtures/keplr.ts'
import { GAME, ME, OPPONENT, type ChatMessage } from '../fixtures/scenario.ts'

// Matches VITE_CHAT_DOMAIN in .env.e2e.
const userId = (address: string) => `@${address}:chat.example.org`

function message(id: string, sender: string, recipient: string, body: string): ChatMessage {
  return { id, sender: userId(sender), recipient: userId(recipient), body, created_at: '2026-01-01T12:00:00Z' }
}

const messages = (page: Page) => page.locator('.chat-message')

async function openGameAndChat(page: Page) {
  await page.goto(`/game/${GAME}`)
  await connectWallet(page)
  await page.getByRole('button', { name: 'Connect Chat' }).click()
}

test('connecting signs the challenge, opens the socket and shows the history', async ({ page, scenario }) => {
  scenario.addGame()
  scenario.chatHistory.push(
    message('m1', OPPONENT, ME, 'good luck'),
    message('m2', ME, OPPONENT, 'you too'),
  )
  await openGameAndChat(page)

  await expect(messages(page)).toHaveText([/good luck/, /you too/])
  await expect(page.locator('.chat-message--theirs')).toContainText('good luck')
  await expect(page.locator('.chat-message--mine')).toContainText('you too')
  expect(openChatSockets(scenario)).toBe(1)
})

test('a sent message appears once', async ({ page, scenario }) => {
  scenario.addGame()
  await openGameAndChat(page)

  await page.getByPlaceholder('Type a message...').fill('hello there')
  await page.getByRole('button', { name: 'Send' }).click()

  await expect(messages(page)).toHaveText([/hello there/])
  await expect(page.getByPlaceholder('Type a message...')).toHaveValue('')
  expect(scenario.chatSent).toEqual([{ to: userId(OPPONENT), body: 'hello there' }])
})

test('an incoming message appears once even when delivered twice', async ({ page, scenario }) => {
  scenario.addGame()
  await openGameAndChat(page)
  await expect(page.getByText('No messages yet. Say hello!')).toBeVisible()

  const incoming = message('m7', OPPONENT, ME, 'your move')
  deliverChat(scenario, incoming)
  deliverChat(scenario, incoming)
  await expect(messages(page)).toHaveText([/your move/])
  // A third, different message proves the page is still listening.
  deliverChat(scenario, message('m8', OPPONENT, ME, 'still there?'))
  await expect(messages(page)).toHaveText([/your move/, /still there\?/])
})

test('a failed challenge shows the error and allows a retry', async ({ page, scenario }) => {
  scenario.addGame()
  scenario.failures.add('chat:challenge')
  await openGameAndChat(page)

  await expect(page.getByText('Challenge request failed: 503')).toBeVisible()
  expect(openChatSockets(scenario)).toBe(0)

  scenario.failures.delete('chat:challenge')
  await page.getByRole('button', { name: 'Try Again' }).click()
  await expect(page.getByPlaceholder('Type a message...')).toBeVisible()
  await expect(page.getByText('No messages yet. Say hello!')).toBeVisible()
})

test('a rejected signature check shows the server error', async ({ page, scenario }) => {
  scenario.addGame()
  scenario.failures.add('chat:verify')
  await openGameAndChat(page)
  await expect(page.getByText('e2e failure of /auth/verify')).toBeVisible()
})

test('switching the wallet account disconnects the chat and clears its messages', async ({ page, scenario }) => {
  scenario.addGame()
  scenario.chatHistory.push(message('m1', OPPONENT, ME, 'good luck'))
  await openGameAndChat(page)
  await expect(messages(page)).toHaveText([/good luck/])

  // The opponent's account is also a player, so the chat panel stays.
  await switchAccount(page, scenario, OPPONENT)
  await expect(page.getByRole('button', { name: 'Connect Chat' })).toBeVisible()
  await expect(messages(page)).toHaveCount(0)
  await expect.poll(() => openChatSockets(scenario)).toBe(0)
})

test('a spectator sees no chat', async ({ page, scenario }) => {
  scenario.addGame()
  scenario.account = 'terra1e2espectator0000000000000000000000spec'
  await page.goto(`/game/${GAME}`)
  await connectWallet(page)
  await expect(page.getByRole('button', { name: 'Connect Chat' })).toHaveCount(0)
})
