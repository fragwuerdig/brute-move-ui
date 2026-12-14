import type { Scenario } from './scenario.ts'

type Query = Record<string, unknown>

/** Answers CosmWasm smart queries by message name. */
const queries: Record<string, (s: Scenario, args: never, contract: string) => unknown> = {
  // Game contract
  game_info: (s, _args, contract) => s.games.get(contract)?.info,
  history: (s, _args, contract) => s.games.get(contract)?.moves,
  // Factory
  fee: (_s, { bet }: { bet: string }) => String(Math.floor(Number(bet) / 10)),
  minimum_bet: () => 1,
  joinable_game: (s, { id }: { id: string }) => s.joinableGames.find((g) => g.id === id) ?? null,
  joinable_games: (s) => s.joinableGames,
  challenges_for: (s, { recipient }: { recipient: string }) => s.joinableGames.filter((g) => g.recipient === recipient),
  challenges_by: (s, { creator }: { creator: string }) => s.joinableGames.filter((g) => g.recipient && g.opponent === creator),
  // Game database
  games_by_factory: (s, { factory, is_ongoing }: { factory: string; is_ongoing: boolean }) =>
    s.gameRecords.filter((g) => g.factory_address === factory && g.is_ongoing === is_ongoing),
  games_by_player: (s, { player, is_ongoing }: { player: string; is_ongoing: boolean }) =>
    s.gameRecords.filter((g) => [g.player_white, g.player_black].includes(player) && g.is_ongoing === is_ongoing),
  // Leaderboard
  leaderboard: (s, { page, per_page }: { page: number; per_page: number }) =>
    s.leaderboard.slice(page * per_page, (page + 1) * per_page),
  // Name service
  profile_by_address: (s, { address }: { address: string }) => s.profiles.get(address) ?? null,
  is_name_available: (s, { name }: { name: string }) => ![...s.profiles.values()].some((p) => p.name === name.toLowerCase()),
  search_by_prefix: (s, { prefix, limit }: { prefix: string; limit: number }) =>
    [...s.profiles.values()].filter((p) => p.name.startsWith(prefix.toLowerCase())).slice(0, limit),
}

/** Fakes the LCD REST API. Returns undefined for a request it does not know. */
export function answerLcd(scenario: Scenario, url: URL): { status: number; body: unknown } | undefined {
  // The base64 query may itself contain slashes.
  const smart = url.pathname.match(/^\/cosmwasm\/wasm\/v1\/contract\/([^/]+)\/smart\/(.+)$/)
  if (smart) {
    const [, contract, encoded] = smart
    const query = JSON.parse(Buffer.from(decodeURIComponent(encoded), 'base64').toString()) as Query
    const [name, args] = Object.entries(query)[0]
    if (!(name in queries)) return undefined
    const data = queries[name](scenario, args as never, contract)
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
