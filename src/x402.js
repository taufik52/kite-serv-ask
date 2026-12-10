// x402 v2 payment flow against the Kite facilitator (Pieverse).
// Shape follows the x402 v2 spec and the official Kite template contract:
//   402 + PAYMENT-REQUIRED (base64 JSON) -> client signs EIP-3009 auth ->
//   PAYMENT-SIGNATURE header -> facilitator /v2/verify -> upstream ->
//   facilitator /v2/settle -> 200 + PAYMENT-RESPONSE (tx hash).
// No wallet code here: the buyer signs, the facilitator broadcasts and pays gas.
import { createHash } from "node:crypto";

export const X402_VERSION = 2;

/** Build the x402 v2 payment requirements object for one paid call. */
export function buildPaymentRequirements(config) {
  const { network, payTo, amount } = config;
  return {
    scheme: "exact",
    network: network.caip2,
    asset: network.asset,
    amount,
    payTo,
    maxTimeoutSeconds: 60,
    extra: { name: network.assetName, version: network.assetVersion },
  };
}

/** Encode the 402 challenge: { x402Version, accepts: [requirements] }. */
export function encodePaymentRequired(config) {
  const challenge = {
    x402Version: X402_VERSION,
    accepts: [buildPaymentRequirements(config)],
  };
  return Buffer.from(JSON.stringify(challenge), "utf8").toString("base64");
}

/** Decode a PAYMENT-SIGNATURE header (base64 JSON) into a payload object. */
export function decodePaymentSignature(header) {
  if (!header || typeof header !== "string") {
    throw new Error("Missing PAYMENT-SIGNATURE header");
  }
  let payload;
  try {
    payload = JSON.parse(
      Buffer.from(header.trim(), "base64").toString("utf8"),
    );
  } catch {
    throw new Error("PAYMENT-SIGNATURE is not valid base64 JSON");
  }
  if (!payload || typeof payload !== "object" || !payload.payload) {
    throw new Error("PAYMENT-SIGNATURE has no payload");
  }
  return payload;
}

/** Stable id for replay protection: hash of the signed authorization. */
export function paymentId(payload) {
  const auth = payload?.payload?.authorization ?? payload?.payload ?? payload;
  return createHash("sha256")
    .update(JSON.stringify(auth))
    .digest("hex");
}

async function postJson(url, body, timeoutMs = 30000) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Facilitator answered non-JSON; keep the raw text for the error path.
  }
  return { status: res.status, data, text };
}

/** Ask the facilitator whether a signed payment is valid (no funds move). */
export async function facilitatorVerify(config, paymentPayload) {
  const { status, data, text } = await postJson(
    `${config.facilitatorUrl}/verify`,
    {
      x402Version: X402_VERSION,
      paymentPayload,
      paymentRequirements: buildPaymentRequirements(config),
    },
  );
  if (status !== 200 || !data) {
    throw new Error(
      `Facilitator /verify failed (HTTP ${status}): ${text.slice(0, 200)}`,
    );
  }
  return data; // { isValid, payer?, invalidReason? }
}

/** Ask the facilitator to settle a verified payment on-chain. */
export async function facilitatorSettle(config, paymentPayload) {
  const { status, data, text } = await postJson(
    `${config.facilitatorUrl}/settle`,
    {
      x402Version: X402_VERSION,
      paymentPayload,
      paymentRequirements: buildPaymentRequirements(config),
    },
  );
  if (status !== 200 || !data) {
    throw new Error(
      `Facilitator /settle failed (HTTP ${status}): ${text.slice(0, 200)}`,
    );
  }
  return data; // { success, transaction?, network?, payer?, errorReason? }
}

/** What the facilitator says it supports (live probe, no auth needed). */
export async function facilitatorSupported(config) {
  const res = await fetch(`${config.facilitatorUrl}/supported`, {
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // keep raw text
  }
  return { status: res.status, data, text };
}

/** Encode the PAYMENT-RESPONSE header sent back after a settled call. */
export function encodePaymentResponse(settleResult, config) {
  const body = {
    success: true,
    transaction: settleResult.transaction ?? null,
    network: settleResult.network ?? config.network.caip2,
    payer: settleResult.payer ?? null,
  };
  return Buffer.from(JSON.stringify(body), "utf8").toString("base64");
}
