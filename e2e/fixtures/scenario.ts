import { Chess } from 'chess.js'
import type { GameInfo, JoinableGame } from '../../src/Common.ts'

// Response shapes follow the types in src/ and have not been compared with
// live rebel-2 responses yet.

export const ME = 'terra1e2eplayerme0000000000000000000000000me'
export const OPPONENT = 'terra1e2eopponent000000000000000000000000opp'
export const GAME = 'terra1e2egame00000000000000000000000000game1'

export interface ChainProfile {
  address: string
  name: string
  display_name: string
  bio: string | null
  image: string | null
}

export interface ChainGameRecord {
  id: number
  game_address: string
  factory_address: string
  player_white: string
  player_black: string
  is_ongoing: boolean
  creation_time: number
  winner: string | null
}

export interface ChainGame {
  info: GameInfo
  moves: string[]
}

export interface ChatMessage {
  id: string
  sender: string
  recipient: string
  body: string
  created_at: string
}

/** A contract call that the app signed and broadcast. */
export interface Execution {
  sender: string
  contract: string
  msg: Record<string, unknown>
  funds: { denom: string; amount: string }[]
}

/**
 * The state behind all fakes. Tests change it before or during a run; the app
 * sees the change on its next request, as with a real chain.
 */
export class Scenario {
  /** The account that the fake Keplr offers. */
  account = ME
  games = new Map<string, ChainGame>()
  joinableGames: JoinableGame[] = []
  gameRecords: ChainGameRecord[] = []
  profiles = new Map<string, ChainProfile>()
  leaderboard: [address: string, elo: number][] = []
  /** Balances in uluna. Unlisted addresses hold nothing. */
  balances = new Map<string, number>([[ME, 1_000_000_000]])
  chatHistory: ChatMessage[] = []
  /** Every contract call the chain accepted, in order. */
  executions: Execution[] = []

  /** Adds a running daily game in the position after `moves`. */
  addGame(address = GAME, { white = ME, black = OPPONENT, moves = [] as string[] } = {}): ChainGame {
    const now = Math.floor(Date.now() / 1000)
    const perMove = 24 * 3600
    const game: ChainGame = {
      moves: [],
      info: {
        board: new Chess().fen(),
        players: [white, black],
        turn: 'white',
        is_finished: false,
        winner: '',
        no_show: false,
        timeout: false,
        fullmoves: 1,
        created: now,
        last_move_time: now,
        move_timeout: perMove,
        game_start_timeout: perMove,
        time_control: { daily: { per_move: perMove } },
        remaining_times: [perMove, perMove],
        open_draw_offer: null,
      },
    }
    this.games.set(address, game)
    for (const move of moves) this.applyMove(address, move)
    return game
  }

  /** Plays a move on the fake chain. Throws when it is illegal. */
  applyMove(address: string, uci: string) {
    const game = this.games.get(address)
    if (!game) throw new Error(`No game at ${address}`)
    const chess = new Chess(game.info.board)
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    if (chess.isGameOver()) throw new Error('The fake chain does not support finished games')
    game.moves.push(uci)
    game.info.board = chess.fen()
    game.info.turn = chess.turn() === 'w' ? 'white' : 'black'
    game.info.fullmoves = chess.moveNumber()
    game.info.last_move_time = Math.floor(Date.now() / 1000)
  }

  /**
   * Applies a broadcast contract call and records it. Throws when the contract
   * would reject the call, and for every call this fake does not model yet, so
   * that a test never mistakes an ignored call for a successful one.
   */
  execute(execution: Execution) {
    const { sender, contract, msg } = execution
    const move = msg.move as { uci: string; offer_draw: boolean } | undefined
    if (!move) throw new Error(`The fake chain does not support ${JSON.stringify(msg)}`)
    if (move.offer_draw) throw new Error('The fake chain does not support draw offers')

    const info = this.games.get(contract)?.info
    if (!info) throw new Error(`No game at ${contract}`)
    if (info.players[info.turn === 'white' ? 0 : 1] !== sender) throw new Error('Not your turn')
    this.applyMove(contract, move.uci)
    this.executions.push(execution)
  }
}
