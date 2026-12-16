import { Chess } from 'chess.js'
import type { GameInfo, JoinableGame } from '../../src/Common.ts'
import { getFactoryAddr, getNameServiceAddr } from '../../src/Common.ts'

// Response shapes follow the types in src/ and have not been compared with
// live rebel-2 responses yet. The contract source was not available when the
// fake chain was written: its rules follow what the app expects and the notes
// in HELP-ME-player-clocks.md. Each rule that is a guess says so.

export const ME = 'terra1e2eplayerme0000000000000000000000000me'
export const OPPONENT = 'terra1e2eopponent000000000000000000000000opp'
export const THIRD = 'terra1e2ethirdparty0000000000000000000000third'
export const GAME = 'terra1e2egame00000000000000000000000000game1'

const chain = { chainId: 'rebel-2' } as Parameters<typeof getFactoryAddr>[0]
export const FACTORY = { daily: getFactoryAddr(chain, 'daily'), live: getFactoryAddr(chain, 'live') }
export const NAME_SERVICE = getNameServiceAddr(chain)!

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
  /**
   * The stored state. `remaining_times` holds the clocks at the last move; the
   * query subtracts the time since then, see `Scenario.gameInfo`.
   */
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

/** An event of a transaction result, as the app reads it from `txResponse.events`. */
export interface TxEvent {
  type: string
  attributes: { key: string; value: string }[]
}

/**
 * Names of the requests a test can make fail on purpose. A failing request
 * answers with an error, never with silence: the network guard would report
 * silence as an unhandled request.
 */
export type Failure =
  | 'keplr:enable'
  | 'chat:challenge'
  | 'chat:verify'
  | 'chat:messages'
  | `lcd:${string}`

type Message = Record<string, Record<string, unknown>>
type Handler = (execution: Execution, args: never) => TxEvent[] | void

/**
 * The state behind all fakes. Tests change it before or during a run; the app
 * sees the change on its next request, as with a real chain.
 */
export class Scenario {
  /** The account that the fake Keplr offers. */
  account = ME
  games = new Map<string, ChainGame>()
  /** Open offers. `mode` says which factory holds one; the default is daily. */
  joinableGames: (JoinableGame & { mode?: 'daily' | 'live' })[] = []
  /** Joinable game ids that an opponent accepted, with their game address. */
  startedGames = new Map<string, string>()
  gameRecords: ChainGameRecord[] = []
  profiles = new Map<string, ChainProfile>()
  leaderboard: [address: string, elo: number][] = []
  /** Balances in uluna. Unlisted addresses hold nothing. Game contracts hold the stakes. */
  balances = new Map<string, number>([[ME, 1_000_000_000]])
  chatHistory: ChatMessage[] = []
  /** Direct messages the page sent over the chat socket, in order. */
  chatSent: { to: string; body: string }[] = []
  /** Every contract call the chain accepted, in order. */
  executions: Execution[] = []
  /**
   * Every contract call the page tried, accepted or not: a simulation or a
   * broadcast. A test that expects no transaction checks this list.
   */
  attempts: Execution[] = []
  /** Requests that answer with an error until the test removes them. */
  failures = new Set<Failure>()
  /** Seconds that `advanceTime` added on top of the real clock. */
  clockOffset = 0

  private nextId = 1

  /** The chain's current time in seconds. It moves with the page clock, see `advanceTime`. */
  now() {
    return Math.floor(Date.now() / 1000) + this.clockOffset
  }

  fails(failure: Failure) {
    return this.failures.has(failure)
  }

  /** Adds an open offer to the daily factory, by default from the opponent and an hour old. */
  addOffer(fields: Partial<JoinableGame> & { id: string; mode?: 'daily' | 'live' }) {
    const offer = {
      opponent: OPPONENT,
      opponent_color: null,
      recipient: null,
      create_time: this.now() - 3600,
      bet: 5_000_000,
      fee: 500_000,
      ...fields,
    }
    this.joinableGames.push(offer)
    return offer
  }

  /** Adds a name-service profile with a display name and no bio or image. */
  addProfile(address: string, displayName: string) {
    this.profiles.set(address, { address, name: displayName.toLowerCase(), display_name: displayName, bio: null, image: null })
  }

