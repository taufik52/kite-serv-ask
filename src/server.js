// kite-serv-ask: pay-per-answer SERV Reasoning API, paid on the Kite chain
// via x402 v2 (Pieverse facilitator). Order of operations, per Kite's own
// rule: verify payment -> call SERV -> settle ONLY after SERV succeeds.
// The buyer is never charged for a failed answer.
import express from "express";
import {
  buildPaymentRequirements,
  decodePaymentSignature,
  encodePaymentRequired,
  encodePaymentResponse,
  facilitatorSettle,
  facilitatorVerify,
  paymentId,
} from "./x402.js";
import { askServ, ServError } from "./serv.js";

export function createApp(config, deps = {}) {
  const verify = deps.verify ?? facilitatorVerify;
  const settle = deps.settle ?? facilitatorSettle;
  const ask = deps.ask ?? askServ;
  // Replay guard: settled payment ids, in-memory only (single process).
  const settled = new Set();

  const app = express();
  app.use(express.json({ limit: "64kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({
      status: "ok",
      service: "kite-serv-ask",
      network: config.network.caip2,
      priceUsd: config.priceUsd,
      servMode: config.servGraphId ? "graph" : "chat",
    });
  });

  // x402 discovery: what this service charges, for agents browsing.
  app.get("/.well-known/x402", (_req, res) => {
    res.json({
      x402Version: 2,
      service: "kite-serv-ask",
      description:
        "Ask SERV Reasoning one question; pay per answer on the Kite chain.",
      accepts: [buildPaymentRequirements(config)],
    });
  });

  app.get("/", (_req, res) => {
    res.json({
      service: "kite-serv-ask",
      network: config.network.caip2,
      priceUsd: config.priceUsd,
      payTo: config.payTo,
      servMode: config.servGraphId ? "graph" : "chat",
      routes: ["GET /healthz", "GET /.well-known/x402", "POST /v1/ask"],
    });
  });

  function send402(res, reason) {
    res
      .status(402)
      .set("PAYMENT-REQUIRED", encodePaymentRequired(config))
      .json({
        error: "Payment Required",
        reason: reason ?? `Pay ${config.priceUsd} USD on ${config.network.caip2} to ask SERV.`,
        accepts: [buildPaymentRequirements(config)],
      });
  }

  app.post("/v1/ask", async (req, res) => {
    // 1. No payment header yet -> 402 challenge.
    const signature = req.headers["payment-signature"];
    if (!signature) return send402(res);

    // 2. Decode the signed payment payload.
    let payload;
    try {
      payload = decodePaymentSignature(signature);
    } catch (e) {
      return send402(res, e.message);
    }
    const id = paymentId(payload);
    if (settled.has(id)) {
      return res.status(409).json({ error: "Payment already settled" });
    }

    // 3. Facilitator verifies the signature + authorization (no funds move).
    let verification;
    try {
      verification = await verify(config, payload);
    } catch (e) {
      return res.status(502).json({ error: `Payment verification failed: ${e.message}` });
    }
    if (!verification.isValid) {
      return send402(res, verification.invalidReason || "Payment invalid");
    }

    // 4. Validate the question (before any money moves).
    const question = req.body?.question;
    if (!question || typeof question !== "string" || !question.trim()) {
      return res
        .status(400)
        .json({ error: "Body must be JSON with a non-empty string field 'question'." });
    }

    // 5. Call SERV (the upstream). On failure: no settle, no answer.
    let result;
    try {
      result = await ask(config, question);
    } catch (e) {
      const status = e instanceof ServError ? e.status : 502;
      return res
        .status(status)
        .json({ error: `SERV call failed: ${e.message}` });
    }

    // 6. Settle on-chain only now that the answer exists.
    let settlement;
    try {
      settlement = await settle(config, payload);
    } catch (e) {
      return res.status(502).json({ error: `Settlement failed: ${e.message}` });
    }
    if (!settlement.success) {
      return res.status(502).json({
        error: `Settlement failed: ${settlement.errorReason || "unknown"}`,
      });
    }

    // 7. Deliver the answer + the on-chain receipt.
    settled.add(id);
    if (settled.size > 10000) settled.clear();
    res
      .set("PAYMENT-RESPONSE", encodePaymentResponse(settlement, config))
      .json({
        answer: result.answer,
        servMode: result.mode,
        usage: result.usage ?? null,
        payment: {
          transaction: settlement.transaction ?? null,
          network: settlement.network ?? config.network.caip2,
          payer: settlement.payer ?? verification.payer ?? null,
        },
      });
  });

  return app;
}
