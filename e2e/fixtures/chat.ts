import type { WebSocketRoute } from '@playwright/test'
import type { Scenario } from './scenario.ts'

/** Fakes the chat REST API. Returns undefined for a request it does not know. */
export function answerChat(scenario: Scenario, method: string, url: URL): unknown {
  switch (`${method} ${url.pathname}`) {
    case 'POST /auth/challenge':
      return { challenge_id: 'e2e-challenge', challenge: 'e2e', expires: '2099-01-01T00:00:00Z' }
    case 'POST /auth/verify':
      return { access_token: 'e2e', token_type: 'Bearer', expires_in: 3600, user_id: scenario.account }
    case 'GET /messages':
      return { messages: scenario.chatHistory }
  }
  return undefined
}

/** Fakes the chat socket: confirms the connection and acknowledges messages. */
export function serveChatSocket(scenario: Scenario, socket: WebSocketRoute) {
  socket.onMessage((data) => {
    const { msg_id } = JSON.parse(String(data))
    socket.send(JSON.stringify({ type: 'ack', msg_id }))
  })
  socket.send(JSON.stringify({ type: 'ready', user_id: scenario.account }))
}
