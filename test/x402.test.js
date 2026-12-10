import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { loadConfig } from "../src/config.js";
import {
  buildPaymentRequirements,
  decodePaymentSignature,
  encodePaymentRequired,
  encodePaymentResponse,
  facilitatorSettle,
  facilitatorSupported,
  facilitatorVerify,
  paymentId,
} from "../src/x402.js";

const config = loadConfig({
  KITE_NETWORK: "testnet",
  PRICE_USD: "0.01",
  PAY_TO: "0xAa6f2603ac7Cc63E16FA001F662023716cC1a767",
});

// Fake facilitator speaking the same /v2 wire shape as Pieverse.
let server;
let baseUrl;
let fakeConfig;
const calls = [];
before(
  () =>
    new Promise((resolve) => {
      server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          calls.push(req.url);
          res.setHeader("content-type", "application/json");
          if (req.url === "/v2/supported") {
            return res.end(
              JSON.stringify({
                kinds: [
                  { x402Version: 2, scheme: "exact", network: "eip155:2368" },
                  { x402Version: 2, scheme: "exact", network: "eip155:2366" },
                ],
              }),
            );
          }
          const parsed = JSON.parse(body || "{}");
          if (req.url === "/v2/verify") {
            return res.end(
              JSON.stringify({
                isValid: parsed.paymentPayload?.payload?.authorization?.from ===
                  "0xBuyer",
                payer: "0xBuyer",
                invalidReason: "bad payer",
              }),
            );
          }
          if (req.url === "/v2/settle") {
            return res.end(
              JSON.stringify({
                success: true,
                transaction: "0xSettleTxHash",
                network: "eip155:2368",
                payer: "0xBuyer",
              }),
            );
          }
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "not found" }));
        });
      });
      server.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        fakeConfig = { ...config, facilitatorUrl: `${baseUrl}/v2` };
        resolve();
      });
    }),
);
after(() => new Promise((resolve) => server.close(resolve)));

describe("x402 challenge", () => {
  it("challenge is x402 v2 exact on the Kite testnet asset", () => {
    const req = buildPaymentRequirements(config);
    assert.equal(req.scheme, "exact");
    assert.equal(req.network, "eip155:2368");
    assert.equal(req.asset, "0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A");
    assert.equal(req.amount, "10000000000000000");
    const challenge = JSON.parse(
      Buffer.from(encodePaymentRequired(config), "base64").toString("utf8"),
    );
    assert.equal(challenge.x402Version, 2);
    assert.equal(challenge.accepts.length, 1);
  });

  it("decode round-trips a payment payload; paymentId is stable", () => {
    const payload = {
      x402Version: 2,
      scheme: "exact",
      network: "eip155:2368",
      payload: { authorization: { from: "0xBuyer", nonce: "0x01" } },
    };
    const header = Buffer.from(JSON.stringify(payload)).toString("base64");
    assert.deepEqual(decodePaymentSignature(header), payload);
    assert.equal(paymentId(payload), paymentId(payload));
    assert.throws(() => decodePaymentSignature("!!!not-base64!!!"), /PAYMENT-SIGNATURE/);
    assert.throws(() => decodePaymentSignature("e30="), /no payload/); // "{}"
  });
});

describe("facilitator client (fake)", () => {
  it("/supported lists exact on both Kite networks", async () => {
    const r = await facilitatorSupported(fakeConfig);
    assert.equal(r.status, 200);
    assert.ok(r.data.kinds.some((k) => k.network === "eip155:2368"));
    assert.ok(r.data.kinds.some((k) => k.network === "eip155:2366"));
  });

  it("verify accepts the good payer and rejects others", async () => {
    const good = {
      x402Version: 2,
      payload: { authorization: { from: "0xBuyer" } },
    };
    const bad = {
      x402Version: 2,
      payload: { authorization: { from: "0xEvil" } },
    };
    assert.equal((await facilitatorVerify(fakeConfig, good)).isValid, true);
    assert.equal((await facilitatorVerify(fakeConfig, bad)).isValid, false);
  });

  it("settle returns a tx hash; response header encodes it", async () => {
    const payload = {
      x402Version: 2,
      payload: { authorization: { from: "0xBuyer" } },
    };
    const s = await facilitatorSettle(fakeConfig, payload);
    assert.equal(s.success, true);
    assert.equal(s.transaction, "0xSettleTxHash");
    const decoded = JSON.parse(
      Buffer.from(encodePaymentResponse(s, config), "base64").toString("utf8"),
    );
    assert.equal(decoded.transaction, "0xSettleTxHash");
    assert.equal(decoded.success, true);
  });
});
