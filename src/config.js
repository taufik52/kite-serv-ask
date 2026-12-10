// Kite network reference (docs.gokite.ai / gokite-ai/kite-x402-services).
// Mainnet: eip155:2366, USDC.e (6 decimals), EIP-712 domain "Bridged USDC (Kite AI)" v2.
// Testnet: eip155:2368, pieUSD (18 decimals), EIP-712 domain "pieUSD" v1.
// Facilitator (both networks): https://facilitator.pieverse.io/v2
export const NETWORKS = {
  mainnet: {
    name: "mainnet",
    caip2: "eip155:2366",
    asset: "0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e",
    assetName: "Bridged USDC (Kite AI)",
    assetVersion: "2",
    decimals: 6,
    rpc: "https://rpc.gokite.ai",
  },
  testnet: {
    name: "testnet",
    caip2: "eip155:2368",
    asset: "0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A",
    assetName: "pieUSD",
    assetVersion: "1",
    decimals: 18,
    rpc: "https://rpc-testnet.gokite.ai",
  },
};

export const FACILITATOR_URL =
  process.env.FACILITATOR_URL || "https://facilitator.pieverse.io/v2";

export const SERV_BASE_URL =
  process.env.SERV_BASE_URL || "https://inference-api.openserv.ai";

// Default payee: Cipoz's public payout wallet (receives USDC.e / pieUSD).
// Override with PAY_TO. This is a public address only -- no private key here.
export const PAY_TO =
  process.env.PAY_TO || "0xAa6f2603ac7Cc63E16FA001F662023716cC1a767";

export function loadConfig(env = process.env) {
  const networkName = (env.KITE_NETWORK || "testnet").toLowerCase();
  const network = NETWORKS[networkName];
  if (!network) {
    throw new Error(
      `Unknown KITE_NETWORK "${networkName}" (want "mainnet" or "testnet")`,
    );
  }
  const priceUsd = env.PRICE_USD || "0.01";
  if (!/^\d+(\.\d{1,6})?$/.test(priceUsd) || Number(priceUsd) <= 0) {
    throw new Error(`Invalid PRICE_USD "${priceUsd}"`);
  }
  // Integer token units for the 402 challenge: price * 10^decimals.
  // String math on purpose: Number(price) * 10^18 loses precision.
  const [whole, frac = ""] = priceUsd.split(".");
  const paddedFrac = (frac + "0".repeat(network.decimals)).slice(
    0,
    network.decimals,
  );
  const amount = BigInt(whole + paddedFrac);
  return {
    network,
    facilitatorUrl: (env.FACILITATOR_URL || FACILITATOR_URL).replace(/\/$/, ""),
    payTo: env.PAY_TO || PAY_TO,
    priceUsd,
    amount: amount.toString(),
    port: Number(env.PORT || 8080),
    servApiKey: env.SERV_API_KEY || "",
    // Optional: saved SERV graph id (gr_...) created in the OpenServ console.
    // When set, /v1/ask runs that graph via the Responses API; otherwise it
    // uses plain SERV Reasoning chat completions.
    servGraphId: env.SERV_GRAPH_ID || "",
    servModel: env.SERV_MODEL || "gpt-4o-mini",
    servBaseUrl: (env.SERV_BASE_URL || SERV_BASE_URL).replace(/\/$/, ""),
  };
}
