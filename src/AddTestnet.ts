// utils/keplr.ts
export const keplrChainInfos: Record<string, Record<string, unknown>> = {
  'rebel-2': {
    chainId: "rebel-2",
    chainName: "Terra Classic Testnet",
    rpc: "https://rebel-rpc.luncgoblins.com",
    rest: "https://rebel-lcd.luncgoblins.com",
    bip44: { coinType: 330 },
    bech32Config: {
      bech32PrefixAccAddr: "terra",
      bech32PrefixAccPub: "terrapub",
      bech32PrefixValAddr: "terravaloper",
      bech32PrefixValPub: "terravaloperpub",
      bech32PrefixConsAddr: "terravalcons",
      bech32PrefixConsPub: "terravalconspub",
    },
    currencies: [
      { coinDenom: "LUNC", coinMinimalDenom: "uluna", coinDecimals: 6 },
    ],
    feeCurrencies: [
      {
        coinDenom: "LUNC",
        coinMinimalDenom: "uluna",
        coinDecimals: 6,
        gasPriceStep: { low: 29, average: 29, high: 29 },
      },
    ],
    stakeCurrency: { coinDenom: "LUNC", coinMinimalDenom: "uluna", coinDecimals: 6 },
    features: ["terra-classic-fee", "ibc-transfer", "cosmwasm"],   // falls zutreffend
  }
};

const UNSUPPORTED = ['rebel-2'];

type KeplrWithSuggest = {
  experimentalSuggestChain: (chainInfo: Record<string, unknown>) => Promise<void>;
  enable: (chainId: string) => Promise<void>;
};

export async function ensureChainAddedKeplr(chain: string) {
  if (!UNSUPPORTED.some((val) => val === chain)) {
    return;
  }
  
  if (!("keplr" in window)){
    console.error("Keplr not found");
    return;
  }
  
  try{
    const keplr = window.keplr as unknown as KeplrWithSuggest;
    await keplr.experimentalSuggestChain(keplrChainInfos[chain]);
    await keplr.enable(chain);
  } catch{
    alert(`It was not possible to add and enable ${chain}`);
    console.error("Keplr nicht gefunden");
  }
}
