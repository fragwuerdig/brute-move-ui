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

/** A reply that the fakes hold back until the test releases it. */
export interface HeldReply {
  /** Resolves when the page sends the matching request. */
  requested: Promise<void>
  /** Lets the fake answer, from the scenario state at that moment. */
  release(): void
}

export interface Network {
  /**
   * Holds the reply to the next request that `matches`, so a test can let a
   * later request overtake it. Each hold catches one request.
   */
  hold(matches: (url: URL) => boolean): HeldReply
}

interface Hold extends HeldReply {
  matches: (url: URL) => boolean
  caught: boolean
  catch(): Promise<void>
}

interface Fixtures {
  scenario: Scenario
  network: Network
  /** Requests that no fake handled. The test fails when any are left at the end. */
  unexpectedRequests: string[]
  /** Uncaught exceptions of the page. The test fails when any are left at the end. */
  uncaughtErrors: string[]
  /** Messages the page logged with console.error. */
  consoleErrors: string[]
  /**
   * Messages of the alerts the page showed, each accepted at once. Without
   * this fixture, Playwright dismisses alerts and a test can wait for them.
   */
  dialogs: string[]
}

const holds = new WeakMap<Network, Hold[]>()

export const test = base.extend<Fixtures>({
  scenario: async ({}, use) => use(new Scenario()),

  network: async ({}, use) => {
    const list: Hold[] = []
    const network: Network = {
      hold(matches) {
        let requested!: () => void
        let release!: () => void
        const released = new Promise<void>((resolve) => { release = resolve })
        const hold: Hold = {
          matches,
          caught: false,
          requested: new Promise<void>((resolve) => { requested = resolve }),
          release,
          catch() {
            hold.caught = true
            requested()
            return released
          },
        }
        list.push(hold)
        return hold
      },
    }
    holds.set(network, list)
    await use(network)
  },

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

  dialogs: async ({ page }, use) => {
    const messages: string[] = []
    page.on('dialog', (dialog) => {
      messages.push(dialog.message())
      void dialog.accept()
    })
    await use(messages)
  },

  page: async ({ page, baseURL, scenario, network, unexpectedRequests, uncaughtErrors, consoleErrors }, use) => {
    page.on('pageerror', (error) => uncaughtErrors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    await installKeplr(page, scenario)
    await fakeNetwork(page, new URL(baseURL!).origin, scenario, holds.get(network)!, unexpectedRequests)
    await use(page)
  },
})

async function fakeNetwork(page: Page, appOrigin: string, scenario: Scenario, held: Hold[], unexpected: string[]) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === appOrigin) return route.continue()

    const hold = held.find((h) => !h.caught && h.matches(url))
    if (hold) await hold.catch()

    if (url.origin === LCD) {
      const reply = answerLcd(scenario, url)
      if (reply) return json(route, reply.body, reply.status)
    } else if (url.origin === RPC) {
      const reply = answerRpc(scenario, request.postDataJSON())
      if (reply) return json(route, reply)
    } else if (CHAT.includes(url.origin)) {
      const reply = answerChat(scenario, request.method(), url)
      if (reply) return json(route, reply.body, reply.status)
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
  // Lists such as /play have their own Connect buttons, so take the header's.
  await page.locator('header').getByRole('button', { name: 'Connect', exact: true }).click()
  await page.getByRole('button', { name: 'Keplr Extension' }).click()
  await expect(page.getByText('Transaction successful')).toBeVisible()
}

/**
 * Puts the page on a controlled clock that starts at the scenario's time. Call
 * before the first navigation. The clock keeps running in real time, so
 * broadcasts and the libraries' own timers work as usual.
 */
export async function installClock(page: Page, scenario: Scenario) {
  await page.clock.install({ time: scenario.now() * 1000 })
}

/** Moves the page and the fake chain forward together, firing every timer on the way. */
export async function advanceTime(page: Page, scenario: Scenario, seconds: number) {
  scenario.clockOffset += seconds
  await page.clock.runFor(seconds * 1000)
}

export { expect }
