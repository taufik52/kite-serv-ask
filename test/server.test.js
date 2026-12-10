import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/server.js";

const config = loadConfig({
  KITE_NETWORK: "testnet",
  PRICE_USD: "0.01",
  PAY_TO: "0xAa6f2603ac7Cc63E16FA001F662023716cC1a767",
});

const goodPayload = {
  x402Version: 2,
  scheme: "exact",
  network: "eip155:2368",
  payload: { authorization: { from: "0xBuyer", nonce: "0x99" } },
};
const goodHeader = Buffer.from(JSON.stringify(goodPayload)).toString("base64");

let server;
let base;
let settleCalls = 0;
before(
  () =>
    new Promise((resolve) => {
      const app = createApp(config, {
        verify: async (_cfg, p) => ({
          isValid: p.payload.authorization.from === "0xBuyer",
          payer: "0xBuyer",
          invalidReason: "bad payer",
        }),
        settle: async () => {
          settleCalls += 1;
          return {
            success: true,
            transaction: "0xSettleTxHash",
            network: "eip155:2368",
            payer: "0xBuyer",
          };
        },
        ask: async (_cfg, q) => {
          if (q === "boom") throw new Error("SERV is down");
          return { answer: `Answer to: ${q}`, mode: "chat", usage: null };
        },
      });
      server = app.listen(0, "127.0.0.1", () => {
        base = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    }),
);
after(() => new Promise((resolve) => server.close(resolve)));

const ask = (headers = {}, body = { question: "What is 2+2?" }) =>
  fetch(`${base}/v1/ask`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("POST /v1/ask", () => {
  it("no payment -> 402 with PAYMENT-REQUIRED challenge", async () => {
    const res = await ask();
    assert.equal(res.status, 402);
    const challenge = JSON.parse(
      Buffer.from(res.headers.get("payment-required"), "base64").toString("utf8"),
    );
    assert.equal(challenge.x402Version, 2);
    assert.equal(challenge.accepts[0].network, "eip155:2368");
    assert.equal(challenge.accepts[0].amount, "10000000000000000");
  });

  it("bad payment -> 402; valid payment -> 200 with answer + tx receipt", async () => {
    const bad = await ask({
      "payment-signature": Buffer.from(
        JSON.stringify({
          ...goodPayload,
          payload: { authorization: { from: "0xEvil", nonce: "0x01" } },
        }),
      ).toString("base64"),
    });
    assert.equal(bad.status, 402);

    const res = await ask({ "payment-signature": goodHeader });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.answer, "Answer to: What is 2+2?");
    assert.equal(data.payment.transaction, "0xSettleTxHash");
    const respHeader = JSON.parse(
      Buffer.from(res.headers.get("payment-response"), "base64").toString("utf8"),
    );
    assert.equal(respHeader.transaction, "0xSettleTxHash");
  });

  it("replaying the same payment -> 409, no second settle", async () => {
    const res = await ask({ "payment-signature": goodHeader });
    assert.equal(res.status, 409);
  });

  it("SERV failure -> 502 and settle is NOT called", async () => {
    const callsBefore = settleCalls;
    const payload2 = {
      ...goodPayload,
      payload: { authorization: { from: "0xBuyer", nonce: "0x100" } },
    };
    const res = await ask(
      {
        "payment-signature": Buffer.from(JSON.stringify(payload2)).toString("base64"),
      },
      { question: "boom" },
    );
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /SERV/);
    assert.equal(settleCalls, callsBefore); // no settle after a failed answer
  });

  it("healthz and discovery are free", async () => {
    const h = await fetch(`${base}/healthz`);
    assert.equal(h.status, 200);
    assert.equal((await h.json()).status, "ok");
    const d = await fetch(`${base}/.well-known/x402`);
    assert.equal(d.status, 200);
    assert.equal((await d.json()).x402Version, 2);
  });
});
