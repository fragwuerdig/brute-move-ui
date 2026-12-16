import type { WebSocketRoute } from '@playwright/test'
import type { ChatMessage, Scenario } from './scenario.ts'

export interface ChatReply {
  status: number
  body: unknown
}

/** Fakes the chat REST API. Returns undefined for a request it does not know. */
export function answerChat(scenario: Scenario, method: string, url: URL): ChatReply | undefined {
  const fail = (status: number) => ({ status, body: { error: `e2e failure of ${url.pathname}` } })
  switch (`${method} ${url.pathname}`) {
    case 'POST /auth/challenge':
      if (scenario.fails('chat:challenge')) return fail(503)
      return { status: 200, body: { challenge_id: 'e2e-challenge', challenge: 'e2e', expires: '2099-01-01T00:00:00Z' } }
    case 'POST /auth/verify':
      if (scenario.fails('chat:verify')) return fail(401)
      return { status: 200, body: { access_token: 'e2e', token_type: 'Bearer', expires_in: 3600, user_id: scenario.account } }
    case 'GET /messages':
      if (scenario.fails('chat:messages')) return fail(500)
      return { status: 200, body: { messages: scenario.chatHistory } }
  }
  return undefined
}

/** The open chat sockets of a scenario, so a test can deliver messages to the page. */
const sockets = new WeakMap<Scenario, Set<WebSocketRoute>>()

/** Fakes the chat socket: confirms the connection and acknowledges messages. */
export function serveChatSocket(scenario: Scenario, socket: WebSocketRoute) {
  if (!sockets.has(scenario)) sockets.set(scenario, new Set())
  sockets.get(scenario)!.add(socket)
  socket.onClose(() => sockets.get(scenario)!.delete(socket))
  socket.onMessage((data) => {
    const { msg_id, to, body } = JSON.parse(String(data))
    scenario.chatSent.push({ to, body })
    socket.send(JSON.stringify({ type: 'ack', msg_id }))
  })
  socket.send(JSON.stringify({ type: 'ready', user_id: scenario.account }))
}

/** Delivers a direct message over every open chat socket of the scenario. */
export function deliverChat(scenario: Scenario, message: ChatMessage) {
  for (const socket of sockets.get(scenario) ?? []) socket.send(JSON.stringify({ type: 'dm', message }))
}

/** The number of chat sockets the page holds open. */
export function openChatSockets(scenario: Scenario) {
  return sockets.get(scenario)?.size ?? 0
}
