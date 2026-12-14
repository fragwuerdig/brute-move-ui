import type { Page } from '@playwright/test'
import type { Scenario } from './scenario.ts'

/**
 * Installs a fake Keplr extension before the app loads. It approves everything
 * and returns dummy signatures: the fake chain does not verify them, so the
 * repository needs no private key. The account is read from the scenario on
 * every request, so a test can switch it.
 */
export async function installKeplr(page: Page, scenario: Scenario) {
  await page.exposeFunction('e2eAccount', () => scenario.account)
  await page.addInitScript(() => {
    const { e2eAccount } = window as unknown as { e2eAccount: () => Promise<string> }
    // A compressed secp256k1 public key has 33 bytes, a signature 64.
    const pubKey = new Uint8Array(33).fill(2)
    const signature = {
      pub_key: { type: 'tendermint/PubKeySecp256k1', value: btoa(String.fromCharCode(...pubKey)) },
      signature: btoa('e'.repeat(64)),
    }
    Object.assign(window, {
      keplr: {
        enable: async () => {},
        experimentalSuggestChain: async () => {},
        getKey: async () => ({
          name: 'e2e',
          bech32Address: await e2eAccount(),
          pubKey,
          algo: 'secp256k1',
          isNanoLedger: false,
        }),
        signDirect: async (_chainId: string, _signer: string, signed: unknown) => ({ signed, signature }),
        signArbitrary: async () => signature,
      },
    })
  })
}
