# SERV graph for kite-serv-ask

The paid endpoint `POST /v1/ask` is answered by SERV Reasoning. There are two
ways the app calls SERV:

- **Chat mode (default, no setup):** plain OpenAI-compatible chat completions
  at `POST /v1/chat/completions`. Works as soon as `SERV_API_KEY` is set.
- **Graph mode (recommended for the Kite × SERV Builder Rewards):** the app
  calls a saved SERV graph via `POST /v1/responses` with `model=<graph id>`.
  Each run becomes a reasoning graph in the OpenServ console — inspectable,
  with decision, cost and tool use per step. That console trace is the
  "SERV Graph" screenshot for the biweekly progress posts.

## Creating the graph

1. Open the OpenServ console and create a new graph.
2. Paste `graph-prompt.txt` as the build prompt (or recreate the nodes by hand
   from `graph-spec.json`).
3. Save it and copy the graph id (`gr_...`).
4. Set `SERV_GRAPH_ID=gr_...` in the app environment and restart.

The graph has no client-side function tools: all reasoning nodes run inside
SERV, so the app only sends the question and reads the answer text.

## Nodes

| Node | Type | Job |
| --- | --- | --- |
| intake | script | Parse + validate the question |
| rules_check | script | Free local rules; blocks injection / secret requests |
| serv_decide | agent | SERV Reasoning answers the question |
| pay_gate | decision | Verified payment -> deliver, else 402 challenge |
| deliver | agent | Format `{answer}` |
| report_unpaid | script | Return the 402 challenge |