  /** Adds a running daily game in the position after `moves`. */
  addGame(address = GAME, { white = ME, black = OPPONENT, moves = [] as string[], perMove = 24 * 3600 } = {}): ChainGame {
    const now = this.now()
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

  /**
   * Adds a game that has already ended. `winner` is an address, or empty for a
   * draw. The stake stays in the contract until the winner claims it.
   */
  addFinishedGame(address = GAME, { white = ME, black = OPPONENT, moves = ['e2e4', 'e7e5'], winner = ME, balance = 10_000_000 } = {}) {
    const game = this.addGame(address, { white, black, moves })
    game.info.is_finished = true
    game.info.winner = winner
    this.balances.set(address, balance)
    return game
  }

  /** The `game_info` answer: the stored state with the clock of the side to move run down. */
  gameInfo(address: string): GameInfo | undefined {
    const game = this.games.get(address)
    if (!game) return undefined
    const info = structuredClone(game.info)
    // Guess from HELP-ME-player-clocks.md: both modes subtract the time since
    // the last move from the side to move only.
    if (info.remaining_times && !info.is_finished) {
      const side = info.turn === 'white' ? 0 : 1
      info.remaining_times[side] = Math.max(0, info.remaining_times[side] - (this.now() - info.last_move_time))
    }
    return info
  }

  /** Plays a move on the fake chain. Throws when it is illegal. */
  applyMove(address: string, uci: string) {
    const game = this.games.get(address)
    if (!game) throw new Error(`No game at ${address}`)
    const chess = new Chess(game.info.board)
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    const { info } = game
    const now = this.now()
    const control = info.time_control
    if (control && 'daily' in control) {
      // Daily: every move resets both sides to the time per move.
      info.remaining_times = [control.daily.per_move, control.daily.per_move]
    } else if (control && info.remaining_times) {
      // Classical: the mover's clock loses the time taken and gains the increment.
      const side = info.turn === 'white' ? 0 : 1
      const left = Math.max(0, info.remaining_times[side] - (now - info.last_move_time))
      info.remaining_times[side] = left + control.classical.increment
    }
    game.moves.push(uci)
    info.board = chess.fen()
    info.turn = chess.turn() === 'w' ? 'white' : 'black'
    info.fullmoves = chess.moveNumber()
    info.last_move_time = now
    if (chess.isCheckmate()) {
      info.is_finished = true
      info.winner = info.players[info.turn === 'white' ? 1 : 0]
    } else if (chess.isGameOver()) {
      info.is_finished = true
      info.winner = ''
    }
  }

  /**
   * Applies the calls of one transaction and returns its events. Like a real
   * chain, it applies all of them or, when one is rejected, none: the calls
   * run on a copy first, and the error of the copy is thrown. With `dryRun`
   * it only checks them, as a simulation does.
   */
  transact(executions: Execution[], { dryRun = false } = {}): TxEvent[] {
    const copy = this.copy()
    const events = executions.flatMap((execution) => copy.execute(execution))
    if (dryRun) return events
    return executions.flatMap((execution) => this.execute(execution))
  }

  /** A separate scenario with the same chain state. */
  private copy(): Scenario {
    const state = structuredClone({
      account: this.account,
      games: this.games,
      joinableGames: this.joinableGames,
      startedGames: this.startedGames,
      profiles: this.profiles,
      balances: this.balances,
      executions: this.executions,
      clockOffset: this.clockOffset,
      nextId: this.nextId,
    })
    return Object.assign(new Scenario(), state)
  }

  /**
   * Applies one contract call, records it and returns the events of its
   * transaction. Throws when the contract would reject the call, and for
   * every call this fake does not model, so that a test never mistakes an
   * ignored call for a successful one.
   */
  execute(execution: Execution): TxEvent[] {
    const { contract, msg } = execution
    const [name, args] = Object.entries(msg as Message)[0] ?? []
    const handlers = contract === FACTORY.daily || contract === FACTORY.live
      ? this.factory
      : contract === NAME_SERVICE ? this.nameService : this.game
    const handler = handlers[name] as Handler | undefined
    if (!handler) throw new Error(`The fake chain does not support ${JSON.stringify(msg)} on ${contract}`)
    const events = handler(execution, args as never) ?? []
    this.executions.push(execution)
    return events
  }

  /** Takes the attached funds from the sender. Throws unless they are exactly `expected` uluna. */
  private pay(execution: Execution, expected: number) {
    const amount = execution.funds.filter((c) => c.denom === 'uluna').reduce((sum, c) => sum + Number(c.amount), 0)
    if (amount !== expected) throw new Error('Funds must equal bet plus fee')
    const balance = this.balances.get(execution.sender) ?? 0
    if (balance < amount) throw new Error('insufficient funds')
    this.balances.set(execution.sender, balance - amount)
  }

  private factory: Record<string, Handler> = {
    create_joinable_game: (execution, { bet, with_color, recipient, move_timeout }: {
      bet: string; with_color: 'White' | 'Black' | null; recipient: string | null; move_timeout?: number
    }) => {
      const fee = Math.floor(Number(bet) / 10)
      this.pay(execution, Number(bet) + fee)
      const id = `e2e-${this.nextId++}`
      this.joinableGames.push({
        mode: execution.contract === FACTORY.live ? 'live' : 'daily',
        id,
        opponent: execution.sender,
        opponent_color: with_color,
        recipient,
        create_time: this.now(),
        move_timeout,
        bet: Number(bet),
        fee,
      })
      return [{ type: 'wasm', attributes: [{ key: 'game_id', value: id }] }]
    },

    join_game: (execution, { id, with_color }: { id: string; with_color: 'White' | 'Black' | null }) => {
      const offer = this.joinableGames.find((g) => g.id === id)
      if (!offer) throw new Error(`No joinable game ${id}`)
      if (offer.opponent === execution.sender) throw new Error('Cannot join your own game')
      if (offer.recipient && offer.recipient !== execution.sender) throw new Error('Challenge is for another player')
      if (with_color && with_color === offer.opponent_color) throw new Error('Color already taken')
      this.pay(execution, offer.bet + offer.fee)

      // Guess: Random lets the creator's choice decide, else the joiner plays Black.
      const joinerWhite = with_color === 'White' || offer.opponent_color === 'Black'
      const address = `terra1e2egame${String(this.nextId++).padStart(30, '0')}`
      this.addGame(address, {
        white: joinerWhite ? execution.sender : offer.opponent,
        black: joinerWhite ? offer.opponent : execution.sender,
        perMove: offer.move_timeout ?? 24 * 3600,
      })
      this.balances.set(address, 2 * offer.bet)
      this.joinableGames = this.joinableGames.filter((g) => g !== offer)
      this.startedGames.set(id, address)
      return [{ type: 'instantiate', attributes: [{ key: '_contract_address', value: address }] }]
    },

    remove_unaccepted_challenge: (execution, { game_id }: { game_id: string }) => {
      const offer = this.joinableGames.find((g) => g.id === game_id)
      if (!offer) throw new Error(`No joinable game ${game_id}`)
      if (offer.opponent !== execution.sender) throw new Error('Only the creator can retract')
      this.joinableGames = this.joinableGames.filter((g) => g !== offer)
    },
  }

  private nameService: Record<string, Handler> = {
    set_profile: (execution, { name, bio, image }: { name: string; bio: string | null; image: string | null }) => {
      const taken = [...this.profiles.values()].some((p) => p.name === name.toLowerCase() && p.address !== execution.sender)
      if (taken) throw new Error('Name is taken')
      this.profiles.set(execution.sender, { address: execution.sender, name: name.toLowerCase(), display_name: name, bio, image })
    },
    delete_profile: (execution) => {
      this.profiles.delete(execution.sender)
    },
  }

  private game: Record<string, Handler> = {
    move: (execution, { uci, offer_draw }: { uci: string; offer_draw: boolean }) => {
      const info = this.running(execution)
      if (info.players[info.turn === 'white' ? 0 : 1] !== execution.sender) throw new Error('Not your turn')
      this.applyMove(execution.contract, uci)
      // Guess: a move replaces any open offer with the mover's own, or with none.
      info.open_draw_offer = offer_draw ? execution.sender : null
    },

    give_up: (execution) => {
      const info = this.running(execution)
      this.finish(info, info.players.find((p) => p !== execution.sender)!)
    },

    claim_draw: (execution) => {
      const info = this.running(execution)
      if (!info.open_draw_offer || info.open_draw_offer === execution.sender) throw new Error('No draw offer to accept')
      this.finish(info, '')
    },

    settle: (execution) => {
      const info = this.games.get(execution.contract)?.info
      if (!info) throw new Error(`No game at ${execution.contract}`)
      if (info.is_finished) throw new Error('Game is finished')
      if (!info.no_show && !info.timeout) throw new Error('Nothing to settle')
      // Guess: a no-show ends without a winner, a timeout loses for the side to move.
      this.finish(info, info.timeout ? info.players[info.turn === 'white' ? 1 : 0] : '')
    },

    claim_balance: (execution) => {
      const info = this.games.get(execution.contract)?.info
      if (!info?.is_finished) throw new Error('Game is not finished')
      if (info.winner && info.winner !== execution.sender) throw new Error('Only the winner can claim')
      const held = this.balances.get(execution.contract) ?? 0
      if (!held) throw new Error('Nothing to claim')
      this.balances.set(execution.contract, 0)
      this.balances.set(execution.sender, (this.balances.get(execution.sender) ?? 0) + held)
    },
  }

  private running({ contract, sender }: Execution) {
    const info = this.games.get(contract)?.info
    if (!info) throw new Error(`No game at ${contract}`)
    if (info.is_finished) throw new Error('Game is finished')
    if (!info.players.includes(sender)) throw new Error('Not a player of this game')
    return info
  }

  private finish(info: GameInfo, winner: string) {
    info.is_finished = true
    info.winner = winner
    info.open_draw_offer = null
  }
}
