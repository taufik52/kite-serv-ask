import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, NETWORKS } from "../src/config.js";

const baseEnv = (over = {}) => ({
  KITE_NETWORK: "testnet",
  PRICE_USD: "0.01",
  PAY_TO: "0xAa6f2603ac7Cc63E16FA001F662023716cC1a767",
  ...over,
});

describe("config", () => {
  it("testnet defaults: pieUSD 18 decimals, $0.01 = 10^16 units", () => {
    const c = loadConfig(baseEnv());
    assert.equal(c.network.caip2, "eip155:2368");
    assert.equal(c.network.asset, NETWORKS.testnet.asset);
    assert.equal(c.amount, "10000000000000000");
    assert.equal(c.facilitatorUrl, "https://facilitator.pieverse.io/v2");
  });

  it("mainnet: USDC.e 6 decimals, $0.01 = 10000 units", () => {
    const c = loadConfig(baseEnv({ KITE_NETWORK: "mainnet" }));
    assert.equal(c.network.caip2, "eip155:2366");
    assert.equal(c.amount, "10000");
  });

  it("price $0.001 on mainnet = 1000 units", () => {
    const c = loadConfig(baseEnv({ KITE_NETWORK: "mainnet", PRICE_USD: "0.001" }));
    assert.equal(c.amount, "1000");
  });

  it("rejects unknown network and bad prices", () => {
    assert.throws(() => loadConfig(baseEnv({ KITE_NETWORK: "solana" })), /Unknown KITE_NETWORK/);
    assert.throws(() => loadConfig(baseEnv({ PRICE_USD: "0" })), /Invalid PRICE_USD/);
    assert.throws(() => loadConfig(baseEnv({ PRICE_USD: "abc" })), /Invalid PRICE_USD/);
    assert.throws(() => loadConfig(baseEnv({ PRICE_USD: "0.0000001" })), /Invalid PRICE_USD/);
  });
});
