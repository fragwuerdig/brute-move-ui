import { test as base, expect, type Page, type Route } from '@playwright/test'
import { answerChat, serveChatSocket } from './chat.ts'
import { installKeplr } from './keplr.ts'
import { answerLcd } from './lcd.ts'
import { answerRpc } from './rpc.ts'
import { Scenario } from './scenario.ts'

const LCD = 'https://rebel-lcd.luncgoblins.com'
const RPC = 'https://rebel-rpc.luncgoblins.com'
const CHAT = ['http://localhost:8080', 'http://localhost:8081']
const CHAT_SOCKET = 'ws://localhost:8081'

interface Fixtures {
  scenario: Scenario
  /** Requests that no fake handled. The test fails when any are left at the end. */
  unexpectedRequests: string[]
  /** Uncaught exceptions of the page. The test fails when any are left at the end. */
  uncaughtErrors: string[]
  /** Messages the page logged with console.error. */
  consoleErrors: string[]
}

export const test = base.extend<Fixtures>({
  scenario: async ({}, use) => use(new Scenario()),

  unexpectedRequests: async ({}, use) => {
    const requests: string[] = []
    await use(requests)
    expect(requests, 'requests to hosts or endpoints that no fake handles').toEqual([])
  },

  uncaughtErrors: async ({}, use) => {
    const errors: string[] = []
    await use(errors)
    expect(errors, 'uncaught exceptions in the page').toEqual([])
  },
  consoleErrors: async ({}, use) => use([]),

  page: async ({ page, baseURL, scenario, unexpectedRequests, uncaughtErrors, consoleErrors }, use) => {
    page.on('pageerror', (error) => uncaughtErrors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    await installKeplr(page, scenario)
    await fakeNetwork(page, new URL(baseURL!).origin, scenario, unexpectedRequests)
    await use(page)
  },
})

async function fakeNetwork(page: Page, appOrigin: string, scenario: Scenario, unexpected: string[]) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === appOrigin) return route.continue()

    if (url.origin === LCD) {
      const reply = answerLcd(scenario, url)
      if (reply) return json(route, reply.body, reply.status)
    } else if (url.origin === RPC) {
      const reply = answerRpc(scenario, request.postDataJSON())
      if (reply) return json(route, reply)
    } else if (CHAT.includes(url.origin)) {
      const reply = answerChat(scenario, request.method(), url)
      if (reply) return json(route, reply)
    } else if (url.origin === 'https://fonts.googleapis.com') {
      return route.fulfill({ contentType: 'text/css', body: '' })
    } else if (url.href.startsWith('https://chessboardjs.com/img/chesspieces/')) {
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
    }

    unexpected.push(`${request.method()} ${url.href}`)
    return route.abort()
  })

  await page.routeWebSocket(/.*/, (socket) => {
    if (new URL(socket.url()).origin === CHAT_SOCKET) return serveChatSocket(scenario, socket)
    unexpected.push(`WebSocket ${socket.url()}`)
    return socket.close()
  })
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, json: body, headers: { 'Access-Control-Allow-Origin': '*' } })
}

/** Connects the fake Keplr wallet through the app's own dialog. */
export async function connectWallet(page: Page) {
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await page.getByRole('button', { name: 'Keplr Extension' }).click()
  await expect(page.getByText('Transaction successful')).toBeVisible()
}

export { expect }
