// SERV Reasoning client (OpenServ).
// Two modes, both real calls to https://inference-api.openserv.ai:
//  - Graph mode (SERV_GRAPH_ID=gr_... set): POST /v1/responses with
//    model=<graph id>. The graph is created in the OpenServ console from
//    graph/graph-prompt.txt; each run is a reasoning graph you can inspect
//    (and screenshot) in the console.
//  - Chat mode (default): POST /v1/chat/completions, OpenAI-compatible.
//    A system prompt is REQUIRED by SERV on every request.
// Auth: SERV_API_KEY from console.openserv.ai (never commit it).

const SYSTEM_PROMPT =
  "You are kite-serv-ask, a concise paid Q&A service. " +
  "Answer the user's question directly and briefly. " +
  "If the question is unclear, say what is missing instead of guessing.";

export class ServError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function textFromChatResponse(data) {
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === "string" && content.length > 0) return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === "string" ? p : (p?.text ?? "")))
      .join("");
  }
  throw new ServError(502, "SERV chat response had no message content");
}

function textFromResponsesApi(data) {
  // OpenAI Responses shape: output[] with {type:"message", content:[{text}]}.
  // SERV may also include reasoning summaries; the answer text is what we need.
  const out = Array.isArray(data?.output) ? data.output : [];
  const texts = [];
  for (const item of out) {
    if (item?.type === "message" && Array.isArray(item.content)) {
      for (const part of item.content) {
        if (typeof part?.text === "string") texts.push(part.text);
      }
    }
    if (item?.type === "reasoning" && typeof item?.summary === "string") {
      texts.push(item.summary);
    }
  }
  if (texts.length > 0) return texts.join("\n");
  if (typeof data?.output_text === "string" && data.output_text) {
    return data.output_text;
  }
  throw new ServError(502, "SERV graph response had no output text");
}

async function postServ(config, path, body, fetchImpl = fetch) {
  if (!config.servApiKey) {
    throw new ServError(
      500,
      "SERV_API_KEY is not set (get one at console.openserv.ai)",
    );
  }
  const res = await fetchImpl(`${config.servBaseUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.servApiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // keep raw text for the error path
  }
  if (res.status === 401) {
    throw new ServError(
      401,
      "SERV rejected the API key (401). Check SERV_API_KEY.",
    );
  }
  if (res.status === 402) {
    throw new ServError(
      402,
      "SERV organization balance cannot cover this request (402). Top up credits in the console.",
    );
  }
  if (res.status !== 200 || !data) {
    const detail =
      data?.error?.message || data?.error || text.slice(0, 200) || "no body";
    throw new ServError(
      res.status,
      `SERV request failed (HTTP ${res.status}): ${detail}`,
    );
  }
  return data;
}

/**
 * Ask SERV one question.
 * Returns { answer, mode: "graph" | "chat", usage }.
 * `fetchImpl` exists only so tests can inject a mock; production uses fetch.
 */
export async function askServ(config, question, fetchImpl = fetch) {
  if (!question || typeof question !== "string" || !question.trim()) {
    throw new ServError(400, "question must be a non-empty string");
  }
  const q = question.trim().slice(0, 4000);
  if (config.servGraphId) {
    // Graph mode: the saved graph (gr_...) runs the reasoning steps.
    const data = await postServ(
      config,
      "/v1/responses",
      {
        model: config.servGraphId,
        instructions: SYSTEM_PROMPT,
        input: JSON.stringify({ question: q }),
      },
      fetchImpl,
    );
    return {
      answer: textFromResponsesApi(data),
      mode: "graph",
      usage: data?.usage ?? null,
    };
  }
  const data = await postServ(
    config,
    "/v1/chat/completions",
    {
      model: config.servModel,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: q },
      ],
    },
    fetchImpl,
  );
  return {
    answer: textFromChatResponse(data),
    mode: "chat",
    usage: data?.usage ?? null,
  };
}
