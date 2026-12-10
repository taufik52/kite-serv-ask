# kite-serv-ask

Pay-per-answer SERV Reasoning API, paid on the Kite chain via **x402 v2**.

Ask SERV one question, pay **$0.01** per answer. A Kite Passport agent pays
with an EIP-3009 authorization; the Pieverse facilitator verifies it and
settles on-chain; the answer is delivered only after the upstream (SERV)
succeeded — the buyer is never charged for a failed answer.

Built for the **Kite × SERV Builder Rewards** (Dec 2026–Feb 2027): the service
uses **SERV Graph** (a saved reasoning graph, called via the Responses API)
and **Kite** (x402 payments on the Kite chain) together.

## How it works

```
POST /v1/ask  {"question": "..."}
  └─ no PAYMENT-SIGNATURE  → 402 + PAYMENT-REQUIRED (x402 v2, scheme exact)
  └─ PAYMENT-SIGNATURE     → facilitator /v2/verify
                              → SERV Reasoning (graph or chat)
                              → facilitator /v2/settle (only on success)
                              → 200 {answer, payment: {transaction, ...}}
                                + PAYMENT-RESPONSE header (tx hash)
```

## Quick start

```sh
cp .env.example .env   # then fill SERV_API_KEY
npm install
npm test               # unit + flow tests (no keys, no funds)
npm start              # listens on :8080
```

```sh
curl -i -X POST localhost:8080/v1/ask \
  -H 'content-type: application/json' \
  -d '{"question":"What is the capital of France?"}'
# → 402 Payment Required + PAYMENT-REQUIRED header
```

A Kite Passport agent pays the 402 with `kpass agent session execute`
(see [Testing with a Passport agent](#testing-with-a-passport-agent)).

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `SERV_API_KEY` | *(required)* | OpenServ key from console.openserv.ai |
| `KITE_NETWORK` | `testnet` | `testnet` (pieUSD, free faucet) or `mainnet` (USDC.e) |
| `PAY_TO` | `0xAa6f…a767` | Wallet receiving the payments |
| `PRICE_USD` | `0.01` | Price per answer, USD (max 6 decimals) |
| `FACILITATOR_URL` | `https://facilitator.pieverse.io/v2` | Kite facilitator (keep the `/v2`) |
| `SERV_GRAPH_ID` | *(empty)* | Saved SERV graph id (`gr_...`) — enables graph mode |
| `SERV_MODEL` | `gpt-4o-mini` | Model for chat mode (pick from the SERV catalog) |
| `PORT` | `8080` | Listen port |

Kite network reference: mainnet `eip155:2366`, USDC.e
`0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e` (6 dp); testnet `eip155:2368`,
pieUSD `0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A` (18 dp).

## SERV Graph

`graph/` holds the reasoning graph behind `/v1/ask`:

- `graph-spec.json` — nodes: intake → rules_check → serv_decide → pay_gate
  → deliver (plus report_unpaid for the 402 path).
- `graph-prompt.txt` — paste into the OpenServ console to create the graph.
- `graph/README.md` — how to create it and set `SERV_GRAPH_ID`.

Without `SERV_GRAPH_ID` the app uses plain SERV Reasoning chat completions.
With it, every answer runs the saved graph — each run is inspectable in the
OpenServ console (decision, cost, tool use), which is the SERV Graph
screenshot for the biweekly progress posts.

## Testing with a Passport agent

Testnet first (free pieUSD, no real money):

```sh
KITE_NETWORK=testnet npm start   # in one terminal
kpass sandbox on
kpass faucet drop --recipient <your-agent-wallet> --token pieUSD
kpass agent session create --task-summary "test kite-serv-ask" \
  --max-amount-per-tx 0.05 --max-total-amount 1 --assets pieUSD --ttl 1h
# approve the printed URL with your passkey, then:
kpass agent session execute --method POST \
  --url "https://<your-public-host>/v1/ask" \
  --data '{"question":"What is the capital of France?"}'
```

The service must be reachable over public https (Kite Passport calls it from
its servers; localhost does not work). Repeat with `KITE_NETWORK=mainnet` and
`--assets USDC` for the live path.

## Endpoints

| Route | Auth | Description |
| --- | --- | --- |
| `GET /healthz` | free | Liveness + network/price/serv mode |
| `GET /.well-known/x402` | free | Pricing + capability discovery |
| `POST /v1/ask` | x402 | `{"question": "..."}` → answer + receipt |

## Honest status

- The x402 verify/settle code is real and talks to the live Pieverse
  facilitator (`/v2/supported` probed live; see `npm test` output notes).
- The SERV client is real and talks to `inference-api.openserv.ai`
  (verified: no key → HTTP 401 from the live API).
- What still needs a human: a `SERV_API_KEY` (console.openserv.ai), a
  `SERV_GRAPH_ID` (create the graph in the console), and a Kite Passport
  session + funded wallet for the first live paid call. No mock payment is
  ever presented as real: tests use a local fake facilitator and say so.
- Settlement only happens after SERV returns an answer. Replay of a settled
  payment is rejected (409).

## License

MIT. See `LICENSE`.
