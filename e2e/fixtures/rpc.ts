import {
  CosmosAuthV1beta1BaseAccount as BaseAccount,
  CosmosAuthV1beta1QueryAccountResponse as QueryAccountResponse,
  CosmosTxV1beta1GetTxResponse as GetTxResponse,
  CosmosTxV1beta1SimulateResponse as SimulateResponse,
  CosmosTxV1beta1TxBody as TxBody,
  CosmosTxV1beta1TxRaw as TxRaw,
  CosmwasmWasmV1MsgExecuteContract as MsgExecuteContract,
} from '@goblinhunt/cosmes/protobufs'
import type { Scenario } from './scenario.ts'

interface RpcRequest {
  id: number
  method: string
  params: Record<string, string>
}

const TX_HASH = 'E2E0'.repeat(16)

/** Fakes the Tendermint RPC. Returns undefined for a call it does not know. */
export function answerRpc(scenario: Scenario, request: RpcRequest): unknown {
  const result = answer(scenario, request)
  return result && { jsonrpc: '2.0', id: request.id, result }
}

function answer(scenario: Scenario, { method, params }: RpcRequest) {
  if (method === 'broadcast_tx_sync') {
    const body = TxBody.fromBinary(TxRaw.fromBinary(Buffer.from(params.tx, 'base64')).bodyBytes)
    try {
      for (const message of body.messages) {
        const { sender, contract, msg, funds } = MsgExecuteContract.fromBinary(message.value)
        scenario.execute({
          sender,
          contract,
          msg: JSON.parse(Buffer.from(msg).toString()),
          funds: funds.map(({ denom, amount }) => ({ denom, amount })),
        })
      }
    } catch (error) {
      return { code: 5, log: String(error), hash: TX_HASH }
    }
    return { code: 0, log: '', hash: TX_HASH }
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
    case '/cosmos.tx.v1beta1.Service/GetTx':
      return value(new GetTxResponse({ tx: {}, txResponse: { txhash: TX_HASH, height: 1n } }))
  }
  return undefined
}

function value(message: { toBinary(): Uint8Array }) {
  return { response: { log: '', value: Buffer.from(message.toBinary()).toString('base64') } }
}
