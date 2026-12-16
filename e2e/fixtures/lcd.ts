import { getFactoryAddr, getGameDbAddr, getLeaderboardAddr, getNameServiceAddr } from '../../src/Common.ts'
import type { Scenario } from './scenario.ts'

type Query = Record<string, unknown>
type Answers = Record<string, (s: Scenario, args: never, contract: string) => unknown>

const factory: Answers = {
  fee: (_s, { bet }: { bet: string }) => String(Math.floor(Number(bet) / 10)),
  minimum_bet: () => 1,
  // Guess: once accepted, the offer answers with the address of its game.
  joinable_game: (s, { id }: { id: string }) =>
    s.joinableGames.find((g) => g.id === id) ?? (s.startedGames.has(id) ? { id, contract: s.startedGames.get(id) } : null),
  joinable_games: (s) => s.joinableGames,
  challenges_for: (s, { recipient }: { recipient: string }) => s.joinableGames.filter((g) => g.recipient === recipient),
  challenges_by: (s, { creator }: { creator: string }) => s.joinableGames.filter((g) => g.recipient && g.opponent === creator),
}

const gameDb: Answers = {
  games_by_factory: (s, { factory, is_ongoing }: { factory: string; is_ongoing: boolean }) =>
    s.gameRecords.filter((g) => g.factory_address === factory && g.is_ongoing === is_ongoing),
  games_by_player: (s, { player, is_ongoing }: { player: string; is_ongoing: boolean }) =>
    s.gameRecords.filter((g) => [g.player_white, g.player_black].includes(player) && g.is_ongoing === is_ongoing),
}

const leaderboard: Answers = {
  leaderboard: (s, { page, per_page }: { page: number; per_page: number }) =>
    s.leaderboard.slice(page * per_page, (page + 1) * per_page),
}

const nameService: Answers = {
  profile_by_address: (s, { address }: { address: string }) => s.profiles.get(address) ?? null,
  is_name_available: (s, { name }: { name: string }) => ![...s.profiles.values()].some((p) => p.name === name.toLowerCase()),
  search_by_prefix: (s, { prefix, limit }: { prefix: string; limit: number }) =>
    [...s.profiles.values()].filter((p) => p.name.startsWith(prefix.toLowerCase())).slice(0, limit),
}

/** Any other address is a game. An unknown one has no data and answers with an error. */
const game: Answers = {
  game_info: (s, _args, contract) => s.gameInfo(contract),
  history: (s, _args, contract) => s.games.get(contract)?.moves,
}

// Both modes share one scenario state, so a test covers one mode at a time.
const chain = { chainId: 'rebel-2' } as Parameters<typeof getFactoryAddr>[0]
const contracts = new Map<string | null, Answers>([
  [getFactoryAddr(chain, 'daily'), factory],
  [getFactoryAddr(chain, 'live'), factory],
  [getLeaderboardAddr(chain, 'daily'), leaderboard],
  [getLeaderboardAddr(chain, 'live'), leaderboard],
  [getGameDbAddr(chain), gameDb],
  [getNameServiceAddr(chain), nameService],
])

/** Decodes a smart query URL, for tests that wait for or hold a specific query. */
export function lcdQuery(url: URL): { contract: string; name: string; args: unknown } | undefined {
  // The base64 query may itself contain slashes.
  const smart = url.pathname.match(/^\/cosmwasm\/wasm\/v1\/contract\/([^/]+)\/smart\/(.+)$/)
  if (!smart) return undefined
  const query = JSON.parse(Buffer.from(decodeURIComponent(smart[2]), 'base64').toString()) as Query
  const [name, args] = Object.entries(query)[0]
  return { contract: smart[1], name, args }
}

/** Fakes the LCD REST API. Returns undefined for a request it does not know. */
export function answerLcd(scenario: Scenario, url: URL): { status: number; body: unknown } | undefined {
  const smart = lcdQuery(url)
  if (smart) {
    const { contract, name, args } = smart
    if (scenario.fails(`lcd:${name}`)) return { status: 500, body: { code: 13, message: `e2e failure of ${name}` } }
    const answers = contracts.get(contract) ?? game
    if (!(name in answers)) return undefined
    const data = answers[name](scenario, args as never, contract)
    // A contract that does not exist answers with an error instead of data.
    return data === undefined
      ? { status: 500, body: { code: 2, message: 'contract not found' } }
      : { status: 200, body: { data } }
  }

  const balance = url.pathname.match(/^\/cosmos\/bank\/v1beta1\/spendable_balances\/([^/]*)\/by_denom$/)
  if (balance) {
    // The create page also asks while no wallet is connected.
    if (!balance[1]) return { status: 400, body: { code: 3, message: 'empty address' } }
    const amount = scenario.balances.get(balance[1]) ?? 0
    return { status: 200, body: { balance: { denom: url.searchParams.get('denom'), amount: String(amount) } } }
  }
  return undefined
}
