import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { askServ, ServError } from "../src/serv.js";

const jsonRes = (status, data) =>
  new Response(JSON.stringify(data), { status });

const chatConfig = {
  servApiKey: "test-key",
  servBaseUrl: "https://inference-api.openserv.ai",
  servModel: "gpt-4o-mini",
  servGraphId: "",
};
const graphConfig = { ...chatConfig, servGraphId: "gr_test123" };

describe("askServ", () => {
  it("chat mode: posts system+user to /v1/chat/completions, returns text", async () => {
    let seen;
    const fakeFetch = async (url, opts) => {
      seen = { url, body: JSON.parse(opts.body) };
      return jsonRes(200, {
        choices: [{ message: { content: "Paris." } }],
        usage: { total_tokens: 42 },
      });
    };
    const r = await askServ(chatConfig, "What is the capital of France?", fakeFetch);
    assert.equal(r.answer, "Paris.");
    assert.equal(r.mode, "chat");
    assert.equal(seen.url, "https://inference-api.openserv.ai/v1/chat/completions");
    assert.equal(seen.body.messages[0].role, "system"); // system prompt required
    assert.equal(seen.body.messages[1].content, "What is the capital of France?");
  });

  it("graph mode: posts model=gr_... to /v1/responses with instructions", async () => {
    let seen;
    const fakeFetch = async (url, opts) => {
      seen = { url, body: JSON.parse(opts.body) };
      return jsonRes(200, {
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Graph answer." }],
          },
        ],
      });
    };
    const r = await askServ(graphConfig, "Hello?", fakeFetch);
    assert.equal(r.answer, "Graph answer.");
    assert.equal(r.mode, "graph");
    assert.equal(seen.url, "https://inference-api.openserv.ai/v1/responses");
    assert.equal(seen.body.model, "gr_test123");
    assert.ok(seen.body.instructions.length > 0);
  });

  it("401 surfaces as a clear ServError; missing key fails before fetch", async () => {
    const fakeFetch = async () => jsonRes(401, { error: "Missing or invalid API key" });
    await assert.rejects(
      () => askServ(chatConfig, "hi", fakeFetch),
      (e) => e instanceof ServError && e.status === 401,
    );
    let called = false;
    const neverFetch = async () => {
      called = true;
      return jsonRes(200, {});
    };
    await assert.rejects(() => askServ({ ...chatConfig, servApiKey: "" }, "hi", neverFetch), /SERV_API_KEY/);
    assert.equal(called, false);
  });

  it("rejects empty questions", async () => {
    await assert.rejects(() => askServ(chatConfig, "   ", async () => jsonRes(200, {})), /non-empty/);
  });
});
