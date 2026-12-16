import {
  CosmosAuthV1beta1BaseAccount as BaseAccount,
  CosmosAuthV1beta1QueryAccountResponse as QueryAccountResponse,
  CosmosTxV1beta1GetTxRequest as GetTxRequest,
  CosmosTxV1beta1GetTxResponse as GetTxResponse,
  CosmosTxV1beta1SimulateResponse as SimulateResponse,
  CosmosTxV1beta1TxBody as TxBody,
  CosmosTxV1beta1TxRaw as TxRaw,
  CosmwasmWasmV1MsgExecuteContract as MsgExecuteContract,
} from '@goblinhunt/cosmes/protobufs'
import type { Scenario, TxEvent } from './scenario.ts'

interface RpcRequest {
  id: number
  method: string
  params: Record<string, string>
}

/** The events of each accepted transaction, by hash, for the lookup that `pollTx` makes. */
const transactions = new WeakMap<Scenario, Map<string, TxEvent[]>>()

/** Fakes the Tendermint RPC. Returns undefined for a call it does not know. */
export function answerRpc(scenario: Scenario, request: RpcRequest): unknown {
  const result = answer(scenario, request)
  return result && { jsonrpc: '2.0', id: request.id, result }
}

function answer(scenario: Scenario, { method, params }: RpcRequest) {
  if (!transactions.has(scenario)) transactions.set(scenario, new Map())
  const accepted = transactions.get(scenario)!

  if (method === 'broadcast_tx_sync') {
    const body = TxBody.fromBinary(TxRaw.fromBinary(Buffer.from(params.tx, 'base64')).bodyBytes)
    const hash = (accepted.size + 1).toString(16).toUpperCase().padStart(64, 'E')
    const events: TxEvent[] = []
    try {
      for (const message of body.messages) {
        const { sender, contract, msg, funds } = MsgExecuteContract.fromBinary(message.value)
        events.push(...scenario.execute({
          sender,
          contract,
          msg: JSON.parse(Buffer.from(msg).toString()),
          funds: funds.map(({ denom, amount }) => ({ denom, amount })),
        }))
      }
    } catch (error) {
      return { code: 5, log: String(error), hash }
    }
    accepted.set(hash, events)
    return { code: 0, log: '', hash }
  }
  if (method !== 'abci_query') return undefined

  switch (params.path) {
    case '/cosmos.auth.v1beta1.Query/Account':
      return value(new QueryAccountResponse({
        account: {
          typeUrl: `/${BaseAccount.typeName}`,
          value: new BaseAccount({ address: scenario.account, accountNumber: 1n, sequence: 1n }).toBinary(),
        },
      }))
    case '/cosmos.tx.v1beta1.Service/Simulate':
      return value(new SimulateResponse({ gasInfo: { gasWanted: 200_000n, gasUsed: 100_000n } }))
    case '/cosmos.tx.v1beta1.Service/GetTx': {
      const { hash } = GetTxRequest.fromBinary(Buffer.from(params.data, 'hex'))
      const events = accepted.get(hash)
      // An unknown hash would be a fake defect: the app only asks for hashes it broadcast.
      if (!events) return undefined
      return value(new GetTxResponse({ tx: {}, txResponse: { txhash: hash, height: 1n, events } }))
    }
  }
  return undefined
}

function value(message: { toBinary(): Uint8Array }) {
  return { response: { log: '', value: Buffer.from(message.toBinary()).toString('base64') } }
}
