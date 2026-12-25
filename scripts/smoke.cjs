// Smoke check: runs the built gateway against fake providers on loopback, with the request inspector off and on,
// the Claude Code settings writer, its status line and the usage history against a temporary folder,
// the setup check, the provider list file, the update check against a fake release server,
// and the provider balance check and model lists against fake providers.
// Usage: npm run smoke
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { startGateway, desktopGatewayModelId } = require(path.join(__dirname, "..", "dist", "gateway.js"));

const GW = 43991, UP = 43992, TOKEN = "smoke-token";
const seen = [];
const counters = {};
// While on, the fake provider's rel-down models answer 503, as a provider that is down does.
const outage = { on: true };
let passed = 0;
const check = (name, fn) => Promise.resolve().then(fn).then(() => { passed++; console.log(`  ok  ${name}`); }, (error) => { console.error(`FAIL  ${name}\n      ${error.message}`); process.exitCode = 1; });

const upstream = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const body = raw ? JSON.parse(raw) : {};
    seen.push({ url: req.url, headers: req.headers, body });
    const json = (status, value, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(value)); };
    const sse = (frames) => { res.writeHead(200, { "content-type": "text/event-stream" }); for (const frame of frames) res.write(frame); res.end(); };
    const data = (value, event) => `${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(value)}\n\n`;

    if (req.url.startsWith("/oa/")) {
      const hits = (counters[body.model] = (counters[body.model] || 0) + 1);
      if (body.model === "down") return json(500, { error: { message: "boom" } });
      if (body.model.startsWith("rel-down") && outage.on) return json(503, { error: { message: "overloaded" } });
      if (body.model === "rel-auth") return json(401, { error: { message: "Invalid API key" } });
      if (body.model === "rel-bad") return json(400, { error: { message: "tools.0.input_schema is invalid" } });
      if (body.model === "overflow") return json(400, { error: { message: "This model's maximum context length is 8192 tokens." } });
      if (body.model === "flaky" && hits <= 2) return json(503, { error: { message: "busy" } });
      if (body.model === "no-usage-opt" && body.stream_options) return json(400, { error: { message: "Unrecognized request argument supplied: stream_options" } });
      if (body.model === "leaky") return json(401, { error: { message: `Invalid key: ${req.headers.authorization}` } });
      // Describes the image it was sent, naming the last characters of its data so each image's description can be told apart.
      if (body.model === "eye") return json(200, { id: "c2", choices: [{ message: { content: `A terminal that reads: npm ERR! missing script (${String(body.messages?.[0]?.content?.[0]?.image_url?.url ?? "").slice(-4)})` }, finish_reason: "stop" }], usage: { prompt_tokens: 600, completion_tokens: 40 } });
      // OpenRouter searches when its server tool is sent; its citations come flat or nested, so both are given, and one twice.
      if (body.model === "search-slow") return setTimeout(() => json(200, { id: "c6", choices: [{ message: { content: "late" }, finish_reason: "stop" }] }), 1500);
      if (body.model === "search-plain") return json(200, { id: "c7", choices: [{ message: { content: "Nothing to cite." }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 4 } });
      if (body.model === "search-garbled") { res.writeHead(200, { "content-type": "application/json" }); return res.end("<html>busy</html>"); }
      if (body.model === "search-empty") return json(200, { id: "c5", choices: [{ message: { content: "" }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 0 } });
      if ((body.tools || []).some((tool) => tool.type === "openrouter:web_search")) return json(200, { id: "c4", choices: [{ message: { content: "Model Bridge 0.3 came out this week.", annotations: [
        { type: "url_citation", url_citation: { url: "https://example.com/release", title: "Release notes", start_index: 0, end_index: 10 } },
        { type: "url_citation", url: "https://example.org/news", title: "News" },
        { type: "url_citation", url_citation: { url: "https://example.com/release", title: "Release notes" } },
        { type: "url_citation", url: "https://example.org/untitled" }] }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 60 } });
      if (body.model === "eye-empty") return json(200, { id: "c3", choices: [{ message: { content: "" }, finish_reason: "stop" }], usage: { prompt_tokens: 600, completion_tokens: 0 } });
      if (!body.stream) return json(200, { id: "c1", choices: [{ message: { content: "merhaba" }, finish_reason: "stop" }], usage: { prompt_tokens: 111, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 100 } } });
      return sse([
        data({ choices: [{ delta: { reasoning_content: "thinking it over" } }] }),
        data({ choices: [{ delta: { content: "Reading " } }] }),
        data({ choices: [{ delta: { content: "the file." } }] }),
        data({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "Read", arguments: "{\"file_" } }] } }] }),
        data({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "path\":\"a.txt\"}" } }] } }] }),
        data({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
        ...(body.stream_options?.include_usage ? [data({ choices: [], usage: { prompt_tokens: 1234, completion_tokens: 56 } })] : []),
        "data: [DONE]\n\n"
      ]);
    }
    // Gemini searches with the google_search tool and names its sources in groundingMetadata.
    if (req.url.startsWith("/gm/") && req.url.includes(":generateContent") && (body.tools || []).some((tool) => "google_search" in tool)) return json(200, {
      candidates: [{ content: { parts: [{ text: "Gemini found the release." }] }, finishReason: "STOP", groundingMetadata: { webSearchQueries: ["model bridge release"], groundingChunks: [{ web: { uri: "https://vertexaisearch.example/redirect/1", title: "example.com" } }, { web: { uri: "https://vertexaisearch.example/redirect/2", title: "github.com" } }, { web: { uri: "https://vertexaisearch.example/redirect/3" } }] } }],
      usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 12 } });
    if (req.url.startsWith("/gm/")) return sse([
      data({ candidates: [{ content: { parts: [{ text: "planning", thought: true }] } }] }),
      data({ candidates: [{ content: { parts: [{ text: "Sure." }, { functionCall: { name: "Read", args: { file_path: "a.txt" } }, thoughtSignature: "SIG-123" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 7, thoughtsTokenCount: 3 } })
    ]);
    // OpenAI Responses searches with the web_search tool and cites in the message's annotations.
    if (req.url.startsWith("/rs/") && (body.tools || []).some((tool) => tool.type === "web_search")) return json(200, { id: "resp_s", status: "completed", output: [
      { type: "web_search_call", id: "ws_1", status: "completed" },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "Responses found it.", annotations: [{ type: "url_citation", url: "https://example.net/a", title: "A page", start_index: 0, end_index: 9 }] }] }],
      usage: { input_tokens: 70, output_tokens: 8 } });
    if (req.url.startsWith("/rs/")) return sse([
      data({ type: "response.output_text.delta", delta: "Hi" }, "response.output_text.delta"),
      data({ type: "response.output_item.added", item: { type: "function_call", id: "fc_1", call_id: "call_9", name: "Read" } }, "response.output_item.added"),
      data({ type: "response.function_call_arguments.delta", item_id: "fc_1", delta: "{\"file_path\":\"b.txt\"}" }, "response.function_call_arguments.delta"),
      data({ type: "response.completed", response: { status: "completed", usage: { input_tokens: 40, output_tokens: 9 } } }, "response.completed")
    ]);
    if (req.url === "/an/v1/messages/count_tokens") return json(200, { input_tokens: 77 });
    if (req.url.startsWith("/an/")) {
      // An Anthropic API model searches by itself and answers with its own result blocks.
      if ((body.tools || []).some((tool) => String(tool.type).startsWith("web_search_")) && !body.stream && (body.tools || []).length === 1) return json(200, { id: "msg_s", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "server_tool_use", id: "srvtoolu_an", name: "web_search", input: { query: "model bridge release" } }, { type: "web_search_tool_result", tool_use_id: "srvtoolu_an", content: [{ type: "web_search_result", title: "Native", url: "https://example.com/native", encrypted_content: "enc", page_age: null }] }, { type: "text", text: "Anthropic searched." }],
        usage: { input_tokens: 30, output_tokens: 9, server_tool_use: { web_search_requests: 1 } } });
      if (body.model === "an-err") return json(429, { type: "error", error: { type: "rate_limit_error", message: "slow down" } }, { "retry-after": "7" });
      return sse([
        data({ type: "message_start", message: { id: "msg_1", model: body.model, usage: { input_tokens: 21, cache_creation_input_tokens: 300, cache_read_input_tokens: 4000, output_tokens: 1 } } }, "message_start"),
        data({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 17 } }, "message_delta"),
        data({ type: "message_stop" }, "message_stop")
      ]);
    }
    json(404, { error: { message: "unknown fake route" } });
  });
});

const route = (alias, upstreamModel, extra = {}) => ({ desktopModelId: alias, upstreamModelId: upstreamModel, behavesAs: "claude-sonnet-5", enabled: true, ...extra });
const profiles = [
  { secret: "sk-up", profile: { id: "p1", providerId: "custom", label: "Chat", apiFormat: "openai", auth: "bearer", enabled: true, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`, headers: { "X-Team": "blue" },
      models: [route("oa-plain", "plain", { displayName: "Plain One", inputPrice: 2, outputPrice: 10, cachedInputPrice: 0.5 }), route("oa-nousage", "no-usage-opt"), route("oa-flaky", "flaky"), route("oa-down", "down", { fallbacks: ["gm-pro"] }), route("oa-overflow", "overflow"), route("oa-off", "plain", { enabled: false })] } },
  { secret: "g-key", profile: { id: "p2", providerId: "google", label: "Gemini", apiFormat: "google", auth: "google-api-key", enabled: true, upstreamBaseUrl: `http://127.0.0.1:${UP}/gm`, models: [route("gm-pro", "gemini-3-pro", { supports1m: true })] } },
  { secret: "r-key", profile: { id: "p3", providerId: "openai", label: "Responses", apiFormat: "responses", auth: "bearer", enabled: true, upstreamBaseUrl: `http://127.0.0.1:${UP}/rs/v1`, models: [route("rs-gpt", "gpt-5-codex")] } },
  { secret: "a-key", profile: { id: "p4", providerId: "anthropic", label: "Native", apiFormat: "anthropic", auth: "x-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/an`, models: [route("an-sonnet", "claude-x", { inputPrice: 3, outputPrice: 15, cachedInputPrice: 0.3 }), route("an-err", "an-err", { inputPrice: 3, outputPrice: 15 })] } },
  { profile: { id: "p5", providerId: "custom", label: "Disabled", apiFormat: "openai", auth: "none", enabled: false, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`, models: [route("hidden", "plain")] } }
];

const request = (model, stream, extra = {}) => ({
  model, stream, max_tokens: 4096, thinking: { type: "adaptive" },
  system: [{ type: "text", text: "You are Claude Code.", cache_control: { type: "ephemeral" } }],
  tools: [
    { name: "Read", description: "Read a file", input_schema: { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", additionalProperties: false, properties: { file_path: { type: "string" }, mode: { const: "text" }, limit: { type: ["integer", "null"], exclusiveMinimum: 0 } }, required: ["file_path", "ghost"] } },
    { name: "mcp__db__query", description: "Deferred tool", defer_loading: true, input_schema: { type: "object", properties: {} } },
    { type: "web_search_20250305", name: "web_search" }
  ],
  messages: [
    { role: "user", content: [{ type: "text", text: "read a.txt" }] },
    { role: "assistant", content: [{ type: "thinking", thinking: "...", signature: "sig" }, { type: "text", text: "On it." }, { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "a.txt" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: [{ type: "text", text: "contents" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] }, { type: "text", text: "continue" }] }
  ],
  ...extra
});

async function call(pathname, body, headers = { authorization: `Bearer ${TOKEN}` }) {
  const response = await fetch(`http://127.0.0.1:${GW}${pathname}`, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "context-1m-2025-08-07", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  const events = text.split("\n\n").filter((frame) => frame.includes("data:")).map((frame) => JSON.parse(frame.split("\n").find((line) => line.startsWith("data:")).slice(5)));
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, headers: response.headers, text, events, json };
}
const lastSeen = () => seen[seen.length - 1];

(async () => {
  await new Promise((resolve) => upstream.listen(UP, "127.0.0.1", resolve));
  const logs = [];
  const details = new Map();
  let inspecting = false;
  let imageModel;
  let searchModel;
  let cooldowns;
  let sessions;
  const gateway = await startGateway({ port: GW, gatewayToken: TOKEN, profiles: () => profiles, inspect: () => inspecting, imageModel: () => imageModel, searchModel: () => searchModel, cooldowns: () => cooldowns, session: (id) => sessions?.session(id), onLog: (entry, detail) => { logs.push(entry); sessions?.record(entry); if (detail) details.set(entry.id, detail); } });

  await check("rejects a wrong gateway key and accepts x-api-key", async () => {
    assert.equal((await call("/v1/models", null, { authorization: "Bearer nope" })).status, 401);
    assert.equal((await call("/v1/models", null, { "x-api-key": TOKEN })).status, 200);
  });
  await check("lists enabled routes from every enabled provider", async () => {
    // Claude Desktop rejects IDs that do not look like Claude models, so every route is listed under a stable hashed ID.
    const desktopId = (profileId, alias) => desktopGatewayModelId(profileId, { desktopModelId: alias });
    const routes = [["p1", "oa-plain"], ["p1", "oa-nousage"], ["p1", "oa-flaky"], ["p1", "oa-down"], ["p1", "oa-overflow"], ["p2", "gm-pro"], ["p3", "rs-gpt"], ["p4", "an-sonnet"], ["p4", "an-err"]];
    const { json } = await call("/v1/models?limit=1000");
    const ids = json.data.map((model) => model.id);
    assert.deepEqual(ids, routes.map(([profileId, alias]) => desktopId(profileId, alias)));
    assert.ok(ids.every((id) => /^claude-[0-9a-f]{16}$/.test(id)), "Every listed ID must look like a Claude model ID.");
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(json.data[0].display_name, "Plain One");
    assert.equal(json.data.find((model) => model.id === desktopId("p2", "gm-pro")).supports_1m, true);
  });
  await check("answers 404 for a model that is not routed", async () => {
    assert.equal((await call("/v1/messages", request("hidden", false))).status, 404);
    assert.equal((await call("/v1/messages", request("oa-off", false))).status, 404);
  });
  await check("a request for a model no enabled route answers is listed as not routed, under the ID it asked for", async () => {
    const before = logs.length;
    const { status, json } = await call("/v1/messages", request("claude-haiku-5-5", true));
    assert.equal(status, 404);
    assert.equal(json.error.message, 'Model Bridge has no enabled model called "claude-haiku-5-5".');
    assert.equal(logs.length, before + 1);
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.provider, entry.upstreamModel, entry.status, entry.notRouted, entry.stream, entry.attempts, entry.inputTokens, "format" in entry, "cost" in entry], ["claude-haiku-5-5", "", "", 404, true, true, 0, 0, false, false]);
    assert.equal(entry.error, json.error.message);
    // Requests from Claude Code carry Model Bridge's header, and are told where to choose a model for the job.
    const fromClaudeCode = await call("/v1/messages", request("claude-opus-5-5", false), { authorization: `Bearer ${TOKEN}`, "x-model-bridge-client": "claude-code" });
    assert.match(fromClaudeCode.json.error.message, /^Model Bridge has no enabled model called "claude-opus-5-5"\. .*Claude Code page/);
    // Counting tokens asks no model for an answer, so it is not listed.
    const listed = logs.length;
    assert.equal((await call("/v1/messages/count_tokens", request("claude-haiku-5-5", false))).status, 404);
    assert.equal(logs.length, listed);
  });
  await check("a request that carries Model Bridge's Claude Code header is listed as coming from Claude Code", async () => {
    await call("/v1/messages", request("oa-plain", false), { authorization: `Bearer ${TOKEN}`, "x-model-bridge-client": "claude-code" });
    const served = logs[logs.length - 1];
    await call("/v1/messages", request("claude-opus-5-5", false), { authorization: `Bearer ${TOKEN}`, "x-model-bridge-client": "claude-code" });
    const unrouted = logs[logs.length - 1];
    await call("/v1/messages", request("oa-plain", false));
    const other = logs[logs.length - 1];
    assert.deepEqual([served.status, served.client, unrouted.notRouted, unrouted.client, other.status, "client" in other], [200, "claude-code", true, "claude-code", 200, false]);
  });
  await check("chat completions: complete response with cached-token usage", async () => {
    const { status, json } = await call("/v1/messages", request("oa-plain", false));
    assert.equal(status, 200);
    assert.equal(json.content[0].text, "merhaba");
    assert.deepEqual([json.usage.input_tokens, json.usage.cache_read_input_tokens, json.usage.output_tokens], [11, 100, 3]);
  });
  await check("chat completions: request translation", async () => {
    await call("/v1/messages", request("oa-plain[1m]", true));
    const { body, headers } = lastSeen();
    assert.equal(body.model, "plain");
    assert.deepEqual(body.messages.map((message) => message.role), ["system", "user", "assistant", "tool", "user"]);
    assert.equal(body.messages[2].content, "On it.");
    assert.equal(body.messages[3].content, "contents");
    assert.equal(body.messages[4].content[0].type, "image_url");
    assert.deepEqual(body.tools.map((tool) => tool.function.name), ["Read", "mcp__db__query"]);
    assert.deepEqual(body.stream_options, { include_usage: true });
    assert.equal(headers["x-team"], "blue");
    assert.equal(headers.authorization, "Bearer sk-up");
  });
  await check("chat completions: stream becomes ordered Anthropic events with real usage", async () => {
    const { events } = await call("/v1/messages", request("oa-plain", true));
    const shape = events.map((event) => event.type === "content_block_start" ? `start:${event.content_block.type}` : event.type === "content_block_stop" ? `stop:${event.index}` : event.type);
    assert.deepEqual(shape.filter((item) => item !== "content_block_delta"), ["message_start", "start:thinking", "stop:0", "start:text", "stop:1", "start:tool_use", "stop:2", "message_delta", "message_stop"]);
    const args = events.filter((event) => event.delta?.type === "input_json_delta").map((event) => event.delta.partial_json).join("");
    assert.deepEqual(JSON.parse(args), { file_path: "a.txt" });
    const final = events.find((event) => event.type === "message_delta");
    assert.equal(final.delta.stop_reason, "tool_use");
    assert.deepEqual([final.usage.input_tokens, final.usage.output_tokens], [1234, 56]);
  });
  await check("drops reasoning when the client did not ask for thinking", async () => {
    const { events } = await call("/v1/messages", request("oa-plain", true, { thinking: undefined }));
    assert.equal(events.some((event) => event.content_block?.type === "thinking"), false);
  });
  await check("retries without stream_options when a server rejects it, with estimated usage", async () => {
    const { status, events } = await call("/v1/messages", request("oa-nousage", true));
    assert.equal(status, 200);
    const usage = events.find((event) => event.type === "message_delta").usage;
    assert.ok(usage.input_tokens > 50 && usage.output_tokens > 0, JSON.stringify(usage));
  });
  await check("retries 503 and succeeds on the third attempt", async () => {
    const { status } = await call("/v1/messages", request("oa-flaky", false));
    assert.equal(status, 200);
    assert.equal(logs[logs.length - 1].attempts, 3);
  });
  await check("falls back to another provider's model when the primary keeps failing", async () => {
    const { status, events } = await call("/v1/messages", request("oa-down", true));
    assert.equal(status, 200);
    assert.equal(events[0].message.model, "gm-pro");
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.provider, entry.fallbackFrom], ["gm-pro", "Gemini", "oa-down"]);
  });
  await check("maps a provider context overflow to the phrase Claude Code compacts on", async () => {
    const { status, json } = await call("/v1/messages", request("oa-overflow", false));
    assert.equal(status, 400);
    assert.match(json.error.message, /^prompt is too long/);
  });
  await check("gemini: sanitised tool schema, thinking, and thought-signature round trip", async () => {
    const first = await call("/v1/messages", request("gm-pro", true));
    const sent = lastSeen();
    assert.equal(sent.url, "/gm/v1beta/models/gemini-3-pro:streamGenerateContent?alt=sse");
    assert.equal(sent.headers["x-goog-api-key"], "g-key");
    const schema = sent.body.tools[0].functionDeclarations[0].parameters;
    assert.deepEqual(Object.keys(schema).sort(), ["properties", "required", "type"]);
    assert.deepEqual(schema.required, ["file_path"]);
    assert.deepEqual(schema.properties.mode, { enum: ["text"], type: "string" });
    assert.deepEqual(schema.properties.limit, { nullable: true, type: "integer" });
    assert.equal(sent.body.generationConfig.thinkingConfig.includeThoughts, true);
    const blocks = first.events.filter((event) => event.type === "content_block_start").map((event) => event.content_block);
    assert.deepEqual(blocks.map((block) => block.type), ["thinking", "text", "tool_use"]);
    assert.equal(first.events.find((event) => event.type === "message_delta").usage.output_tokens, 10);
    const followUp = request("gm-pro", true);
    followUp.messages.push({ role: "assistant", content: [{ type: "tool_use", id: blocks[2].id, name: "Read", input: { file_path: "a.txt" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: blocks[2].id, content: "done" }] });
    await call("/v1/messages", followUp);
    const modelTurn = lastSeen().body.contents.filter((content) => content.role === "model").pop();
    assert.equal(modelTurn.parts[0].thoughtSignature, "SIG-123");
  });
  await check("responses: assistant history uses output_text and the stream yields a tool call", async () => {
    const { events } = await call("/v1/messages", request("rs-gpt", true));
    const sent = lastSeen().body;
    assert.equal(sent.input.find((item) => item.role === "assistant").content[0].type, "output_text");
    assert.equal(sent.input.find((item) => item.type === "function_call_output").output, "contents");
    assert.equal(sent.reasoning.summary, "auto");
    const tool = events.find((event) => event.content_block?.type === "tool_use").content_block;
    assert.deepEqual([tool.id, tool.name], ["call_9", "Read"]);
    assert.equal(events.find((event) => event.type === "message_delta").usage.input_tokens, 40);
  });
  await check("anthropic: passthrough keeps body and beta headers, logs usage", async () => {
    const { status, events } = await call("/v1/messages", request("an-sonnet", true));
    const sent = lastSeen();
    assert.equal(status, 200);
    assert.equal(sent.body.model, "claude-x");
    assert.equal(sent.body.system[0].cache_control.type, "ephemeral");
    assert.equal(sent.headers["anthropic-beta"], "context-1m-2025-08-07");
    assert.equal(sent.headers["x-api-key"], "a-key");
    assert.equal(events.length, 3);
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.inputTokens, entry.outputTokens], [21, 17]);
  });
  await check("anthropic: provider errors are forwarded unchanged", async () => {
    const { status, json, headers } = await call("/v1/messages", request("an-err", false));
    assert.equal(status, 429);
    assert.deepEqual(json, { type: "error", error: { type: "rate_limit_error", message: "slow down" } });
    assert.equal(headers.get("retry-after"), "7");
  });
  await check("count_tokens: exact for anthropic, estimated otherwise", async () => {
    assert.equal((await call("/v1/messages/count_tokens", request("an-sonnet", false))).json.input_tokens, 77);
    assert.ok((await call("/v1/messages/count_tokens", request("oa-plain", false))).json.input_tokens > 50);
  });
  await check("profile edits apply without restarting the gateway", async () => {
    profiles[4].profile.enabled = true;
    assert.equal((await call("/v1/messages", request("hidden", false))).status, 200);
    profiles[4].profile.enabled = false;
  });

  // ---------- a model's output limit and context window ----------
  const limited = [
    { secret: "sk-up", profile: { id: "p6", providerId: "custom", label: "Limited", apiFormat: "openai", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`,
        models: [route("lim-out", "plain", { maxOutputTokens: 1000 }), route("lim-window", "plain", { contextWindow: 3000 }), route("lim-both", "plain", { maxOutputTokens: 500, contextWindow: 3000 }), route("lim-small", "plain", { contextWindow: 1200, fallbacks: ["lim-out"] })] } },
    { secret: "a-key", profile: { id: "p7", providerId: "anthropic", label: "Limited native", apiFormat: "anthropic", auth: "x-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/an`,
        models: [route("lim-an", "claude-x", { maxOutputTokens: 4096 }), route("lim-an-tiny", "claude-x", { maxOutputTokens: 1000 })] } }
  ];
  profiles.push(...limited);
  const estimate = async (body) => (await call("/v1/messages/count_tokens", { ...body, model: "oa-plain" })).json.input_tokens;
  const sentMaxTokens = async (body) => { await call("/v1/messages", body); return lastSeen().body.max_tokens; };
  const sentThinking = async (alias, thinking) => { await call("/v1/messages", request(alias, true, { max_tokens: 16000, thinking })); const { body } = lastSeen(); return [body.max_tokens, body.thinking]; };
  // About 1,500 tokens: with the fixture's own prompt it leaves less than 1,024 of a 3,000-token window.
  const longer = (extra = {}) => { const body = request("lim-window", false, extra); body.messages.push({ role: "assistant", content: "ok" }, { role: "user", content: "word ".repeat(1200) }); return body; };

  await check("limits: a request asking for more output than the model's limit is lowered to it, and no other request is changed", async () => {
    assert.equal(await sentMaxTokens(request("lim-out", false, { max_tokens: 32000 })), 1000);
    assert.equal(await sentMaxTokens(request("lim-an", true, { max_tokens: 32000 })), 4096);
    assert.equal(await sentMaxTokens(request("lim-out", false, { max_tokens: 800 })), 800, "a request within the limit is not raised to it");
    assert.equal(await sentMaxTokens(request("oa-plain", false, { max_tokens: 64000 })), 64000, "a model without a limit gets what the client asked for");
    const { max_tokens: _, ...withoutMaxTokens } = request("lim-out", false);
    await call("/v1/messages", withoutMaxTokens);
    assert.equal("max_tokens" in lastSeen().body, false, "max_tokens is not added to a request that has none");
  });
  await check("limits: a fixed thinking budget is kept below a lowered max_tokens", async () => {
    assert.deepEqual(await sentThinking("lim-an", { type: "enabled", budget_tokens: 10000 }), [4096, { type: "enabled", budget_tokens: 2048 }]);
    assert.deepEqual(await sentThinking("lim-an", { type: "enabled", budget_tokens: 2000 }), [4096, { type: "enabled", budget_tokens: 2000 }], "a budget that still fits is kept");
    assert.deepEqual(await sentThinking("lim-an", { type: "adaptive" }), [4096, { type: "adaptive" }]);
    // The Anthropic API wants 1,024 <= budget < max_tokens, so there is no valid budget under a limit of 1,000.
    assert.deepEqual(await sentThinking("lim-an-tiny", { type: "enabled", budget_tokens: 10000 }), [1000, { type: "disabled" }]);
    const { applyLimits } = require(path.join(__dirname, "..", "dist", "limits.js"));
    const body = { max_tokens: 9000, thinking: { type: "enabled", budget_tokens: 8000 }, messages: [] };
    assert.equal(applyLimits(body, { desktopModelId: "x", maxOutputTokens: 1500 }).body.thinking.budget_tokens, 1024);
    assert.deepEqual([body.max_tokens, body.thinking.budget_tokens], [9000, 8000], "the client's own request is left as it came: a fallback model has other limits");
    const plain = { max_tokens: 9000, messages: [] };
    assert.deepEqual([applyLimits(plain, { desktopModelId: "x", maxOutputTokens: 1500 }).body.max_tokens, plain.max_tokens], [1500, 9000]);
  });
  await check("limits: max_tokens is kept within the room the prompt leaves in the model's context window", async () => {
    const prompt = await estimate(request("lim-window", false));
    assert.ok(prompt > 100 && prompt < 1900, `the fixture prompt is estimated at ${prompt} tokens`);
    assert.equal(await sentMaxTokens(request("lim-window", false, { max_tokens: 32000 })), 3000 - prompt);
    assert.equal(await sentMaxTokens(request("lim-window", false, { max_tokens: 200 })), 200);
    assert.equal(await sentMaxTokens(request("lim-both", false, { max_tokens: 32000 })), 500, "the smaller of the output limit and the room applies");
  });
  await check("limits: a prompt that leaves no room for an answer is refused in the words clients shorten a conversation on, and the provider is not called", async () => {
    const prompt = await estimate(longer());
    assert.ok(prompt > 3000 - 1024 && prompt < 3000, `the longer prompt is estimated at ${prompt} tokens`);
    const calls = seen.length; const logged = logs.length;
    const { status, json } = await call("/v1/messages", longer({ max_tokens: 32000 }));
    assert.deepEqual([status, json.type, json.error.type], [400, "error", "invalid_request_error"]);
    const [, tokens, maximum] = /^prompt is too long: (\d+) tokens > (\d+) maximum/.exec(json.error.message) ?? [];
    assert.deepEqual([Number(tokens), Number(maximum)], [prompt, 3000 - 1024], json.error.message);
    assert.match(json.error.message, /"lim-window" .*3000 tokens/);
    assert.equal(seen.length, calls, "the provider must not be called");
    const entry = logs[logs.length - 1];
    assert.deepEqual([logs.length - logged, entry.model, entry.status, entry.attempts], [1, "lim-window", 400, 0]);
    assert.match(entry.error, /^prompt is too long/);
    // A request that asks for less than is left is not refused.
    assert.equal(await sentMaxTokens(longer({ max_tokens: 300 })), 300);
    const huge = longer({ max_tokens: 300 }); huge.messages.push({ role: "assistant", content: "ok" }, { role: "user", content: "word ".repeat(4000) });
    const refused = await call("/v1/messages", { ...huge, stream: true });
    assert.equal(refused.status, 400);
    assert.match(refused.json.error.message, /^prompt is too long: \d+ tokens > 2700 maximum/);
  });
  await check("limits: a model too small for the prompt hands over to its fallback, which has its own limit", async () => {
    const { status } = await call("/v1/messages", request("lim-small", false, { max_tokens: 4096 }));
    assert.equal(status, 200);
    assert.equal(lastSeen().body.max_tokens, 1000);
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.fallbackFrom, entry.attempts], ["lim-out", "lim-small", 1]);
  });
  await check("estimate: the bytes of an attached image or document are not counted as prompt text", async () => {
    const plain = request("oa-plain", false);
    const base = await estimate(plain);
    const attached = request("oa-plain", false);
    attached.messages[2].content[0].content[1].source.data = "A".repeat(400000);
    assert.equal(await estimate(attached), base, "a large image is estimated like a small one");
    attached.messages[2].content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: "A".repeat(400000) } });
    assert.ok(await estimate(attached) < base + 100, "a document's bytes are not counted either");
    const text = request("oa-plain", false);
    text.messages[1].content[2].input = { data: "x".repeat(4000) };
    assert.ok(await estimate(text) >= base + 990, "text that a tool call names data is still counted");
  });
  profiles.splice(profiles.indexOf(limited[0]), limited.length);

  // ---------- images for models that cannot read them ----------
  const vision = [
    { secret: "sk-up", profile: { id: "p8", providerId: "custom", label: "Vision", apiFormat: "openai", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`,
        models: [route("blind", "plain", { readsImages: false }), route("blind-down", "down", { readsImages: false, fallbacks: ["oa-plain"] }), route("eye", "eye"), route("eye-down", "down"), route("eye-empty", "eye-empty"), route("eye-off", "eye", { enabled: false }), route("blind-eye", "eye", { readsImages: false })] } },
    { secret: "a-key", profile: { id: "p9", providerId: "anthropic", label: "Vision native", apiFormat: "anthropic", auth: "x-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/an`, models: [route("blind-an", "claude-x", { readsImages: false })] } }
  ];
  profiles.push(...vision);
  // The fixture's tool result holds a PNG ending in AAAA; this adds a JPEG ending in BBBB in a later user message.
  const pictured = (alias, stream = false) => {
    const body = request(alias, stream);
    body.messages.push({ role: "assistant", content: "ok" }, { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BBBB" } }, { type: "text", text: "and this one?" }] });
    return body;
  };
  const modelsCalled = (from) => seen.slice(from).map((item) => item.body.model);
  const messagesSent = () => JSON.stringify(lastSeen().body.messages);

  await check("images: for a model that cannot read images, each image is described by the chosen model, and the description is sent in its place", async () => {
    imageModel = "eye";
    const from = seen.length; const logged = logs.length;
    assert.equal((await call("/v1/messages", pictured("blind"))).status, 200);
    assert.deepEqual(modelsCalled(from), ["eye", "eye", "plain"]);
    // Each image goes to the describing model on its own, with the instruction.
    const [first, second] = seen.slice(from);
    assert.deepEqual(first.body.messages[0].content.map((part) => part.type), ["image_url", "text"]);
    assert.equal(first.body.messages[0].content[0].image_url.url, "data:image/png;base64,AAAA");
    assert.match(first.body.messages[0].content[1].text, /^Describe this image /);
    assert.equal(second.body.messages[0].content[0].image_url.url, "data:image/jpeg;base64,BBBB");
    const sent = messagesSent();
    assert.equal(sent.includes("image_url"), false);
    assert.ok(sent.includes("[Image described by eye, because blind cannot read images: A terminal that reads: npm ERR! missing script (AAAA)]"), sent);
    assert.ok(sent.includes("[Image described by eye, because blind cannot read images: A terminal that reads: npm ERR! missing script (BBBB)]"), sent);
    // Each description is listed as a request of its own, so its tokens and cost show in Requests and Usage.
    const entries = logs.slice(logged);
    assert.deepEqual(entries.map((entry) => [entry.model, entry.provider, entry.describedFor, entry.status, entry.imagesDescribed]), [["eye", "Vision", "blind", 200, undefined], ["eye", "Vision", "blind", 200, undefined], ["blind", "Vision", undefined, 200, 2]]);
    assert.deepEqual([entries[0].inputTokens, entries[0].outputTokens, entries[0].stream, entries[0].upstreamModel], [600, 40, false, "eye"]);
  });
  await check("images: an image already described is not sent again, in a later request or twice in the same one", async () => {
    const from = seen.length; const logged = logs.length;
    const { status, events } = await call("/v1/messages", pictured("blind", true));
    assert.equal(status, 200);
    assert.deepEqual(modelsCalled(from), ["plain"]);
    assert.ok(messagesSent().includes("missing script (AAAA)]"));
    // The first token estimate a stream gives counts the descriptions that were sent, not the images.
    const { estimateInputTokens } = require(path.join(__dirname, "..", "dist", "translate.js"));
    const { replaceImages, describedText } = require(path.join(__dirname, "..", "dist", "images.js"));
    const described = await replaceImages(pictured("blind", true), async (source) => describedText("eye", "blind", `A terminal that reads: npm ERR! missing script (${source.data})`));
    assert.equal(events[0].message.usage.input_tokens, estimateInputTokens(described));
    assert.deepEqual(logs.slice(logged).map((entry) => [entry.model, entry.imagesDescribed]), [["blind", 2]]);
    const twice = pictured("blind");
    const gif = { type: "image", source: { type: "base64", media_type: "image/gif", data: "CCCC" } };
    twice.messages[4].content.unshift(gif, structuredClone(gif));
    const start = seen.length;
    await call("/v1/messages", twice);
    assert.deepEqual(modelsCalled(start), ["eye", "plain"]);
    assert.equal(logs[logs.length - 1].imagesDescribed, 4);
  });
  await check("images: without a model chosen to describe them, each image is replaced by a note", async () => {
    imageModel = undefined;
    const from = seen.length;
    await call("/v1/messages", pictured("blind"));
    assert.deepEqual(modelsCalled(from), ["plain"]);
    const sent = messagesSent();
    assert.equal(sent.includes("image_url"), false);
    assert.ok(sent.includes("[Image left out: blind cannot read images, and no model is chosen to describe images on Model Bridge's Models page.]"), sent);
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.imagesLeftOut, "imagesDescribed" in entry], [2, false]);
  });
  await check("images: when the chosen model cannot describe an image, a note says why, and the request still goes ahead", async () => {
    const note = async (chosen) => {
      imageModel = chosen;
      const logged = logs.length;
      const { status } = await call("/v1/messages", pictured("blind"));
      return { status, sent: messagesSent(), entries: logs.slice(logged) };
    };
    const failed = await note("eye-down");
    assert.equal(failed.status, 200);
    assert.ok(failed.sent.includes("[Image left out: blind cannot read images, and eye-down could not describe it (HTTP 500).]"), failed.sent);
    assert.deepEqual(failed.entries.map((entry) => [entry.model, entry.describedFor, entry.status, entry.imagesLeftOut]), [["eye-down", "blind", 500, undefined], ["eye-down", "blind", 500, undefined], ["blind", undefined, 200, 2]]);
    // A failure is not kept, so the next request asks again.
    const asked = counters.down;
    await note("eye-down");
    assert.equal(counters.down, asked + 2);
    // A description is kept for the model that wrote it: another model is asked again.
    assert.ok((await note("eye-empty")).sent.includes("[Image left out: blind cannot read images, and eye-empty answered without a description.]"));
    for (const chosen of ["gone", "eye-off", "blind-eye"]) {
      const { sent, entries } = await note(chosen);
      assert.ok(sent.includes(`[Image left out: blind cannot read images, and ${chosen}, the model chosen to describe images, cannot be used.]`), `${chosen}: ${sent}`);
      assert.deepEqual(entries.map((entry) => entry.model), ["blind"], chosen);
    }
  });
  await check("images: each model in the chain gets what it can read, and an Anthropic-format model gets the description too", async () => {
    imageModel = "eye";
    const from = seen.length;
    assert.equal((await call("/v1/messages", pictured("blind-down"))).status, 200);
    const [refused, answered] = seen.slice(from);
    assert.deepEqual(modelsCalled(from), ["down", "plain"]);
    assert.equal(JSON.stringify(refused.body.messages).includes("image_url"), false);
    assert.ok(JSON.stringify(answered.body.messages).includes("image_url"), "the fallback reads images, so it gets them as they are");
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.fallbackFrom, "imagesDescribed" in entry], ["oa-plain", "blind-down", false]);
    await call("/v1/messages", pictured("blind-an", true));
    const native = messagesSent();
    assert.equal(lastSeen().body.model, "claude-x");
    assert.equal(native.includes('"type":"image"'), false);
    assert.ok(native.includes("[Image described by eye, because blind-an cannot read images: A terminal that reads: npm ERR! missing script (BBBB)]"), native);
  });
  await check("images: an image only a tool result holds, as when Claude Code reads a picture, is described too", async () => {
    const read = request("blind", false);
    const from = seen.length;
    assert.equal((await call("/v1/messages", read)).status, 200);
    assert.deepEqual(modelsCalled(from), ["plain"]);
    const sent = messagesSent();
    assert.equal(sent.includes("image_url"), false);
    assert.ok(sent.includes("[Image described by eye, because blind cannot read images: A terminal that reads: npm ERR! missing script (AAAA)]"), sent);
    assert.equal(logs[logs.length - 1].imagesDescribed, 1);
  });
  await check("images: a request without images is sent as it is", async () => {
    const plain = request("blind", false);
    plain.messages[2].content[0].content.pop();
    const from = seen.length;
    await call("/v1/messages", plain);
    assert.deepEqual(modelsCalled(from), ["plain"]);
    assert.deepEqual([lastSeen().body.messages[3].content, messagesSent().includes("[Image")], ["contents", false]);
    assert.equal(["imagesDescribed", "imagesLeftOut"].some((key) => key in logs[logs.length - 1]), false);
  });
  await check("images: images in user messages and tool results become text, everything else is kept, and the request itself is not changed", async () => {
    const images = require(path.join(__dirname, "..", "dist", "images.js"));
    const body = pictured("blind");
    body.messages[4].content[0].cache_control = { type: "ephemeral" };
    body.messages.push({ role: "assistant", content: [{ type: "text", text: "noted" }] }, { role: "user", content: "plain text" });
    const original = structuredClone(body);
    const asked = [];
    const replaced = await images.replaceImages(body, async (source) => { asked.push(source.data); return `<${source.data}>`; });
    assert.deepEqual(body, original, "the request the client sent is not changed");
    assert.deepEqual(asked, ["AAAA", "BBBB"]);
    assert.deepEqual(replaced.messages[2].content[0].content, [{ type: "text", text: "contents" }, { type: "text", text: "<AAAA>" }]);
    assert.deepEqual(replaced.messages[4].content, [{ type: "text", text: "<BBBB>", cache_control: { type: "ephemeral" } }, { type: "text", text: "and this one?" }]);
    assert.deepEqual([replaced.messages.slice(0, 2), replaced.messages.slice(5)], [body.messages.slice(0, 2), body.messages.slice(5)]);
    assert.deepEqual({ ...replaced, messages: [] }, { ...body, messages: [] });
    assert.deepEqual([images.hasImages(body), images.hasImages(replaced), images.hasImages({ messages: "x" }), images.hasImages({})], [true, false, false, false]);
    const cache = new images.DescriptionCache(2);
    cache.set("a", "1"); cache.set("b", "2"); cache.get("a"); cache.set("c", "3");
    assert.deepEqual([cache.get("a"), cache.get("b"), cache.get("c")], ["1", undefined, "3"], "past its size, the description used longest ago is dropped");
  });
  await check("images: the model chosen to describe images must be one of yours, and must read images", () => {
    const { chooseImageModel } = require(path.join(__dirname, "..", "dist", "images.js"));
    const routes = [route("eye", "e"), route("blind", "b", { readsImages: false })];
    assert.deepEqual([chooseImageModel(" eye ", routes), chooseImageModel("", routes), chooseImageModel(null, routes)], ["eye", undefined, undefined]);
    assert.throws(() => chooseImageModel("gone", routes), /^Error: "gone" is not one of your models\.$/);
    assert.throws(() => chooseImageModel("blind", routes), /^Error: blind cannot read images, so it cannot describe them\.$/);
    assert.throws(() => chooseImageModel(42, routes), /^Error: The model that describes images is invalid\.$/);
  });
  profiles.splice(profiles.indexOf(vision[0]), vision.length);
  imageModel = undefined;

  // ---------- web search for your models ----------
  const searchers = [
    { secret: "sk-or", profile: { id: "p10", providerId: "openrouter", label: "OpenRouter", apiFormat: "openai", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`,
        models: [route("or-kimi", "kimi"), route("or-off", "kimi", { enabled: false }), route("or-down", "down"), route("or-empty", "search-empty"), route("or-slow", "search-slow"), route("or-plain", "search-plain"), route("or-garbled", "search-garbled")] } },
    { secret: "g-key", profile: { id: "p11", providerId: "google", label: "Gemini search", apiFormat: "google", auth: "google-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/gm`, models: [route("gm-search", "gemini-3-pro")] } },
    { secret: "r-key", profile: { id: "p12", providerId: "openai", label: "OpenAI search", apiFormat: "responses", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/rs/v1`, models: [route("rs-search", "gpt-5")] } },
    { secret: "a-key", profile: { id: "p13", providerId: "anthropic", label: "Anthropic search", apiFormat: "anthropic", auth: "x-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/an`, models: [route("an-search", "claude-x")] } },
    { secret: "z-key", profile: { id: "p14", providerId: "zai", label: "Z.AI", apiFormat: "anthropic", auth: "x-api-key", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/an`, models: [route("zai-glm", "glm-x")] } }
  ];
  profiles.push(...searchers);
  // What Claude Code sends when its main model calls WebSearch: one request, to the same model, with only the search tool.
  const searchRequest = (model, stream = true) => ({
    model, stream, max_tokens: 128000, tool_choice: { type: "auto" },
    system: [{ type: "text", text: "x-anthropic-billing-header: cc_version=2.1.345;" }, { type: "text", text: "You are a Claude agent, built on Anthropic's Claude Agent SDK." },
      { type: "text", text: "You run a web search for another Claude model, which is waiting on the result and can search again. Search once, then reply with a brief summary of the results." }],
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }],
    messages: [{ role: "user", content: [{ type: "text", text: "Perform a web search for the query: model bridge release" }] }]
  });
  // Puts streamed blocks back together, as Claude Code reads them.
  const streamedBlocks = (events) => {
    const blocks = [];
    for (const event of events) {
      if (event.type === "content_block_start") blocks[event.index] = { ...event.content_block };
      if (event.type !== "content_block_delta") continue;
      const block = blocks[event.index];
      if (event.delta.type === "text_delta") block.text += event.delta.text;
      if (event.delta.type === "input_json_delta") block.json = (block.json ?? "") + event.delta.partial_json;
    }
    return blocks.map(({ json, ...block }) => (json === undefined ? block : { ...block, input: JSON.parse(json) }));
  };

  await check("web search: a search Claude Code asks of a model that cannot search is done by the model chosen to search, and its sources come back as links", async () => {
    searchModel = "or-kimi";
    const from = seen.length; const logged = logs.length;
    const { status, events } = await call("/v1/messages", searchRequest("oa-plain"));
    assert.equal(status, 200);
    assert.deepEqual(modelsCalled(from), ["kimi"]);
    const sent = lastSeen().body;
    assert.deepEqual([sent.tools, "tool_choice" in sent, sent.stream, sent.max_tokens], [[{ type: "openrouter:web_search" }], false, false, 8192]);
    assert.match(JSON.stringify(sent.messages), /Perform a web search for the query: model bridge release/);
    assert.match(JSON.stringify(sent.messages), /Search once, then reply with a brief summary/);
    const blocks = streamedBlocks(events);
    assert.deepEqual(blocks.map((block) => block.type), ["server_tool_use", "web_search_tool_result", "text"]);
    assert.deepEqual([blocks[0].name, blocks[0].input, blocks[1].tool_use_id], ["web_search", { query: "model bridge release" }, blocks[0].id]);
    // Each source once, whether the provider nests its citation or not, and named by its address when it has no title.
    assert.deepEqual(blocks[1].content.map((result) => [result.type, result.title, result.url]),
      [["web_search_result", "Release notes", "https://example.com/release"], ["web_search_result", "News", "https://example.org/news"], ["web_search_result", "https://example.org/untitled", "https://example.org/untitled"]]);
    assert.equal(blocks[2].text, "Model Bridge 0.3 came out this week.");
    assert.equal(events.find((event) => event.type === "message_start").message.model, "oa-plain");
    // Listed as a request by the model that searched, for the model that asked.
    assert.deepEqual(logs.slice(logged).map((entry) => [entry.model, entry.provider, entry.upstreamModel, entry.searchedFor, entry.status, entry.inputTokens, entry.outputTokens, entry.stream]),
      [["or-kimi", "OpenRouter", "kimi", "oa-plain", 200, 900, 60, true]]);
  });
  await check("web search: Gemini searches with Google Search, OpenAI with its web_search tool, and an Anthropic API model with its own search tool", async () => {
    const cases = [
      ["gm-search", { google_search: {} }, "Gemini found the release.", [["example.com", "https://vertexaisearch.example/redirect/1"], ["github.com", "https://vertexaisearch.example/redirect/2"], ["https://vertexaisearch.example/redirect/3", "https://vertexaisearch.example/redirect/3"]]],
      ["rs-search", { type: "web_search" }, "Responses found it.", [["A page", "https://example.net/a"]]]
    ];
    for (const [chosen, tool, text, links] of cases) {
      searchModel = chosen;
      const { json } = await call("/v1/messages", searchRequest("oa-plain", false));
      assert.deepEqual(lastSeen().body.tools, [tool], chosen);
      assert.deepEqual(json.content.map((block) => block.type), ["server_tool_use", "web_search_tool_result", "text"], chosen);
      assert.deepEqual(json.content[1].content.map((result) => [result.title, result.url]), links, chosen);
      assert.deepEqual([json.content[2].text, json.model, json.role], [text, "oa-plain", "assistant"], chosen);
    }
    searchModel = "an-search";
    const { json } = await call("/v1/messages", searchRequest("oa-plain", false));
    const sent = lastSeen();
    assert.deepEqual([sent.url, sent.body.model, sent.body.tools, sent.body.tool_choice, sent.body.max_tokens], ["/an/v1/messages", "claude-x", [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }], { type: "auto" }, 8192]);
    assert.deepEqual(json.content.map((block) => block.type), ["server_tool_use", "web_search_tool_result", "text"]);
    assert.deepEqual([json.content[1].content[0].url, json.content[2].text, json.model], ["https://example.com/native", "Anthropic searched.", "oa-plain"]);
    assert.deepEqual([logs[logs.length - 1].model, logs[logs.length - 1].inputTokens, logs[logs.length - 1].outputTokens], ["an-search", 30, 9]);
  });
  await check("web search: a model whose own provider can search does its own searches while no model is chosen", async () => {
    searchModel = undefined;
    const { events } = await call("/v1/messages", searchRequest("gm-pro"));
    assert.deepEqual(lastSeen().body.tools, [{ google_search: {} }]);
    assert.equal(streamedBlocks(events)[2].text, "Gemini found the release.");
    assert.deepEqual([logs[logs.length - 1].model, logs[logs.length - 1].searchedFor], ["gm-pro", "gm-pro"]);
  });
  await check("web search: without a model to search, a model that cannot search answers that no search was done, instead of answering from memory", async () => {
    searchModel = undefined;
    const from = seen.length; const logged = logs.length;
    const { status, events } = await call("/v1/messages", searchRequest("oa-plain"));
    assert.equal(status, 200);
    assert.equal(seen.length, from, "No provider is asked.");
    const text = "No web search was done: oa-plain cannot search the web, and no model is chosen to search the web on Model Bridge's Models page.";
    assert.deepEqual(streamedBlocks(events), [{ type: "text", text }]);
    const entry = logs[logs.length - 1];
    assert.deepEqual([logs.length - logged, entry.model, entry.provider, entry.searchedFor, entry.status, entry.attempts, entry.error], [1, "oa-plain", "Chat", "oa-plain", 200, 0, text]);
  });
  await check("web search: when the chosen model cannot search, the answer says why", async () => {
    // Missing, switched off, and from a provider that cannot search.
    for (const chosen of ["gone", "or-off", "zai-glm"]) {
      searchModel = chosen;
      const { json } = await call("/v1/messages", searchRequest("oa-plain", false));
      assert.deepEqual(json.content, [{ type: "text", text: `No web search was done: ${chosen}, the model chosen to search the web, cannot be used.` }], chosen);
    }
    // A chosen model applies to every search, also those of a model that could search by itself.
    const { json } = await call("/v1/messages", searchRequest("gm-pro", false));
    assert.equal(json.content[0].text, "No web search was done: zai-glm, the model chosen to search the web, cannot be used.");
    searchModel = "or-down";
    let logged = logs.length;
    assert.equal((await call("/v1/messages", searchRequest("oa-plain", false))).json.content[0].text, "No web search was done: or-down could not search (HTTP 500).");
    assert.deepEqual(logs.slice(logged).map((entry) => [entry.model, entry.searchedFor, entry.status, entry.error]), [["or-down", "oa-plain", 500, "OpenRouter: boom"]]);
    // An empty answer, and one that is not JSON, hold no results.
    for (const chosen of ["or-empty", "or-garbled"]) {
      searchModel = chosen;
      logged = logs.length;
      assert.equal((await call("/v1/messages", searchRequest("oa-plain", false))).json.content[0].text, `No web search was done: ${chosen} answered without results.`, chosen);
      assert.deepEqual(logs.slice(logged).map((entry) => [entry.model, entry.searchedFor, entry.status, entry.error]), [[chosen, "oa-plain", 200, "The model answered without results."]], chosen);
    }
  });
  await check("web search: an answer that names no sources comes back as its text alone", async () => {
    searchModel = "or-plain";
    const { json } = await call("/v1/messages", searchRequest("oa-plain", false));
    assert.deepEqual(json.content, [{ type: "text", text: "Nothing to cite." }]);
    assert.deepEqual([json.usage.input_tokens, json.usage.output_tokens, json.stop_reason], [900, 4, "end_turn"]);
  });
  await check("web search: with the inspector on, the search request, the provider's answer and the client's answer are kept", async () => {
    searchModel = "or-kimi";
    inspecting = true;
    try { await call("/v1/messages", searchRequest("oa-plain")); } finally { inspecting = false; }
    const detail = details.get(logs[logs.length - 1].id);
    assert.match(detail.client, /^POST \/v1\/messages\n/);
    assert.match(detail.sent, /^── or-kimi \(kimi\) on OpenRouter · HTTP 200 ──\nPOST http:\/\/127\.0\.0\.1:43992\/oa\/v1\/chat\/completions\n/);
    assert.deepEqual(JSON.parse(detail.sent.slice(detail.sent.indexOf("\n\n") + 2)).tools, [{ type: "openrouter:web_search" }]);
    assert.match(detail.received, /"Model Bridge 0\.3 came out this week\."/);
    assert.match(detail.answer, /^HTTP 200\ncontent-type: text\/event-stream\n\n/);
    assert.deepEqual(JSON.parse(detail.answer.slice(detail.answer.indexOf("\n\n") + 2)).content.map((block) => block.type), ["server_tool_use", "web_search_tool_result", "text"]);
  });
  await check("web search: a search whose client closes the request is listed as closed", async () => {
    searchModel = "or-slow";
    const logged = logs.length; const from = seen.length;
    const until = async (done) => { for (let tries = 0; tries < 100 && !done(); tries++) await new Promise((resolve) => setTimeout(resolve, 20)); };
    const closing = new AbortController();
    const pending = fetch(`http://127.0.0.1:${GW}/v1/messages`, { method: "POST", signal: closing.signal, headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(searchRequest("oa-plain", false)) }).catch(() => undefined);
    await until(() => seen.length > from);
    closing.abort(); await pending;
    await until(() => logs.length > logged);
    assert.deepEqual(logs.slice(logged).map((entry) => [entry.model, entry.searchedFor, entry.status, entry.error]), [["or-slow", "oa-plain", 499, "The client closed the request."]]);
  });
  await check("web search: an Anthropic-format model gets its searches as they are while no model is chosen, and a request that offers search among other tools is not a search", async () => {
    searchModel = undefined;
    const logged = logs.length;
    assert.equal((await call("/v1/messages", searchRequest("zai-glm"))).status, 200);
    const sent = lastSeen().body;
    assert.deepEqual([sent.model, sent.stream, sent.max_tokens, sent.tools], ["glm-x", true, 128000, [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }]]);
    assert.equal("searchedFor" in logs[logs.length - 1], false);
    searchModel = "or-kimi";
    const from = seen.length;
    assert.equal((await call("/v1/messages", request("oa-plain", false))).json.content[0].text, "merhaba");
    assert.deepEqual(modelsCalled(from), ["plain"]);
    assert.equal(logs.slice(logged).some((entry) => "searchedFor" in entry), false);
  });
  await check("web search: which providers can search, and the model chosen to search must be one of yours that can", () => {
    const search = require(path.join(__dirname, "..", "dist", "web-search.js"));
    const kinds = [
      ["openrouter", "openai", "https://openrouter.ai/api/v1/chat/completions"], ["custom", "openai", "https://openrouter.ai/api/v1"], ["openrouter", "openai", "http://127.0.0.1:9/v1"],
      ["google", "google", "https://generativelanguage.googleapis.com/v1beta"], ["openai", "responses", "https://api.openai.com/v1"], ["custom", "responses", "https://api.openai.com/v1/responses"],
      ["anthropic", "anthropic", "https://api.anthropic.com/v1/messages"], ["wafer", "anthropic", "https://api.anthropic.com/v1"],
      ["openai", "openai", "https://api.openai.com/v1/chat/completions"], ["zai", "anthropic", "https://api.z.ai/api/anthropic/v1/messages"], ["ollama", "openai", "http://localhost:11434/v1"],
      ["custom", "responses", "http://localhost:1234/v1"], ["custom", "openai", "not a url"]
    ].map(([providerId, apiFormat, upstreamBaseUrl]) => search.searchKind({ providerId, apiFormat, upstreamBaseUrl }));
    assert.deepEqual(kinds, ["openrouter", "openrouter", "openrouter", "google", "responses", "responses", "anthropic", "anthropic", undefined, undefined, undefined, undefined, undefined]);
    const choices = [
      { providerId: "openrouter", apiFormat: "openai", upstreamBaseUrl: "https://openrouter.ai/api/v1", models: [route("kimi", "k")] },
      { providerId: "ollama", apiFormat: "openai", upstreamBaseUrl: "http://localhost:11434/v1", models: [route("qwen", "q")] }
    ];
    assert.deepEqual([search.chooseSearchModel(" kimi ", choices), search.chooseSearchModel("", choices), search.chooseSearchModel(null, choices)], ["kimi", undefined, undefined]);
    assert.throws(() => search.chooseSearchModel("gone", choices), /^Error: "gone" is not one of your models\.$/);
    assert.throws(() => search.chooseSearchModel("qwen", choices), /^Error: qwen cannot search the web\. Models from OpenAI \(Responses format\), Anthropic, Google Gemini and OpenRouter can\.$/);
    assert.throws(() => search.chooseSearchModel(42, choices), /^Error: The model that searches the web is invalid\.$/);
    assert.deepEqual([search.isSearchRequest(searchRequest("x")), search.isSearchRequest(request("x", false)), search.isSearchRequest({ tools: [] }), search.isSearchRequest({})], [true, false, false, false]);
    assert.deepEqual([search.searchQuery(searchRequest("x")), search.searchQuery({ messages: [{ role: "user", content: "cats near me" }] }), search.searchQuery({})], ["model bridge release", "cats near me", ""]);
    // The search model gets no client tools, one complete answer, and a brief one; only the Anthropic API keeps the search tool.
    const asked = { ...searchRequest("x"), max_tokens: 1000 };
    const plain = search.searchBody(asked, "m", "google");
    assert.deepEqual([plain.model, plain.stream, plain.max_tokens, "tools" in plain, "tool_choice" in plain, plain.messages], ["m", false, 1000, false, false, asked.messages]);
    assert.equal(search.searchBody({ messages: [] }, "m", "openrouter").max_tokens, 8192);
    const native = search.searchBody(asked, "m", "anthropic");
    assert.deepEqual([native.tools, native.tool_choice], [asked.tools, { type: "auto" }]);
    assert.equal("tool_choice" in search.searchBody({ tools: asked.tools, messages: [] }, "m", "anthropic"), false);
  });
  profiles.splice(profiles.indexOf(searchers[0]), searchers.length);
  searchModel = undefined;

  // ---------- a model that keeps failing is set aside ----------
  const cooldownModule = () => require(path.join(__dirname, "..", "dist", "cooldown.js"));
  await check("set aside: a failing model is set aside for 1 minute, doubling each time it fails again after that, up to 15 minutes", () => {
    let now = 1_000_000; let changes = 0;
    const store = new (cooldownModule().Cooldowns)(() => changes++, () => now);
    const lengths = [];
    for (let failure = 0; failure < 6; failure++) {
      const record = store.failed("p", "m", `failure ${failure}`);
      lengths.push((record.until - now) / 60_000);
      assert.deepEqual([record.profileId, record.alias, record.failures, record.error], ["p", "m", failure + 1, `failure ${failure}`]);
      assert.deepEqual([store.isSetAside("p", "m"), store.failedLast("p", "m")], [true, true]);
      now = record.until;
      assert.deepEqual([store.isSetAside("p", "m"), store.failedLast("p", "m")], [false, true], "once the time runs out the model is tried again, with one attempt");
    }
    assert.deepEqual(lengths, [1, 2, 4, 8, 15, 15]);
    assert.equal(changes, 6);
  });
  await check("set aside: a failure while the model is already set aside does not make the time longer", () => {
    let now = 5_000_000;
    const store = new (cooldownModule().Cooldowns)(undefined, () => now);
    const first = store.failed("p", "m", "timed out");
    now += 10_000;
    const second = store.failed("p", "m", "unreachable");
    assert.deepEqual([second.until, second.failures, second.error], [first.until, 1, "unreachable"]);
    second.until = 0;
    assert.equal(store.isSetAside("p", "m"), true, "the record handed back is a copy");
  });
  await check("set aside: answering again, Use again and saving the provider end it; the list holds only models still set aside", () => {
    let now = 9_000_000; let changes = 0;
    const store = new (cooldownModule().Cooldowns)(() => changes++, () => now);
    store.failed("p", "late", "x"); now -= 30_000;
    store.failed("p", "soon", "x"); now += 20_000;
    store.failed("q", "other", "y"); now += 10_000;
    assert.deepEqual(store.list().map((item) => item.alias), ["soon", "other", "late"], "soonest to end first");
    store.list()[0].alias = "changed";
    assert.equal(store.list()[0].alias, "soon", "the list is a copy");
    changes = 0;
    store.succeeded("p", "late");
    store.succeeded("p", "never-failed");
    assert.deepEqual([store.failedLast("p", "late"), changes], [false, 1], "only a change is announced");
    assert.deepEqual([store.clear("q", "other"), store.clear("q", "other"), changes], [true, false, 2]);
    store.failed("q", "kept", "z");
    store.clearProfile("p");
    assert.deepEqual(store.list().map((item) => `${item.profileId}/${item.alias}`), ["q/kept"]);
    changes = 0;
    store.clearProfile("p");
    assert.equal(changes, 0);
    store.failed("p", "ended", "w"); now += 60_000;
    assert.deepEqual(store.list().map((item) => item.alias), [], "a model whose time ran out is not listed");
    assert.equal(store.failedLast("p", "ended"), true);
    changes = 0;
    store.clearAll();
    assert.deepEqual([store.failedLast("q", "kept"), store.failedLast("p", "ended"), changes], [false, false, 1]);
    store.clearAll();
    assert.equal(changes, 1);
  });

  let clock = 50_000_000;
  const asideChanges = [];
  let asideStore;
  const aside = () => (asideStore ??= new (cooldownModule().Cooldowns)(() => asideChanges.push(asideStore.list().length), () => clock));
  const unreliable = [
    { profile: { id: "p20", providerId: "custom", label: "Shaky", apiFormat: "openai", auth: "none", enabled: true, maxRetries: 2, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`, models: [
      route("rel-a", "rel-down-a", { fallbacks: ["rel-b"] }), route("rel-b", "plain"), route("rel-solo", "rel-down-solo"),
      route("rel-auth", "rel-auth", { fallbacks: ["rel-b"] }), route("rel-bad", "rel-bad", { fallbacks: ["rel-b"] }), route("rel-slow", "search-slow", { fallbacks: ["rel-b"] }),
      route("rel-back", "rel-down-back", { fallbacks: ["rel-a"] })] } },
    { profile: { id: "p21", providerId: "custom", label: "Gone", apiFormat: "openai", auth: "none", enabled: true, maxRetries: 1, upstreamBaseUrl: "http://127.0.0.1:43979/v1", models: [route("rel-gone", "gone", { fallbacks: ["rel-b"] })] } }
  ];
  profiles.push(...unreliable);
  const hits = (model) => counters[model] || 0;
  await check("set aside: a model that fails even after its retries is set aside, and the next request goes to its fallback without waiting on it", async () => {
    cooldowns = aside();
    const first = await call("/v1/messages", request("rel-a", false));
    let entry = logs[logs.length - 1];
    assert.deepEqual([first.status, entry.model, entry.fallbackFrom, entry.attempts, hits("rel-down-a"), "setAside" in entry], [200, "rel-b", "rel-a", 4, 3, false]);
    assert.deepEqual(aside().list(), [{ profileId: "p20", alias: "rel-a", until: clock + 60_000, failures: 1, error: "Shaky: overloaded" }]);
    assert.deepEqual(asideChanges, [1]);
    const second = await call("/v1/messages", request("rel-a", true));
    entry = logs[logs.length - 1];
    assert.deepEqual([second.status, second.events[0].message.model, entry.model, entry.fallbackFrom, entry.attempts, hits("rel-down-a"), entry.setAside], [200, "rel-b", "rel-b", "rel-a", 1, 3, ["rel-a"]]);
  });
  await check("set aside: when the time runs out the model gets one attempt, and failing again sets it aside for twice as long", async () => {
    clock += 60_000;
    await call("/v1/messages", request("rel-a", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.attempts, hits("rel-down-a"), "setAside" in entry], ["rel-b", 2, 4, false]);
    assert.deepEqual(aside().list().map((item) => [item.alias, item.failures, item.until - clock]), [["rel-a", 2, 120_000]]);
  });
  await check("set aside: a model set aside is still tried after its fallbacks, and comes back once it answers", async () => {
    // rel-back falls back to rel-a, which is set aside: rel-back fails, then rel-a is tried last instead of not at all.
    outage.on = false;
    await call("/v1/messages", request("rel-back", false));
    let entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, "fallbackFrom" in entry, "setAside" in entry, entry.attempts], ["rel-back", false, false, 1], "rel-a comes after rel-back anyway, so it is not passed over");
    outage.on = true;
    const before = hits("rel-down-a");
    await call("/v1/messages", request("rel-back", false));
    entry = logs[logs.length - 1];
    assert.deepEqual([entry.status, entry.model, entry.fallbackFrom, "setAside" in entry, hits("rel-down-a") - before], [503, "rel-a", "rel-back", false, 1]);
    assert.deepEqual(aside().list().map((item) => [item.alias, item.failures, item.until - clock]), [["rel-back", 1, 60_000], ["rel-a", 2, 120_000]], "failing while set aside does not double the time");
    clock += 120_000; outage.on = false;
    await call("/v1/messages", request("rel-a", false));
    entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, "fallbackFrom" in entry, aside().failedLast("p20", "rel-a")], ["rel-a", false, false]);
    outage.on = true;
  });
  await check("set aside: a model with no fallback is still tried every time, with one attempt while it keeps failing", async () => {
    const first = await call("/v1/messages", request("rel-solo", false));
    assert.deepEqual([first.status, hits("rel-down-solo"), aside().isSetAside("p20", "rel-solo")], [503, 3, true]);
    const second = await call("/v1/messages", request("rel-solo", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([second.status, second.json.error.message, hits("rel-down-solo"), entry.attempts, "setAside" in entry], [503, "Shaky: overloaded", 4, 1, false]);
  });
  await check("set aside: an unreachable provider sets its model aside", async () => {
    await call("/v1/messages", request("rel-gone", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.fallbackFrom], ["rel-b", "rel-gone"]);
    assert.equal(aside().list().find((item) => item.alias === "rel-gone").error, "Gone: The provider could not be reached.");
  });
  await check("set aside: a wrong key, a request the provider refuses and a closed request do not set a model aside", async () => {
    await call("/v1/messages", request("rel-auth", false));
    await call("/v1/messages", request("rel-bad", false));
    assert.deepEqual(logs.slice(-2).map((entry) => [entry.model, entry.fallbackFrom]), [["rel-b", "rel-auth"], ["rel-b", "rel-bad"]]);
    await fetch(`http://127.0.0.1:${GW}/v1/messages`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(request("rel-slow", false)), signal: AbortSignal.timeout(200) }).catch(() => {});
    for (let waited = 0; logs[logs.length - 1].status !== 499 && waited < 3000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(logs[logs.length - 1].status, 499);
    assert.deepEqual(["rel-auth", "rel-bad", "rel-slow"].map((alias) => aside().failedLast("p20", alias)), [false, false, false]);
  });
  await check("set aside: with the setting off, every model is tried in order with its retries", async () => {
    aside().clearAll(); aside().failed("p20", "rel-a", "earlier");
    cooldowns = undefined;
    const before = hits("rel-down-a");
    await call("/v1/messages", request("rel-a", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.attempts, hits("rel-down-a") - before, "setAside" in entry], ["rel-b", 4, 3, false]);
    assert.deepEqual(aside().list().map((item) => [item.alias, item.error]), [["rel-a", "earlier"]], "the store is not used");
  });
  profiles.splice(profiles.indexOf(unreliable[0]), unreliable.length);
  cooldowns = undefined;

  // ---------- usage and cost on each logged request ----------
  await check("usage: a request logs cached tokens and an estimated cost from the model's prices", async () => {
    await call("/v1/messages", request("oa-plain", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.inputTokens, entry.cacheReadTokens, entry.cacheWriteTokens, entry.outputTokens], [11, 100, 0, 3]);
    assert.equal(entry.cost.toFixed(9), "0.000102000"); // (11 x 2 + 100 x 0.5 + 3 x 10) / 1,000,000
  });
  await check("usage: an Anthropic-format answer logs cache reads and cache writes", async () => {
    await call("/v1/messages", request("an-sonnet", true));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.inputTokens, entry.cacheReadTokens, entry.cacheWriteTokens, entry.outputTokens], [21, 4000, 300, 17]);
    assert.equal(entry.cost.toFixed(9), "0.002418000"); // ((21 + 300) x 3 + 4000 x 0.3 + 17 x 15) / 1,000,000
  });
  await check("usage: a model without prices logs no cost", async () => {
    await call("/v1/messages", request("rs-gpt", true));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.status, "cost" in entry], ["rs-gpt", 200, false]);
  });
  await check("usage: a failed request logs no cost even when the model has prices", async () => {
    await call("/v1/messages", request("an-err", false));
    const entry = logs[logs.length - 1];
    assert.deepEqual([entry.model, entry.status, "cost" in entry], ["an-err", 429, false]);
  });

  // ---------- request inspector ----------
  const detailOf = () => details.get(logs[logs.length - 1].id);
  // A section is a first line, headers, a blank line and the body; with one model tried, the body is the rest.
  const bodyOf = (section) => JSON.parse(section.slice(section.indexOf("\n\n") + 2));
  await check("inspector: nothing is kept while it is off", async () => {
    await call("/v1/messages", request("oa-plain", false));
    assert.equal(detailOf(), undefined);
  });
  inspecting = true;
  await check("inspector: the client's request and the request sent to an OpenAI-format provider are kept, with keys hidden", async () => {
    await call("/v1/messages", request("oa-plain", true));
    const { client, sent } = detailOf();
    assert.match(client, /^POST \/v1\/messages\n/);
    assert.match(client, /\nanthropic-beta: context-1m-2025-08-07\n/);
    assert.match(client, /\nauthorization: \[hidden\]\n/);
    assert.equal(client.includes(TOKEN), false, "the gateway key is not kept");
    assert.equal(bodyOf(client).model, "oa-plain");
    assert.match(sent, /^── oa-plain \(plain\) on Chat · HTTP 200 ──\nPOST http:\/\/127\.0\.0\.1:43992\/oa\/v1\/chat\/completions\n/);
    assert.match(sent, /\nauthorization: \[hidden\]\n/);
    assert.match(sent, /\nx-team: blue\n/);
    assert.equal(sent.includes("sk-up"), false, "the provider key is not kept");
    const body = bodyOf(sent);
    assert.equal(body.model, "plain");
    assert.deepEqual(body.messages.map((message) => message.role), ["system", "user", "assistant", "tool", "user"]);
  });
  await check("inspector: a stream from the provider is kept as it came, and put together into one message for the client", async () => {
    await call("/v1/messages", request("oa-plain", true));
    const { received, answer } = detailOf();
    assert.match(received, /^── oa-plain \(plain\) on Chat · HTTP 200 ──\nHTTP 200\n/);
    assert.match(received, /\ncontent-type: text\/event-stream\n/);
    assert.ok(received.includes('data: {"choices":[{"delta":{"reasoning_content":"thinking it over"}}]}'), received);
    assert.ok(received.trimEnd().endsWith("data: [DONE]"), received);
    assert.match(answer, /^HTTP 200\ncontent-type: text\/event-stream\n\n/);
    const message = bodyOf(answer);
    assert.deepEqual(message.content.map((block) => block.type), ["thinking", "text", "tool_use"]);
    assert.equal(message.content[0].thinking, "thinking it over");
    assert.equal(message.content[1].text, "Reading the file.");
    assert.deepEqual(message.content[2].input, { file_path: "a.txt" });
    assert.deepEqual([message.stop_reason, message.usage.output_tokens], ["tool_use", 56]);
  });
  await check("inspector: a complete answer from the provider is kept, and the client's answer is the translated message", async () => {
    await call("/v1/messages", request("oa-plain", false));
    const { received, answer } = detailOf();
    assert.match(received, /\nHTTP 200\n[^]*\n\n\{\n {2}"id": "c1",/);
    assert.match(answer, /^HTTP 200\ncontent-type: application\/json\n\n/);
    assert.equal(bodyOf(answer).content[0].text, "merhaba");
  });
  await check("inspector: an Anthropic-format answer is kept as it came, and put together for the client", async () => {
    await call("/v1/messages", request("an-sonnet", true));
    const { sent, received, answer } = detailOf();
    assert.match(sent, /\nx-api-key: \[hidden\]\n/);
    assert.match(sent, /\nanthropic-beta: context-1m-2025-08-07\n/);
    assert.equal(sent.includes("a-key"), false);
    assert.equal(bodyOf(sent).model, "claude-x");
    assert.match(received, /\nevent: message_start\ndata: /);
    const message = bodyOf(answer);
    assert.deepEqual([message.id, message.model, message.stop_reason, message.usage.output_tokens, message.usage.cache_read_input_tokens], ["msg_1", "claude-x", "end_turn", 17, 4000]);
  });
  await check("inspector: every model tried is listed in order, with the answer of the one that failed", async () => {
    await call("/v1/messages", request("oa-down", true));
    const { sent, received, answer } = detailOf();
    assert.match(sent, /^── oa-down \(down\) on Chat · HTTP 500 · 3 attempts ──\n/);
    assert.match(sent, /\n── gm-pro \(gemini-3-pro\) on Gemini · HTTP 200 ──\nPOST http:\/\/127\.0\.0\.1:43992\/gm\/v1beta\/models\/gemini-3-pro:streamGenerateContent\?alt=sse\n/);
    assert.match(sent, /\nx-goog-api-key: \[hidden\]\n/);
    assert.equal(sent.includes("g-key"), false);
    assert.match(received, /^── oa-down \(down\) on Chat · HTTP 500 · 3 attempts ──\nHTTP 500\n[^]*"message": "boom"/);
    assert.match(received, /\n── gm-pro \(gemini-3-pro\) on Gemini · HTTP 200 ──\nHTTP 200\n[^]*thoughtSignature/);
    assert.equal(bodyOf(answer).model, "gm-pro");
  });
  await check("inspector: a failed request keeps the provider's answer and the error the client was sent", async () => {
    await call("/v1/messages", request("an-err", false));
    const { received, answer } = detailOf();
    assert.match(received, /\nHTTP 429\n[^]*\nretry-after: 7\n/);
    assert.match(answer, /^HTTP 429\ncontent-type: application\/json\n\n/);
    assert.deepEqual(bodyOf(answer), { type: "error", error: { type: "rate_limit_error", message: "slow down" } });
  });
  await check("inspector: a request no model answers keeps the client's request and the error only", async () => {
    await call("/v1/messages", request("claude-haiku-5-5", false));
    const { client, sent, received, answer } = detailOf();
    assert.equal(bodyOf(client).model, "claude-haiku-5-5");
    assert.deepEqual([sent, received], ["", ""]);
    assert.match(answer, /^HTTP 404\ncontent-type: application\/json\n\n/);
    assert.equal(bodyOf(answer).error.message, 'Model Bridge has no enabled model called "claude-haiku-5-5".');
  });
  const tiny = { secret: "sk-tiny-secret", profile: { id: "p8", providerId: "custom", label: "Tiny", apiFormat: "openai", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`, headers: { "X-Custom-Token": "tok-123", "X-Team": "red" },
      models: [route("tiny", "plain", { contextWindow: 1100 }), route("leaky", "leaky")] } };
  profiles.push(tiny);
  await check("inspector: a model the gateway did not send the request to says why", async () => {
    assert.equal((await call("/v1/messages", request("tiny", false))).status, 400);
    const { sent, received } = detailOf();
    assert.match(sent, /^── tiny \(plain\) on Tiny · not sent ──\nprompt is too long: /);
    assert.equal(received, "");
  });
  await check("inspector: the provider key is replaced wherever it appears, and headers that look like credentials are hidden", async () => {
    await call("/v1/messages", request("leaky", false));
    const { sent, received } = detailOf();
    assert.match(sent, /\nx-custom-token: \[hidden\]\n/);
    assert.match(sent, /\nx-team: red\n/);
    assert.equal(sent.includes("tok-123"), false);
    assert.equal(received.includes("sk-tiny-secret"), false, received);
    assert.match(received, /Invalid key: Bearer \[redacted\]/);
  });
  profiles.splice(profiles.indexOf(tiny), 1);
  await check("inspector: base64 data is left out of every section", async () => {
    const withImage = request("oa-plain", false);
    withImage.messages[2].content[0].content[1].source.data = "A".repeat(400000);
    await call("/v1/messages", withImage);
    const { client, sent } = detailOf();
    for (const section of [client, sent]) {
      assert.equal(section.includes("A".repeat(2000)), false);
      assert.ok(section.includes("[400,000 base64 characters left out]"), section.slice(0, 3000));
      assert.ok(section.length < 20000, String(section.length));
    }
  });
  inspecting = false;
  await check("inspector: a very long section keeps its start and its end", () => {
    const { shorten } = require(path.join(__dirname, "..", "dist", "inspector.js"));
    const text = shorten(`start ${"-".repeat(3_000_000)} end`, 1000);
    assert.ok(text.length < 1200, String(text.length));
    assert.ok(text.startsWith("start ") && text.endsWith(" end"));
    assert.match(text, /\[… 2,999,\d{3} characters left out …\]/);
  });
  await check("inspector: the newest contents are kept within the count and size limits, the oldest dropped first", () => {
    const { InspectorStore } = require(path.join(__dirname, "..", "dist", "inspector.js"));
    const detail = (size) => ({ client: "x".repeat(size), sent: "", received: "", answer: "" });
    const store = new InspectorStore({ maxEntries: 3, maxChars: 100 });
    for (const id of ["a", "b", "c", "d"]) store.add(id, detail(10));
    assert.deepEqual(["a", "b", "c", "d"].map((id) => store.has(id)), [false, true, true, true]);
    store.add("e", detail(85));
    assert.deepEqual(["b", "c", "d", "e"].map((id) => store.has(id)), [false, false, true, true]);
    assert.equal(store.get("e").client.length, 85);
    assert.equal(store.get("unknown"), undefined);
    store.clear();
    assert.equal(store.has("e"), false);
  });

  // ---------- Claude Code status line ----------
  const statusLines = () => require(path.join(__dirname, "..", "dist", "status-line.js"));
  const SESSION = "5f1c1a52-7d1c-4c7e-9a55-0c3f2f1b7a01";
  const YELLOW = "\u001b[33m", RED = "\u001b[31m", RESET = "\u001b[0m";
  const lineProvider = { secret: "z-key", profile: { id: "p10", providerId: "custom", label: "Z.ai", apiFormat: "openai", auth: "bearer", enabled: true, maxRetries: 0, upstreamBaseUrl: `http://127.0.0.1:${UP}/oa/v1`,
    models: [route("glm", "plain", { displayName: "GLM 4.6", contextWindow: 200000, inputPrice: 200, outputPrice: 1000, cachedInputPrice: 50 }), route("glm-free", "plain"), route("glm-air", "rel-down-line", { displayName: "GLM Air", fallbacks: ["glm"] }), route("glm-off", "plain", { enabled: false })] } };
  profiles.push(lineProvider);
  /** What Claude Code gives its status line command, shortened. It assumes a window of 1M tokens for a model ID it does not know, and prices every model like a Claude one. */
  const sessionState = (model, used, extra = {}) => ({
    session_id: SESSION, cwd: "C:\\work", version: "2.1.345", model: { id: model, display_name: model }, cost: { total_cost_usd: 9.99 },
    context_window: { context_window_size: 1_000_000, used_percentage: 1, current_usage: used ? { input_tokens: 1000, cache_creation_input_tokens: 5000, cache_read_input_tokens: used - 6000, output_tokens: 700 } : null }, ...extra
  });
  const line = async (state) => { const { status, text } = await call("/claude-code/status-line", state, {}); assert.equal(status, 200, text); return text; };
  const fromSession = (session = SESSION) => ({ authorization: `Bearer ${TOKEN}`, "x-model-bridge-client": "claude-code", "x-claude-code-session-id": session });

  await check("status line: names the model, its provider, and how full the window set for the model is", async () => {
    for (const id of ["claude-code/glm", "glm", "claude-code/glm[1m]"]) assert.equal(await line(sessionState(id, 76000)), "GLM 4.6 on Z.ai | 38% of 200K context");
    assert.equal(await line(sessionState("claude-code/glm")), "GLM 4.6 on Z.ai", "nothing is in the context before the first answer");
  });
  await check("status line: a model without a window shows its tokens, not a share of the window Claude Code assumes", async () => {
    assert.equal(await line(sessionState("claude-code/glm-free", 76000)), "glm-free on Z.ai | 76K tokens in context");
    assert.equal(await line(sessionState("claude-code/gm-pro", 76000)), "gm-pro on Gemini | 8% of 1M context");
  });
  await check("status line: the share turns yellow, then red, as the window fills up", async () => {
    assert.equal(await line(sessionState("glm", 138000)), "GLM 4.6 on Z.ai | 69% of 200K context");
    assert.equal(await line(sessionState("glm", 140000)), `GLM 4.6 on Z.ai | ${YELLOW}70% of 200K context${RESET}`);
    assert.equal(await line(sessionState("glm", 180000)), `GLM 4.6 on Z.ai | ${RED}90% of 200K context${RESET}`);
  });
  await check("status line: a model that is not enabled is named as such, and a Claude model is shown as Claude Code names it", async () => {
    // A model chosen for a job has no prefix, and one that was deleted is not in the list any more.
    for (const [id, alias] of [["claude-code/glm-off", "glm-off"], ["glm-off", "glm-off"], ["deleted[1m]", "deleted"], ["claude-code/claude-mine", "claude-mine"]]) assert.equal(await line(sessionState(id, 76000)), `${YELLOW}${alias} is not enabled in Model Bridge${RESET}`);
    const opus = sessionState("claude-opus-5-5", 76000);
    opus.model.display_name = "Opus 5.5"; opus.context_window.context_window_size = 200000;
    assert.equal(await line(opus), "Opus 5.5 | 38% of 200K context");
  });
  await check("status line: control characters in a name do not reach the terminal", async () => {
    const { profile } = lineProvider; const [glm] = profile.models;
    profile.label = "Z\u001b[2J.ai"; glm.displayName = "GLM\u001b]0;owned\u0007 4.6\r\n\u009b31m";
    try { assert.equal(await line(sessionState("glm")), "GLM]0;owned 4.631m on Z[2J.ai"); }
    finally { profile.label = "Z.ai"; glm.displayName = "GLM 4.6"; }
    const named = sessionState("claude-opus-5-5"); named.model.display_name = "Opus\u001b[31m";
    assert.equal(await line(named), "Opus[31m");
  });
  await check("status line: adds up what the session's requests cost with your prices, and says when a model had none", async () => {
    sessions = new (require(path.join(__dirname, "..", "dist", "usage.js")).UsageHistory)(path.join(os.tmpdir(), `model-bridge-smoke-none-${process.pid}.json`), { saveDelayMs: 3_600_000 });
    const cost = async (model = "glm", session = SESSION) => (await line({ ...sessionState(model), session_id: session })).split(" | ")[1];
    assert.equal(await cost(), undefined, "Claude Code's own estimate is not shown");
    await call("/v1/messages", request("glm", false), fromSession());
    assert.equal(await cost(), "$0.01");
    // A subagent's requests carry the same session.
    await call("/v1/messages", request("glm", false), { ...fromSession(), "x-claude-code-agent-id": "agent-1" });
    assert.equal(await cost(), "$0.02");
    // Another session, a client that is not Claude Code, and a header that is no ID do not count.
    await call("/v1/messages", request("an-sonnet", true), fromSession("other-session"));
    const { "x-model-bridge-client": _, ...notClaudeCode } = fromSession();
    await call("/v1/messages", request("glm", false), notClaudeCode);
    await call("/v1/messages", request("glm", false), fromSession("x".repeat(300)));
    assert.deepEqual([await cost(), await cost("glm", "other-session"), await cost("glm", "x".repeat(300)), logs.at(-1).session], ["$0.02", "$0.0024", undefined, undefined]);
    await call("/v1/messages", request("glm-free", false), fromSession());
    assert.equal(await cost(), "at least $0.02");
  });
  await check("status line: names the model that answered instead of a failing one, with its window, until that one answers again", async () => {
    outage.on = true;
    await call("/v1/messages", request("claude-code/glm-air", false), fromSession());
    assert.equal(await line(sessionState("claude-code/glm-air", 76000)), `${YELLOW}GLM 4.6 on Z.ai (GLM Air failed)${RESET} | 38% of 200K context | at least $0.03`);
    assert.match(await line(sessionState("glm")), /^GLM 4\.6 on Z\.ai \|/, "the other model's own line stays as it is");
    outage.on = false;
    await call("/v1/messages", request("claude-code/glm-air", false), fromSession());
    assert.match(await line(sessionState("claude-code/glm-air")), /^GLM Air on Z\.ai \|/);
    outage.on = true;
  });
  await check("status line: asks for no key, refuses another host, and says so when it cannot read the data", async () => {
    const post = (body, headers = {}) => new Promise((resolve, reject) => {
      const sent = http.request({ host: "127.0.0.1", port: GW, path: "/claude-code/status-line", method: "POST", headers }, (response) => { let text = ""; response.on("data", (chunk) => (text += chunk)); response.on("end", () => resolve({ status: response.statusCode, type: response.headers["content-type"], text })); });
      sent.on("error", reject); sent.end(body);
    });
    const state = JSON.stringify(sessionState("glm"));
    const good = await post(state);
    assert.deepEqual([good.status, good.type, good.text.startsWith("GLM 4.6 on Z.ai")], [200, "text/plain; charset=utf-8", true]);
    assert.equal((await post(state, { host: "evil.example" })).status, 403);
    for (const body of ["not json", "[]", "{}", "", `{"pad":"${"x".repeat(1_100_000)}"}`]) assert.deepEqual(await post(body), { status: 400, type: "text/plain; charset=utf-8", text: "Model Bridge could not read Claude Code's status line data." });
    assert.equal((await call("/claude-code/status-line", null, {})).status, 404);
  });
  await check("status line: the command Claude Code runs prints the line in this system's shells, and says so when nothing answers", async () => {
    const { statusLineCommand } = statusLines();
    const gone = http.createServer(); await new Promise((resolve) => gone.listen(0, "127.0.0.1", resolve));
    const closedPort = gone.address().port; await new Promise((resolve) => gone.close(resolve));
    const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    // Claude Code runs it in Git Bash on Windows, or in Windows PowerShell when Git Bash is not installed.
    const shells = process.platform === "win32" ? [["powershell.exe", "-NoProfile", "-Command"], ...(fs.existsSync(gitBash) ? [[gitBash, "-c"]] : [])] : [["/bin/sh", "-c"]];
    const run = ([file, ...args], command, state) => new Promise((resolve, reject) => {
      // A proxy set for the terminal must not get the request.
      const child = require("node:child_process").spawn(file, [...args, command], { windowsHide: true, env: { ...process.env, http_proxy: "http://127.0.0.1:9", ALL_PROXY: "http://127.0.0.1:9" } });
      const out = []; child.stdout.on("data", (chunk) => out.push(chunk)); child.on("error", reject);
      child.on("close", (code) => resolve({ code, text: Buffer.concat(out).toString("utf8").trim() }));
      child.stdin.on("error", () => undefined); child.stdin.end(JSON.stringify(state));
    });
    lineProvider.profile.label = "Şirket 编程";
    try {
      // The fake provider stands for another program that took the port: it answers 404 with a text of its own.
      const results = await Promise.all(shells.flatMap((shell) => [GW, closedPort, UP].map((port) => run(shell, statusLineCommand(`http://127.0.0.1:${port}`), sessionState("glm", 140000)))));
      const answered = { code: 0, text: `GLM 4.6 on Şirket 编程 | ${YELLOW}70% of 200K context${RESET} | at least $0.03` };
      const silent = { code: 0, text: "Model Bridge does not answer. Is its gateway running?" };
      assert.deepEqual(results, shells.flatMap(() => [answered, silent, silent]));
    } finally { lineProvider.profile.label = "Z.ai"; }
  });
  await check("status line: Model Bridge knows its own command at any port and on any system, and no other", () => {
    const { isModelBridgeStatusLine, statusLineCommand } = statusLines();
    const ours = (command) => isModelBridgeStatusLine({ type: "command", command });
    for (const platform of ["win32", "darwin", "linux"]) for (const port of [4317, 1024, 65535]) assert.equal(ours(statusLineCommand(`http://127.0.0.1:${port}`, platform)), true, platform);
    assert.equal(statusLineCommand("http://127.0.0.1:4317", "win32").includes("||"), false, "Windows PowerShell does not know ||");
    const command = statusLineCommand("http://127.0.0.1:4317", "linux");
    for (const other of ["~/.claude/statusline.sh", `${command} | sed s/on/at/`, `my-prompt; ${command}`, "npx ccstatusline", "curl https://example.com/claude-code/status-line"]) assert.equal(ours(other), false, other);
    for (const value of [undefined, null, "curl", {}, { type: "command", command: 7 }]) assert.equal(isModelBridgeStatusLine(value), false);
  });
  await check("status line: the example on the Claude Code page shows what the model's own settings give", () => {
    const { exampleStatusLine } = statusLines();
    const example = (extra) => exampleStatusLine({ resolved: { profile: lineProvider.profile }, route: route("kimi", "k2", extra) });
    assert.equal(example({ displayName: "Kimi K2", contextWindow: 262144, inputPrice: 0.6, outputPrice: 2.5 }), "Kimi K2 on Z.ai | 38% of 262K context | $0.42");
    assert.equal(example({ contextWindow: 32768 }), "kimi on Z.ai | 38% of 33K context");
    assert.equal(example({}), "kimi on Z.ai | 76K tokens in context");
  });
  sessions = undefined;
  profiles.splice(profiles.indexOf(lineProvider), 1);

  // ---------- Claude Code settings file ----------
  const claudeCode = () => require(path.join(__dirname, "..", "dist", "claude-code.js"));
  const BASE = "http://127.0.0.1:4317";
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-smoke-"));
  const folder = (name, settings) => {
    const dir = path.join(sandbox, name); fs.mkdirSync(dir);
    const settingsPath = path.join(dir, "settings.json");
    if (settings !== undefined) fs.writeFileSync(settingsPath, settings);
    return { dir, settingsPath, baseUrl: BASE };
  };
  const read = (target) => JSON.parse(fs.readFileSync(target.settingsPath, "utf8"));
  const copies = (target) => fs.readdirSync(target.dir).filter((name) => name.startsWith("settings.model-bridge-backup-"));
  const connect = (target, token = "gw-token") => claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, token });
  const disconnect = (target) => claudeCode().disconnectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl });
  const status = (target) => claudeCode().claudeCodeStatus({ settingsPath: target.settingsPath, baseUrl: target.baseUrl });
  const mine = JSON.stringify({ permissions: { allow: ["Read"] }, env: { EDITOR: "vim", ANTHROPIC_CUSTOM_HEADERS: "X-Team: blue" } });

  await check("claude code: connecting adds the gateway settings and keeps everything else", async () => {
    const target = folder("keep", mine);
    await connect(target);
    assert.deepEqual(read(target), { permissions: { allow: ["Read"] }, env: { EDITOR: "vim", ANTHROPIC_CUSTOM_HEADERS: "X-Team: blue\nX-Model-Bridge-Client: claude-code", ANTHROPIC_BASE_URL: BASE, ANTHROPIC_AUTH_TOKEN: "gw-token", CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: "1" } });
  });
  await check("claude code: the file as it was before connecting is saved next to it, byte for byte", async () => {
    const original = "{\n\t\"env\": { \"ANTHROPIC_BASE_URL\": \"https://other.example\" },\n\t\"theme\": \"dark\"\n}\n";
    const target = folder("copy", original);
    const result = await connect(target);
    assert.deepEqual(copies(target), [path.basename(result.backupPath)]);
    assert.equal(fs.readFileSync(result.backupPath, "utf8"), original);
  });
  await check("claude code: moving to a new port rewrites the address, keeps the rest, and saves no copy that holds the gateway token", async () => {
    const target = folder("move", mine);
    await connect(target);
    const moved = { ...target, baseUrl: "http://127.0.0.1:4400" };
    const result = await claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: moved.baseUrl, previousBaseUrl: BASE, token: "gw-token" });
    assert.equal(result.backupPath, undefined);
    assert.equal(copies(target).length, 1, "only the copy made when it was first connected");
    assert.deepEqual(read(target).env, { EDITOR: "vim", ANTHROPIC_CUSTOM_HEADERS: "X-Team: blue\nX-Model-Bridge-Client: claude-code", ANTHROPIC_BASE_URL: "http://127.0.0.1:4400", ANTHROPIC_AUTH_TOKEN: "gw-token", CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: "1" });
    assert.deepEqual([await status(moved), await status(target)], [{ connected: true }, { connected: false }]);
    const other = folder("move-other", JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://other.example" } }));
    const fromOther = await claudeCode().connectClaudeCode({ settingsPath: other.settingsPath, baseUrl: moved.baseUrl, previousBaseUrl: BASE, token: "gw-token" });
    assert.notEqual(fromOther.backupPath, undefined, "a file that points at another gateway is copied first");
  });
  await check("claude code: connecting again saves no copy that holds the gateway token", async () => {
    const target = folder("again", "{}");
    await connect(target);
    const second = await connect(target, "gw-token-2");
    assert.equal(second.backupPath, undefined);
    assert.equal(read(target).env.ANTHROPIC_AUTH_TOKEN, "gw-token-2");
    assert.equal(copies(target).length, 1);
    assert.doesNotMatch(fs.readFileSync(path.join(target.dir, copies(target)[0]), "utf8"), /gw-token/);
  });
  await check("claude code: connecting without a settings file creates it and saves no copy", async () => {
    const target = folder("fresh");
    const result = await connect(target);
    assert.equal(result.backupPath, undefined);
    assert.deepEqual(fs.readdirSync(target.dir), ["settings.json"]);
    assert.equal(read(target).env.ANTHROPIC_BASE_URL, BASE);
  });
  await check("claude code: the same earlier file is not saved twice", async () => {
    const target = folder("twice", `${JSON.stringify({ theme: "dark" }, null, 2)}\n`);
    const first = await connect(target);
    await disconnect(target);
    const second = await connect(target);
    assert.equal(second.backupPath, first.backupPath);
    assert.equal(copies(target).length, 1);
  });
  await check("claude code: a settings file that is not valid JSON is left as it is", async () => {
    const target = folder("broken", "{ not json");
    await assert.rejects(connect(target));
    assert.equal(fs.readFileSync(target.settingsPath, "utf8"), "{ not json");
    assert.deepEqual(fs.readdirSync(target.dir), ["settings.json"]);
  });
  await check("claude code: disconnecting removes only what Model Bridge added", async () => {
    const target = folder("remove", mine);
    await connect(target);
    assert.deepEqual(await disconnect(target), { changed: true });
    assert.deepEqual(read(target), JSON.parse(mine));
  });
  await check("claude code: disconnecting drops the env block when nothing else is in it", async () => {
    const target = folder("empty", JSON.stringify({ theme: "dark" }));
    await connect(target);
    await disconnect(target);
    assert.deepEqual(read(target), { theme: "dark" });
  });
  await check("claude code: disconnecting leaves another gateway's settings untouched", async () => {
    const theirs = JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:3456", ANTHROPIC_AUTH_TOKEN: "theirs" } });
    const target = folder("other", theirs);
    assert.deepEqual(await disconnect(target), { changed: false });
    assert.equal(fs.readFileSync(target.settingsPath, "utf8"), theirs);
  });
  await check("claude code: status says connected only while the settings point at this gateway", async () => {
    const target = folder("status");
    assert.deepEqual(await status(target), { connected: false });
    await connect(target);
    assert.deepEqual(await status(target), { connected: true });
    await disconnect(target);
    assert.deepEqual(await status(target), { connected: false });
  });
  const connectWith = (target, models, aliases) => claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, token: "gw-token", models, aliases });
  const disconnectWith = (target, aliases) => claudeCode().disconnectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, aliases });
  const JOB_VARIABLES = ["ANTHROPIC_DEFAULT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL"];
  const jobs = (target) => Object.fromEntries(Object.entries(read(target).env).filter(([name]) => JOB_VARIABLES.includes(name)));
  const ALIASES = ["glm", "kimi", "qwen-small", "deepseek"];

  await check("claude code: the model chosen for each job is written as Claude Code's own setting", async () => {
    const target = folder("jobs", mine);
    await connectWith(target, { main: "glm", subagents: "kimi", allSubagents: true, haiku: "qwen-small", sonnet: "glm", opus: "kimi", fable: "deepseek" }, ALIASES);
    assert.deepEqual(jobs(target), { ANTHROPIC_DEFAULT_MODEL: "glm", CLAUDE_CODE_SUBAGENT_MODEL: "kimi", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "1", ANTHROPIC_DEFAULT_HAIKU_MODEL: "qwen-small", ANTHROPIC_DEFAULT_SONNET_MODEL: "glm", ANTHROPIC_DEFAULT_OPUS_MODEL: "kimi", ANTHROPIC_DEFAULT_FABLE_MODEL: "deepseek" });
    assert.equal(read(target).env.EDITOR, "vim");
  });
  await check("claude code: a job set back to Not set loses Model Bridge's value, and a value the user set stays", async () => {
    const target = folder("unset", JSON.stringify({ env: { ANTHROPIC_DEFAULT_SONNET_MODEL: "their-sonnet" } }));
    await connectWith(target, { main: "glm", subagents: "kimi", allSubagents: true }, ALIASES);
    await connectWith(target, { main: "kimi", subagents: "glm" }, ALIASES);
    assert.deepEqual(jobs(target), { ANTHROPIC_DEFAULT_MODEL: "kimi", CLAUDE_CODE_SUBAGENT_MODEL: "glm", ANTHROPIC_DEFAULT_SONNET_MODEL: "their-sonnet" });
    await connectWith(target, {}, ALIASES);
    assert.deepEqual(jobs(target), { ANTHROPIC_DEFAULT_SONNET_MODEL: "their-sonnet" });
  });
  await check("claude code: disconnecting removes the models Model Bridge chose and keeps the user's own", async () => {
    const theirs = { env: { EDITOR: "vim", ANTHROPIC_DEFAULT_HAIKU_MODEL: "their-haiku" } };
    const target = folder("jobs-off", JSON.stringify(theirs));
    await connectWith(target, { main: "glm", subagents: "kimi", allSubagents: true, opus: "deepseek" }, ALIASES);
    assert.deepEqual(Object.keys(jobs(target)).sort(), ["ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE"]);
    await disconnectWith(target, ALIASES);
    assert.deepEqual(read(target), theirs);
  });
  await check("claude code: a model chosen for a job must be one of yours", async () => {
    const { parseClaudeCodeModels } = claudeCode();
    assert.deepEqual(parseClaudeCodeModels({ main: " glm ", subagents: "", haiku: "kimi", allSubagents: true }, ALIASES), { main: "glm", haiku: "kimi" });
    assert.deepEqual(parseClaudeCodeModels({ subagents: "kimi", allSubagents: true }, ALIASES), { subagents: "kimi", allSubagents: true });
    assert.throws(() => parseClaudeCodeModels({ opus: "claude-opus-5-5" }, ALIASES), /^Error: "claude-opus-5-5" is not one of your models\.$/);
    assert.throws(() => parseClaudeCodeModels({ main: 7 }, ALIASES), /invalid/);
    assert.throws(() => parseClaudeCodeModels(["glm"], ALIASES), /invalid/);
    assert.deepEqual(parseClaudeCodeModels(undefined, ALIASES), {});
    // Saved choices are read back without the list, so one whose model was renamed still shows up, as missing.
    assert.deepEqual(parseClaudeCodeModels({ main: "old-name", other: "x" }), { main: "old-name" });
  });
  await check("claude code: switching the status line on adds only the command, and switching it off takes only that out", async () => {
    const { writeStatusLine } = claudeCode(); const { statusLineCommand } = statusLines();
    const target = folder("line", mine);
    await connect(target);
    const before = read(target);
    await writeStatusLine(target, true);
    assert.deepEqual(read(target), { ...before, statusLine: { type: "command", command: statusLineCommand(BASE) } });
    assert.deepEqual(await status(target), { connected: true, statusLine: true });
    await writeStatusLine(target, false);
    assert.deepEqual(read(target), before);
    assert.equal(copies(target).length, 1, "the connected file holds the gateway token, so it is not copied");
  });
  const THEIRS = { type: "command", command: "~/.claude/statusline.sh", padding: 1 };
  await check("claude code: a status line of the user's own is reported, and put back when Model Bridge's is switched off", async () => {
    const { writeStatusLine } = claudeCode();
    const target = folder("line-theirs", JSON.stringify({ statusLine: THEIRS }));
    assert.deepEqual(await status(target), { connected: false, ownStatusLine: THEIRS });
    await writeStatusLine(target, true);
    assert.deepEqual(await status(target), { connected: false, statusLine: true });
    await writeStatusLine(target, false, THEIRS);
    assert.deepEqual(read(target), { statusLine: THEIRS });
    // One the user has set since is left alone.
    const later = { type: "command", command: "npx ccstatusline" };
    fs.writeFileSync(target.settingsPath, JSON.stringify({ statusLine: later }));
    await writeStatusLine(target, false, THEIRS);
    assert.deepEqual(read(target), { statusLine: later });
  });
  await check("claude code: connecting writes the status line only when asked, and moves Model Bridge's own to a new port", async () => {
    const { statusLineCommand } = statusLines();
    const connectLine = (target, extra) => claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, token: "gw-token", ...extra });
    const target = folder("line-connect", JSON.stringify({ statusLine: THEIRS }));
    await connectLine(target);
    assert.deepEqual(read(target).statusLine, THEIRS);
    await connectLine(target, { statusLine: true });
    assert.deepEqual(read(target).statusLine, { type: "command", command: statusLineCommand(BASE) });
    // Settings the user added to it stay when it moves.
    fs.writeFileSync(target.settingsPath, JSON.stringify({ ...read(target), statusLine: { ...read(target).statusLine, padding: 2 } }));
    const moved = "http://127.0.0.1:4400";
    await connectLine({ ...target, baseUrl: moved }, { previousBaseUrl: BASE });
    assert.deepEqual(read(target).statusLine, { type: "command", command: statusLineCommand(moved), padding: 2 });
  });
  await check("claude code: disconnecting takes the status line out and puts the user's own back", async () => {
    const off = (target, ownStatusLine) => claudeCode().disconnectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, ownStatusLine });
    const target = folder("line-off", JSON.stringify({ theme: "dark", statusLine: THEIRS }));
    const connectLine = () => claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, token: "gw-token", statusLine: true });
    await connectLine(); await off(target, THEIRS);
    assert.deepEqual(read(target), { theme: "dark", statusLine: THEIRS });
    await connectLine(); await off(target);
    assert.deepEqual(read(target), { theme: "dark" });
    // A status line the user set while connected is theirs.
    await connect(target);
    fs.writeFileSync(target.settingsPath, JSON.stringify({ ...read(target), statusLine: THEIRS }));
    await off(target, { type: "command", command: "older" });
    assert.deepEqual(read(target), { theme: "dark", statusLine: THEIRS });
  });
  const readConnection = (target, token) => claudeCode().readClaudeCodeConnection({ settingsPath: target.settingsPath, baseUrl: target.baseUrl }, token);
  await check("claude code: what the settings file holds is read for the setup check, without the token itself", async () => {
    assert.deepEqual(await readConnection(folder("conn-missing"), "gw-token"), { state: "missing" });
    // The parser's own message can quote part of the file, which may hold other keys, so it is not passed on.
    assert.deepEqual(await readConnection(folder("conn-broken", '{ "env": { "MY_KEY": "sk-mine" } oops'), "gw-token"), { state: "unreadable", error: "It is not valid JSON." });
    assert.equal((await readConnection(folder("conn-env", JSON.stringify({ env: "x" })), "gw-token")).state, "unreadable");
    assert.deepEqual(await readConnection(folder("conn-plain", JSON.stringify({ theme: "dark" })), "gw-token"), { state: "read", jobs: {}, allSubagents: false });
    const target = folder("conn-read", mine);
    await connectWith(target, { main: "glm", subagents: "kimi", allSubagents: true, opus: "deepseek" }, ALIASES);
    const current = await readConnection(target, "gw-token");
    assert.deepEqual(current, { state: "read", baseUrl: BASE, tokenMatches: true, jobs: { main: "glm", subagents: "kimi", opus: "deepseek" }, allSubagents: true });
    assert.doesNotMatch(JSON.stringify(current), /gw-token/);
    assert.equal((await readConnection(target, "a-newer-token")).tokenMatches, false);
    assert.equal("tokenMatches" in await readConnection(target), false);
  });

  // ---------- context windows in Claude Code's settings ----------
  const sizes = (target) => read(target).modelSettings;
  const size = (tokens) => ({ autoCompactWindow: tokens });
  /** Connects with the models' windows and gives back what Model Bridge has to remember. */
  const connectWindows = async (target, windows, written) => (await claudeCode().connectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, token: "gw-token", windows, ...(written ? { written } : {}) })).written;

  await check("claude code: connecting writes each model's context window for both of its IDs, and keeps what is there for a model", async () => {
    const target = folder("windows", JSON.stringify({ modelSettings: { "claude-opus-5-5": { effortLevel: "high" }, glm: { effortLevel: "low" } } }));
    const written = await connectWindows(target, [{ alias: "glm", window: 200000 }, { alias: "Qwen3-Coder:480b", window: 262144 }, { alias: "z-ai/glm-5", window: 1000000 }]);
    // Claude Code reads and writes these under the ID in lower case, one entry for each ID a session can run on.
    assert.deepEqual(sizes(target), {
      "claude-opus-5-5": { effortLevel: "high" }, glm: { effortLevel: "low", autoCompactWindow: 200000 }, "claude-code/glm": size(200000),
      "qwen3-coder:480b": size(262144), "claude-code/qwen3-coder:480b": size(262144), "z-ai/glm-5": size(1000000), "claude-code/z-ai/glm-5": size(1000000)
    });
    assert.deepEqual(written, { glm: 200000, "claude-code/glm": 200000, "qwen3-coder:480b": 262144, "claude-code/qwen3-coder:480b": 262144, "z-ai/glm-5": 1000000, "claude-code/z-ai/glm-5": 1000000 });
  });
  await check("claude code: no size is written for a model whose window is not known, is too small for Claude Code, or that Claude Code knows better", async () => {
    const target = folder("windows-none", JSON.stringify({ theme: "dark" }));
    // Under 100,000 Claude Code ignores the size. A Claude model it shortens at 400,000 by itself, so a larger size would only make long sessions cost more.
    // It knows a Claude model by its family and version, wherever they are in the name.
    const none = [{ alias: "deepseek" }, { alias: "local", window: 64000 }, { alias: "edge", window: 99999 }, { alias: "claude-opus-5-5", window: 1000000 }, { alias: "my-Claude-Sonnet-5", window: 400000 }, { alias: "claude-opus-5.5", window: 1000000 }, { alias: "claude-3-7-sonnet", window: 1000000 }];
    assert.deepEqual(await connectWindows(target, none), {});
    assert.equal("modelSettings" in read(target), false);
    await connectWindows(target, [...none, { alias: "enough", window: 100000 }, { alias: "claude-haiku-5-5", window: 200000 }, { alias: "claude-sonnet-api", window: 1000000 }]);
    assert.deepEqual(sizes(target), { enough: size(100000), "claude-code/enough": size(100000), "claude-haiku-5-5": size(200000), "claude-code/claude-haiku-5-5": size(200000), "claude-sonnet-api": size(1000000), "claude-code/claude-sonnet-api": size(1000000) });
  });
  await check("claude code: a size the user set for a model stays, however the ID is written, and so does a smaller one for all models", async () => {
    const own = { "claude-code/glm": size(150000), kimi: size("auto"), "GLM-4.6": size(120000), MiniMax: { effortLevel: "high" } };
    const target = folder("windows-own", JSON.stringify({ modelSettings: own }));
    const written = await connectWindows(target, [{ alias: "glm", window: 200000 }, { alias: "kimi", window: 256000 }, { alias: "glm-4.6", window: 200000 }, { alias: "minimax", window: 204800 }]);
    // Of two spellings Claude Code reads the one in lower case, so an entry that is there is added to instead of adding a second.
    assert.deepEqual(sizes(target), { ...own, glm: size(200000), "claude-code/kimi": size(256000), "claude-code/glm-4.6": size(200000), MiniMax: { effortLevel: "high", autoCompactWindow: 204800 }, "claude-code/minimax": size(204800) });
    assert.deepEqual(Object.keys(written).sort(), ["claude-code/glm-4.6", "claude-code/kimi", "claude-code/minimax", "glm", "minimax"]);
    const general = folder("windows-general", JSON.stringify({ autoCompactWindow: 150000 }));
    await connectWindows(general, [{ alias: "glm", window: 200000 }, { alias: "deepseek", window: 128000 }]);
    assert.deepEqual([read(general).autoCompactWindow, sizes(general)], [150000, { deepseek: size(128000), "claude-code/deepseek": size(128000) }]);
  });
  await check("claude code: while connected a changed window is written, a model that is gone loses its size, and one the user has set since stays", async () => {
    const { writeContextWindows } = claudeCode();
    const target = folder("windows-sync", mine);
    const before = await connectWindows(target, [{ alias: "glm", window: 200000 }, { alias: "kimi", window: 256000 }, { alias: "gone", window: 128000 }]);
    const changed = read(target); changed.modelSettings["claude-code/kimi"] = size(180000); changed.modelSettings.gone.effortLevel = "low";
    fs.writeFileSync(target.settingsPath, JSON.stringify(changed));
    const after = await writeContextWindows(target, [{ alias: "glm", window: 131072 }, { alias: "kimi", window: 262144 }], before);
    assert.deepEqual(sizes(target), { glm: size(131072), "claude-code/glm": size(131072), kimi: size(262144), "claude-code/kimi": size(180000), gone: { effortLevel: "low" } });
    assert.deepEqual(after, { glm: 131072, "claude-code/glm": 131072, kimi: 262144 });
    assert.equal(copies(target).length, 1, "the connected file holds the gateway token, so it is not copied");
  });
  await check("claude code: the settings file is not written again when no window changed, nor at all while Claude Code is not connected", async () => {
    const { writeContextWindows } = claudeCode();
    const target = folder("windows-same", "{}");
    const windows = [{ alias: "glm", window: 200000 }, { alias: "deepseek" }];
    const written = await connectWindows(target, windows);
    const asTheUserWroteIt = JSON.stringify(read(target), null, "\t");
    fs.writeFileSync(target.settingsPath, asTheUserWroteIt);
    assert.deepEqual(await writeContextWindows(target, windows, written), written);
    assert.equal(fs.readFileSync(target.settingsPath, "utf8"), asTheUserWroteIt);
    const missing = folder("windows-missing"), other = folder("windows-other", JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://other.example" } }));
    for (const away of [missing, other]) assert.equal(await writeContextWindows(away, windows, {}), undefined);
    assert.deepEqual([fs.readdirSync(missing.dir), read(other)], [[], { env: { ANTHROPIC_BASE_URL: "https://other.example" } }]);
  });
  await check("claude code: connecting without the models' windows leaves the sizes as they are, and one Claude Code cannot read is not repaired", async () => {
    const target = folder("windows-kept", "{}");
    await connectWindows(target, [{ alias: "glm", window: 200000 }]);
    await connectWith(target, { main: "glm" }, ALIASES);
    assert.deepEqual(sizes(target), { glm: size(200000), "claude-code/glm": size(200000) });
    const odd = folder("windows-odd", JSON.stringify({ modelSettings: "x" }));
    assert.deepEqual([await connectWindows(odd, [{ alias: "glm", window: 200000 }]), sizes(odd)], [{}, "x"]);
  });
  await check("claude code: disconnecting takes out the sizes Model Bridge wrote and keeps the user's own", async () => {
    const off = (target, written) => claudeCode().disconnectClaudeCode({ settingsPath: target.settingsPath, baseUrl: target.baseUrl, written });
    const alone = folder("windows-off", JSON.stringify({ theme: "dark" }));
    await off(alone, await connectWindows(alone, [{ alias: "glm", window: 200000 }]));
    assert.deepEqual(read(alone), { theme: "dark" });
    const theirs = { modelSettings: { glm: { effortLevel: "high" }, "claude-code/kimi": size(150000), "claude-opus-5-5": size(500000) } };
    const target = folder("windows-off-own", JSON.stringify(theirs));
    await off(target, await connectWindows(target, [{ alias: "glm", window: 200000 }, { alias: "kimi", window: 256000 }]));
    assert.deepEqual(read(target), theirs);
  });
  await check("claude code: the status says for each model what Claude Code goes by, or why Model Bridge wrote no size", async () => {
    const windows = [{ alias: "glm", window: 200000 }, { alias: "kimi", window: 256000 }, { alias: "minimax", window: 204800 }, { alias: "deepseek" }, { alias: "mistral" }, { alias: "local", window: 32768 }, { alias: "claude-opus-5-5", window: 1000000 }, { alias: "claude-sonnet-4.5" }, { alias: "claude-sonnet-api" }];
    const states = async (target, written) => (await claudeCode().claudeCodeStatus({ settingsPath: target.settingsPath, baseUrl: target.baseUrl }, windows, written)).windows;
    const target = folder("windows-status", JSON.stringify({ modelSettings: { "claude-code/kimi": size(150000), minimax: size("auto"), mistral: size(128000) } }));
    const rest = [{ alias: "kimi", state: "own", size: 150000 }, { alias: "minimax", state: "own" }, { alias: "deepseek", state: "unknown" }, { alias: "mistral", state: "own", size: 128000 }, { alias: "local", state: "small", size: 32768 }, { alias: "claude-opus-5-5", state: "known" }, { alias: "claude-sonnet-4.5", state: "known" }, { alias: "claude-sonnet-api", state: "unknown" }];
    assert.deepEqual(await states(target, {}), [{ alias: "glm", state: "ready", size: 200000 }, ...rest]);
    const written = await connectWindows(target, windows);
    assert.deepEqual(await states(target, written), [{ alias: "glm", state: "written", size: 200000 }, ...rest]);
    // A size the user set for all models counts for those with a larger window, and for those without one.
    fs.writeFileSync(target.settingsPath, JSON.stringify({ autoCompactWindow: 150000 }));
    assert.deepEqual((await states(target, {})).map(({ state, size: tokens }) => [state, tokens]), [["own", 150000], ["own", 150000], ["own", 150000], ["own", 150000], ["own", 150000], ["small", 32768], ["own", 150000], ["own", 150000], ["own", 150000]]);
  });
  // ---------- gateway port ----------
  const portModule = () => require(path.join(__dirname, "..", "dist", "port.js"));
  const listenOn = (port) => new Promise((resolve, reject) => { const server = http.createServer(); server.once("error", reject); server.listen(port, "127.0.0.1", () => resolve(server)); });
  const closeServer = (server) => new Promise((resolve) => server.close(resolve));
  await check("port: a whole number from 1024 to 65535 is accepted, as a number or as text", () => {
    const { parseGatewayPort } = portModule();
    assert.deepEqual([parseGatewayPort(4400), parseGatewayPort(" 1024 "), parseGatewayPort("65535")], [4400, 1024, 65535]);
    for (const bad of [80, 1023, 65536, 4317.5, -1, "abc", "", "43a", "1e4", null, undefined, true]) {
      assert.throws(() => parseGatewayPort(bad), { message: "Choose a port from 1024 to 65535." }, String(bad));
    }
  });
  await check("port: a port another program listens on is not free, and the next free one after it is offered", async () => {
    const { portIsFree, findFreePort } = portModule();
    const taken = await listenOn(43981);
    const next = await listenOn(43982);
    try {
      assert.deepEqual([await portIsFree(43981), await portIsFree(43983)], [false, true]);
      assert.equal(await findFreePort(43981), 43983);
      assert.equal(await findFreePort(65535), undefined, "no port above 65535");
    } finally { await closeServer(taken); await closeServer(next); }
    assert.equal(await portIsFree(43981), true, "a closed server frees its port");
    assert.equal(await findFreePort(43980), 43981);
  });
  // The settings store runs in Electron's main process: here it gets a stand-in for the one Electron call it makes, the data folder.
  const settingsStore = (userData) => {
    const Module = require("node:module");
    const load = Module._load;
    Module._load = function (request, ...rest) { return request === "electron" ? { app: { getPath: () => userData }, safeStorage: { isEncryptionAvailable: () => false } } : load.call(this, request, ...rest); };
    try {
      for (const name of ["store.js", "secure-storage.js"]) delete require.cache[path.join(__dirname, "..", "dist", "main", name)];
      return require(path.join(__dirname, "..", "dist", "main", "store.js"));
    } finally { Module._load = load; }
  };
  await check("port: a saved port is used when the app opens, and one that is not allowed is replaced by 4317", async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-smoke-port-"));
    try {
      const store = settingsStore(userData);
      const file = path.join(userData, "settings.json");
      assert.equal((await store.readSettings()).gatewayPort, 4317, "no settings file yet");
      fs.writeFileSync(file, JSON.stringify({ gatewayPort: 4400, minimizeToTray: false }));
      assert.deepEqual([(await store.readSettings()).gatewayPort, (await store.readSettings()).minimizeToTray], [4400, false]);
      for (const bad of [80, 70000, 4317.5, "abc", null, true]) {
        fs.writeFileSync(file, JSON.stringify({ gatewayPort: bad, minimizeToTray: false }));
        const read = await store.readSettings();
        assert.deepEqual([read.gatewayPort, read.minimizeToTray], [4317, false], `${JSON.stringify(bad)} is replaced, and the rest is still read`);
      }
    } finally { fs.rmSync(userData, { recursive: true, force: true }); }
  });
  await check("port: the port is saved only by its own call, never with the switches", async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-smoke-port-"));
    try {
      const store = settingsStore(userData);
      const saved = () => JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8"));
      const start = { ...(await store.readSettings()), minimizeToTray: false };
      const moved = await store.writeGatewayPort(start, 4400);
      assert.deepEqual([moved.gatewayPort, moved.minimizeToTray, saved().gatewayPort, saved().minimizeToTray], [4400, false, 4400, false]);
      assert.equal(start.gatewayPort, 4317, "the settings it was given are not changed");
      const switched = await store.writeSettings(moved, { gatewayPort: 80, launchAtLogin: true });
      assert.deepEqual([switched.gatewayPort, switched.launchAtLogin, saved().gatewayPort], [4400, true, 4400]);
    } finally { fs.rmSync(userData, { recursive: true, force: true }); }
  });
  await check("claude code: what Model Bridge wrote is saved with its own settings, kept by the switches, and read back without values it cannot have written", async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-smoke-windows-"));
    try {
      const store = settingsStore(userData);
      const file = path.join(userData, "settings.json");
      assert.equal("claudeCodeWindows" in await store.readSettings(), false);
      const noted = await store.writeClaudeCodeWindows(await store.readSettings(), { glm: 200000, "claude-code/glm": 200000 });
      assert.deepEqual((await store.writeSettings(noted, { minimizeToTray: false, claudeCodeWindows: { glm: 1 } })).claudeCodeWindows, { glm: 200000, "claude-code/glm": 200000 });
      assert.deepEqual((await store.readSettings()).claudeCodeWindows, { glm: 200000, "claude-code/glm": 200000 });
      fs.writeFileSync(file, JSON.stringify({ minimizeToTray: false, claudeCodeWindows: { glm: 200000, a: "200000", b: 1.5, c: null, d: 64000 } }));
      const read = await store.readSettings();
      assert.deepEqual([read.claudeCodeWindows, read.minimizeToTray], [{ glm: 200000 }, false]);
      assert.equal("claudeCodeWindows" in await store.writeClaudeCodeWindows(read, {}), false, "nothing written, nothing to remember");
      assert.equal("claudeCodeWindows" in JSON.parse(fs.readFileSync(file, "utf8")), false);
    } finally { fs.rmSync(userData, { recursive: true, force: true }); }
  });

  // ---------- setup check ----------
  const setupCheck = () => require(path.join(__dirname, "..", "dist", "setup-check.js"));
  const model = (alias, extra = {}) => ({ desktopModelId: alias, upstreamModelId: alias, behavesAs: "claude-sonnet-5", enabled: true, ...extra });
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = (iso) => { const date = new Date(iso); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`; };
  const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const logged = (model, provider, extra = {}) => ({ id: `${model}-${Math.random()}`, time: minutesAgo(1), model, provider, upstreamModel: model, stream: true, status: 200, durationMs: 400, inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, attempts: 1, ...extra });
  const setupInput = (changes = {}) => ({
    port: 4317,
    gateway: { running: true, error: "", health: { ok: true, models: 3 } },
    keyStorage: { available: true, message: "" },
    providers: [
      { id: "a", label: "Ollama", enabled: true, key: "not-needed", apiFormat: "openai", models: [model("qwen"), model("phi", { fallbacks: ["qwen"] })] },
      { id: "b", label: "OpenRouter", enabled: true, key: "saved", apiFormat: "openai", canSearch: true, models: [model("kimi")] },
      { id: "c", label: "Off", enabled: false, key: "missing", models: [model("off-model")] }
    ],
    claudeCodeModels: { main: "kimi", haiku: "qwen" },
    claudeCodeSettingsPath: path.join(os.homedir(), ".claude", "settings.json"),
    claudeCode: { state: "read", baseUrl: BASE, tokenMatches: true, jobs: { main: "kimi", haiku: "qwen" }, allSubagents: false },
    logs: [logged("kimi", "OpenRouter", { client: "claude-code" }), logged("qwen", "Ollama", { time: minutesAgo(3) })],
    ...changes
  });
  const runCheck = (changes) => setupCheck().runSetupCheck(setupInput(changes));
  const checkOf = (result, id) => result.checks.find((item) => item.id === id);
  const problems = (result) => result.checks.filter((item) => item.level === "warn" || item.level === "fail").map((item) => `${item.level} ${item.id}`);

  await check("setup check: with everything in order it is Ready, and each part says so", () => {
    const result = runCheck({ searchModel: "kimi" });
    assert.equal(result.overall, "ready");
    assert.deepEqual(result.checks.map((item) => `${item.group} | ${item.id} | ${item.level}`), [
      "Gateway | gateway | ok", "Gateway | key-storage | ok", "Providers and models | models | ok", "Claude Code | claude-code | ok", "Claude Desktop | desktop | info", "Recent requests | recent-ok | ok"]);
    assert.deepEqual([checkOf(result, "gateway").title, checkOf(result, "gateway").detail], ["The gateway is running", "http://127.0.0.1:4317 answers, with 3 models."]);
    assert.deepEqual([checkOf(result, "models").title, checkOf(result, "models").detail], ["3 models can be used", "From Ollama and OpenRouter."]);
    assert.equal(checkOf(result, "claude-code").title, "Claude Code is connected");
  });
  await check("setup check: a stopped gateway is Not ready, with the reason and a way to start it, or to change a taken port", () => {
    const result = runCheck({ gateway: { running: false, error: "Port 4317 is already in use by another program.", portInUse: true, health: { ok: true, models: 9 } } });
    const gateway = checkOf(result, "gateway");
    assert.deepEqual([result.overall, gateway.level, gateway.title, gateway.action], ["not-ready", "fail", "The gateway is stopped", "settings"], "a taken port is changed in Settings");
    assert.equal(gateway.detail, "Port 4317 is already in use by another program. Claude Desktop and Claude Code cannot reach your models until it runs. Something already answers on port 4317, maybe another copy of Model Bridge.");
    const plain = checkOf(runCheck({ gateway: { running: false, error: "", health: { ok: false, error: "connect ECONNREFUSED" } } }), "gateway");
    assert.deepEqual([plain.detail, plain.action], ["Claude Desktop and Claude Code cannot reach your models until it runs.", "start-gateway"]);
  });
  await check("setup check: a gateway that runs but does not answer is Not ready", () => {
    const result = runCheck({ gateway: { running: true, error: "", health: { ok: false, error: "The operation was aborted due to timeout" } } });
    assert.deepEqual([result.overall, checkOf(result, "gateway").title, checkOf(result, "gateway").detail], ["not-ready", "The gateway does not answer", "It is running, but http://127.0.0.1:4317/health did not answer: The operation was aborted due to timeout"]);
  });
  await check("setup check: without system key storage it is Not ready, with the reason", () => {
    const result = runCheck({ keyStorage: { available: false, message: "Install a Secret Service such as GNOME Keyring." } });
    assert.deepEqual([result.overall, checkOf(result, "key-storage").level, checkOf(result, "key-storage").title, checkOf(result, "key-storage").detail], ["not-ready", "fail", "System key storage is unavailable", "Install a Secret Service such as GNOME Keyring."]);
  });
  await check("setup check: a provider without a key, or with a key that cannot be read, is a problem and its models are not counted", () => {
    const providers = [
      { id: "a", label: "Ollama", enabled: true, key: "not-needed", models: [model("qwen")] },
      { id: "b", label: "OpenRouter", enabled: true, key: "missing", models: [model("kimi"), model("glm"), model("old", { enabled: false })] },
      { id: "c", label: "Gemini", enabled: true, key: "unreadable", models: [model("gemini")] },
      { id: "d", label: "Empty", enabled: true, key: "not-needed", models: [model("nothing", { enabled: false })] },
      { id: "e", label: "Off", enabled: false, key: "missing", models: [model("off-model")] }
    ];
    const result = runCheck({ providers, claudeCodeModels: {}, claudeCode: { state: "missing" } });
    assert.equal(result.overall, "partly");
    assert.deepEqual(problems(result), ["warn provider-key:OpenRouter", "warn provider-unreadable:Gemini"]);
    assert.deepEqual([checkOf(result, "models").title, checkOf(result, "models").detail], ["1 model can be used", "From Ollama."]);
    const missing = checkOf(result, "provider-key:OpenRouter");
    assert.deepEqual([missing.title, missing.detail, missing.action], ["OpenRouter has no API key", "Its 2 models are not offered to Claude Desktop or Claude Code until you enter the key on its card.", "providers"]);
    assert.match(checkOf(result, "provider-unreadable:Gemini").detail, /enter the key again on its card\.$/);
    assert.deepEqual([checkOf(result, "provider-empty:Empty").level, checkOf(result, "provider-empty:Empty").title], ["info", "Empty has no model switched on"]);
    assert.equal(result.checks.some((item) => item.id.endsWith(":Off")), false);
  });
  await check("setup check: with no model to use it is Not ready", () => {
    const result = runCheck({ providers: [{ id: "b", label: "OpenRouter", enabled: true, key: "missing", models: [model("kimi")] }], claudeCodeModels: {}, claudeCode: { state: "missing" } });
    const models = checkOf(result, "models");
    assert.deepEqual([result.overall, models.level, models.title, models.action], ["not-ready", "fail", "No model can be used", "models"]);
  });
  await check("setup check: models that cannot read images are noted while no model describes images, and a chosen model that cannot is a problem", () => {
    const providers = [
      { id: "a", label: "Ollama", enabled: true, key: "not-needed", models: [model("qwen", { readsImages: false }), model("phi", { readsImages: false }), model("llava"), model("idle", { enabled: false })] },
      { id: "b", label: "OpenRouter", enabled: true, key: "saved", models: [model("kimi")] },
      { id: "c", label: "Off", enabled: false, key: "missing", models: [model("off-blind", { readsImages: false })] }
    ];
    const base = { providers, claudeCodeModels: {}, claudeCode: { state: "missing" } };
    const unset = runCheck(base);
    const note = checkOf(unset, "image-model");
    assert.deepEqual([unset.overall, note.group, note.level, note.title, note.action], ["ready", "Providers and models", "info", "Images sent to qwen and phi are left out", "models"]);
    assert.equal(note.detail, "qwen and phi cannot read images, and no model is chosen to describe them. Choose one under Describe images with on the Models page.");
    assert.equal(checkOf(runCheck({ ...base, imageModel: "llava" }), "image-model"), undefined, "a usable model that reads images needs no note");
    for (const chosen of ["idle", "gone", "qwen"]) {
      const result = runCheck({ ...base, imageModel: chosen });
      const item = checkOf(result, "image-model");
      assert.deepEqual([result.overall, item.level, item.title, item.action], ["partly", "warn", `${chosen} cannot describe images`, "models"], chosen);
    }
    assert.equal(checkOf(runCheck({ ...base, imageModel: "gone" }), "image-model").detail, "gone is missing, switched off, or its provider cannot be used, so images sent to qwen and phi are left out. Choose another model under Describe images with on the Models page.");
    assert.equal(checkOf(runCheck({ ...base, imageModel: "qwen" }), "image-model").detail, "qwen cannot read images itself, so images sent to qwen and phi are left out. Choose another model under Describe images with on the Models page.");
    // While every usable model reads images, the choice does not matter and nothing is said.
    assert.equal(checkOf(runCheck({ imageModel: "gone" }), "image-model"), undefined);
    assert.equal(checkOf(runCheck(), "image-model"), undefined);
  });
  await check("setup check: models that cannot search the web are noted while no model searches for them, and a chosen model that cannot search is a problem", () => {
    const providers = [
      { id: "a", label: "Ollama", enabled: true, key: "not-needed", apiFormat: "openai", models: [model("qwen"), model("phi"), model("idle", { enabled: false })] },
      { id: "b", label: "OpenRouter", enabled: true, key: "saved", apiFormat: "openai", canSearch: true, models: [model("kimi")] },
      { id: "c", label: "Z.AI", enabled: true, key: "saved", apiFormat: "anthropic", models: [model("glm")] },
      { id: "d", label: "Off", enabled: false, key: "saved", apiFormat: "openai", canSearch: true, models: [model("off-search")] }
    ];
    const base = { providers, claudeCodeModels: {}, claudeCode: { state: "missing" } };
    const unset = runCheck(base);
    const note = checkOf(unset, "web-search");
    assert.deepEqual([unset.overall, note.group, note.level, note.title, note.action], ["ready", "Providers and models", "info", "Web searches asked of qwen and phi are not done", "models"]);
    assert.equal(note.detail, "qwen and phi cannot search the web, and no model is chosen to search for them. Choose one under Search the web with on the Models page.");
    assert.equal(checkOf(runCheck({ ...base, searchModel: "kimi" }), "web-search"), undefined, "a usable model that can search needs no note");
    for (const chosen of ["idle", "gone", "off-search", "qwen", "glm"]) {
      const result = runCheck({ ...base, searchModel: chosen });
      const item = checkOf(result, "web-search");
      assert.deepEqual([result.overall, item.level, item.title, item.action], ["partly", "warn", `${chosen} cannot search the web`, "models"], chosen);
    }
    assert.equal(checkOf(runCheck({ ...base, searchModel: "gone" }), "web-search").detail, "gone is missing, switched off, or its provider cannot be used, so no web search is done. Choose another model under Search the web with on the Models page.");
    assert.equal(checkOf(runCheck({ ...base, searchModel: "qwen" }), "web-search").detail, "qwen's provider cannot search the web, so no web search is done. Choose another model under Search the web with on the Models page.");
    // Models that search by themselves, and Anthropic-format models that get their searches as they are, need no model to search for them.
    assert.equal(checkOf(runCheck({ ...base, providers: providers.slice(1) }), "web-search"), undefined);
    // Many names make a long title, so it counts them; the detail still names each.
    const many = checkOf(runCheck({ ...base, providers: [{ id: "m", label: "LM Studio", enabled: true, key: "not-needed", apiFormat: "openai", models: ["a", "b", "c", "d"].map((alias) => model(alias)) }] }), "web-search");
    assert.deepEqual([many.title, many.detail], ["Web searches asked of 4 models are not done", "a, b, c and d cannot search the web, and no model is chosen to search for them. Choose one under Search the web with on the Models page."]);
  });
  await check("setup check: a model set aside after failing is a problem, says until when, and what Use again does", () => {
    const until = new Date(2026, 11, 15, 21, 40).getTime();
    const result = runCheck({ searchModel: "kimi", setAside: [
      { profileId: "a", alias: "phi", until, failures: 1, error: "Ollama: overloaded" },
      { profileId: "b", alias: "kimi", until, failures: 2, error: "OpenRouter: The provider did not answer in time." }] });
    assert.deepEqual([result.overall, problems(result)], ["partly", ["warn set-aside:a:phi", "warn set-aside:b:kimi"]]);
    const phi = checkOf(result, "set-aside:a:phi");
    assert.deepEqual([phi.group, phi.title, phi.action], ["Providers and models", "phi is set aside", "models"]);
    assert.equal(phi.detail, "It failed: Ollama: overloaded. Until 2026-12-15 21:40, its fallbacks are tried before it. Choose Use again on the Models page to try it first now.");
    assert.equal(checkOf(result, "set-aside:b:kimi").detail, "It failed: OpenRouter: The provider did not answer in time. It has no fallback, so it is still tried, with one attempt until it answers. Choose Use again on the Models page to give it its retries again.");
    assert.equal(runCheck({ searchModel: "kimi", setAside: [] }).overall, "ready");
  });
  await check("setup check: a fallback that cannot be used is named, and so is each one", () => {
    const providers = [
      { id: "a", label: "Ollama", enabled: true, key: "not-needed", models: [model("qwen", { fallbacks: ["phi", "kimi", "gone", "deep"] }), model("phi", { enabled: false }), model("deep"), model("idle", { enabled: false, fallbacks: ["gone"] })] },
      { id: "b", label: "OpenRouter", enabled: true, key: "missing", models: [model("kimi", { fallbacks: ["gone"] })] }
    ];
    const result = runCheck({ providers, claudeCodeModels: {}, claudeCode: { state: "missing" } });
    assert.deepEqual(problems(result).filter((item) => item.includes("fallback")), ["warn fallback:qwen:phi", "warn fallback:qwen:kimi", "warn fallback:qwen:gone"]);
    const fallback = checkOf(result, "fallback:qwen:gone");
    assert.deepEqual([fallback.title, fallback.detail, fallback.action], ["qwen's fallback gone cannot be used", "gone is missing, switched off, or its provider cannot be used, so it is skipped when qwen fails.", "models"]);
  });
  await check("setup check: Claude Code with an old gateway key is Not ready, and another gateway or no connection is only a note", () => {
    const old = runCheck({ claudeCode: { state: "read", baseUrl: BASE, tokenMatches: false, jobs: { main: "kimi", haiku: "qwen" }, allSubagents: false } });
    const code = checkOf(old, "claude-code");
    assert.deepEqual([old.overall, code.level, code.title, code.action], ["not-ready", "fail", "Claude Code has an old gateway key", "code"]);
    assert.match(code.detail, /^The gateway refuses its requests\. Choose Configure CLI and IDE/);
    const other = checkOf(runCheck({ claudeCode: { state: "read", baseUrl: "http://127.0.0.1:3456", jobs: {}, allSubagents: false } }), "claude-code");
    assert.deepEqual([other.level, other.title, other.detail], ["info", "Claude Code uses another gateway", "Its settings file sends requests to http://127.0.0.1:3456, not to Model Bridge."]);
    for (const claudeCode of [{ state: "missing" }, { state: "read", jobs: {}, allSubagents: false }]) {
      const result = runCheck({ claudeCode });
      assert.deepEqual([result.overall, checkOf(result, "claude-code").level, checkOf(result, "claude-code").title], ["ready", "info", "Claude Code is not connected"]);
    }
  });
  await check("setup check: a model chosen for a Claude Code job that cannot be used is a problem, connected or not", () => {
    for (const claudeCode of [{ state: "missing" }, { state: "read", baseUrl: BASE, tokenMatches: true, jobs: { main: "gone", subagents: "kimi", haiku: "qwen", fable: "phi" }, allSubagents: true }]) {
      const providers = [{ id: "a", label: "Ollama", enabled: true, key: "not-needed", models: [model("qwen"), model("phi", { enabled: false })] }, { id: "b", label: "OpenRouter", enabled: true, key: "missing", models: [model("kimi")] }];
      const result = runCheck({ providers, claudeCodeModels: { main: "gone", subagents: "kimi", allSubagents: true, haiku: "qwen", fable: "phi" }, claudeCode });
      assert.deepEqual(problems(result).filter((item) => item.startsWith("warn job")), ["warn job:main", "warn job:subagents", "warn job:fable"]);
      const main = checkOf(result, "job:main");
      assert.deepEqual([main.title, main.detail, main.action], ["The model for New sessions cannot be used", "gone is missing, switched off, or its provider cannot be used. Claude Code's requests for it fail.", "code"]);
      assert.equal(checkOf(result, "job:fable").title, "The model for fable cannot be used");
    }
  });
  await check("setup check: while Claude Code is connected, a job whose model in its settings file differs is a problem", () => {
    const result = runCheck({ claudeCodeModels: { main: "kimi", haiku: "qwen", opus: "phi" }, claudeCode: { state: "read", baseUrl: BASE, tokenMatches: true, jobs: { main: "their-model", haiku: "qwen" }, allSubagents: false } });
    assert.deepEqual(problems(result), ["warn job-file:main", "warn job-file:opus"]);
    assert.deepEqual([checkOf(result, "job-file:main").title, checkOf(result, "job-file:main").detail], ["Claude Code's settings file has another model for New sessions", "Model Bridge has kimi; the file has their-model. Choose Configure CLI and IDE on the Claude Code page to write it again."]);
    assert.match(checkOf(result, "job-file:opus").detail, /^Model Bridge has phi; the file has none\./);
    // A file that points elsewhere is not Model Bridge's to compare.
    assert.deepEqual(problems(runCheck({ claudeCodeModels: { main: "kimi" }, claudeCode: { state: "read", baseUrl: "http://127.0.0.1:3456", jobs: { main: "other" }, allSubagents: false } })), []);
  });
  await check("setup check: a Claude Code settings file that cannot be read is a problem, with where and why", () => {
    const result = runCheck({ claudeCode: { state: "unreadable", error: "It is not valid JSON." } });
    const code = checkOf(result, "claude-code");
    assert.deepEqual([result.overall, code.level, code.title, code.action], ["partly", "warn", "Claude Code's settings file cannot be read", "code"]);
    assert.equal(code.detail, `${path.join(os.homedir(), ".claude", "settings.json")}: It is not valid JSON. Model Bridge does not change the file until it is fixed.`);
  });
  await check("setup check: requests for a model no route answers are counted by the ID asked for, most asked first", () => {
    const unrouted = (id, extra = {}) => logged(id, "", { notRouted: true, status: 404, attempts: 0, upstreamModel: "", ...extra });
    const logs = [unrouted("claude-opus-5-5"), unrouted("claude-haiku-5-5", { client: "claude-code" }), logged("qwen", "Ollama"), unrouted("claude-haiku-5-5"), unrouted("claude-haiku-5-5")];
    const result = runCheck({ logs });
    const item = checkOf(result, "not-routed");
    assert.deepEqual([result.overall, item.level, item.title, item.action], ["partly", "warn", "4 requests asked for a model no route answers", "code"]);
    assert.equal(item.detail, "Asked for: claude-haiku-5-5 (3), claude-opus-5-5 (1). If Claude Code asked, choose a model for that job on the Claude Code page; otherwise add a model with that alias.");
    assert.equal(checkOf(result, "recent-ok"), undefined);
    const many = runCheck({ logs: ["a", "b", "c", "d", "e", "f", "g"].map((id) => unrouted(`model-${id}`)) });
    assert.match(checkOf(many, "not-routed").detail, /^Asked for: model-a \(1\), model-b \(1\), model-c \(1\), model-d \(1\), model-e \(1\) and 2 more\./);
  });
  await check("setup check: a provider whose latest request failed is named; one that answered since, a refusal before sending and a closed request are not", () => {
    const failedAt = minutesAgo(2);
    const logs = [
      logged("kimi", "OpenRouter", { status: 400, attempts: 0, error: "prompt is too long" }),
      logged("kimi", "OpenRouter", { status: 401, error: "OpenRouter: invalid key", time: failedAt }),
      logged("qwen", "Ollama", { status: 499, error: "The client closed the request." }),
      logged("qwen", "Ollama"),
      logged("qwen", "Ollama", { status: 502, error: "Ollama: The provider could not be reached." })
    ];
    const result = runCheck({ logs });
    assert.deepEqual(problems(result), ["warn provider-failing:OpenRouter"]);
    const failing = checkOf(result, "provider-failing:OpenRouter");
    assert.deepEqual([failing.title, failing.detail, failing.action], ["The latest request to OpenRouter failed", `kimi, ${stamp(failedAt)}: HTTP 401. OpenRouter: invalid key`, "requests"]);
    const empty = runCheck({ logs: [] });
    assert.deepEqual([empty.overall, checkOf(empty, "no-requests").level, checkOf(empty, "no-requests").title], ["ready", "info", "No requests yet"]);
  });
  await check("setup check: the Claude Desktop note gives the time of the latest request from a client other than Claude Code", () => {
    const at = minutesAgo(5);
    const result = runCheck({ logs: [logged("kimi", "OpenRouter", { client: "claude-code" }), logged("qwen", "Ollama", { time: at }), logged("qwen", "Ollama", { time: minutesAgo(9) })] });
    const desktop = checkOf(result, "desktop");
    assert.deepEqual([desktop.level, desktop.title, desktop.action], ["info", "Claude Desktop's settings are not checked", "desktop"]);
    assert.equal(desktop.detail, `Model Bridge cannot read them. The latest request from a client other than Claude Code CLI or IDE, such as Claude Desktop, arrived at ${stamp(at)}.`);
    assert.match(checkOf(runCheck({ logs: [logged("kimi", "OpenRouter", { client: "claude-code" })] }), "desktop").detail, /no request from a client other than Claude Code CLI or IDE, such as Claude Desktop, has arrived since it opened\./);
  });
  await check("setup check: keys and the home folder are replaced in every check, and the report lists each check with its result", () => {
    const { runSetupCheck, redactChecks, setupReport } = setupCheck();
    const home = os.homedir();
    const raw = runSetupCheck(setupInput({
      claudeCode: { state: "unreadable", error: "Bad file" },
      logs: [logged("kimi", "OpenRouter", { status: 401, error: "Incorrect API key provided: sk-live-123456 for gw-secret-token" })]
    }));
    const checks = redactChecks(raw.checks, { secrets: ["sk-live-123456", "gw-secret-token", ""], home });
    const text = JSON.stringify(checks);
    assert.deepEqual([text.includes("sk-live-123456"), text.includes("gw-secret-token"), text.includes(home)], [false, false, false]);
    assert.match(checkOf({ checks }, "provider-failing:OpenRouter").detail, /Incorrect API key provided: \[redacted\] for \[redacted\]$/);
    assert.equal(checkOf({ checks }, "claude-code").detail, `${path.join("~", ".claude", "settings.json")}: Bad file. Model Bridge does not change the file until it is fixed.`);
    // A key that holds another one is replaced whole, whatever order they come in, and an empty home folder changes nothing.
    const nested = redactChecks([{ id: "x", group: "Gateway", level: "info", title: "Key", detail: "Sent sk-live-123456 to it." }], { secrets: ["sk-live", "sk-live-123456"], home: "" });
    assert.deepEqual([nested[0].title, nested[0].detail], ["Key", "Sent [redacted] to it."]);
    const report = setupReport({ overall: raw.overall, checks }, { version: "9.9.9", platform: "win32 x64", time: new Date("2026-12-13T10:05:00") });
    const lines = report.split("\n");
    assert.deepEqual(lines.slice(0, 6), ["Model Bridge setup check", "Version: 9.9.9", "System: win32 x64", "Checked: 2026-12-13 10:05", "Result: Partly ready", ""]);
    assert.ok(lines.includes("Gateway"));
    assert.ok(lines.includes("- OK: The gateway is running. http://127.0.0.1:4317 answers, with 3 models."));
    assert.ok(lines.includes(`- Problem: Claude Code's settings file cannot be read. ${path.join("~", ".claude", "settings.json")}: Bad file. Model Bridge does not change the file until it is fixed.`));
    assert.ok(lines.some((line) => line.startsWith("- Note: Claude Desktop's settings are not checked.")));
    assert.match(setupReport({ overall: "not-ready", checks: [] }, { version: "1", platform: "linux x64", time: new Date() }), /Result: Not ready/);
  });
  // ---------- usage history file ----------
  const usage = () => require(path.join(__dirname, "..", "dist", "usage.js"));
  const history = (name, options) => new (usage().UsageHistory)(path.join(sandbox, `${name}.json`), options);
  const savedRows = (name) => JSON.parse(fs.readFileSync(path.join(sandbox, `${name}.json`), "utf8")).rows;
  const at = (daysAgo) => { const date = new Date(); date.setDate(date.getDate() - daysAgo); date.setHours(12, 0, 0, 0); return date.toISOString(); };
  const day = (daysAgo) => { const date = new Date(at(daysAgo)); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
  const served = (extra = {}) => ({ id: "r", time: at(0), model: "kimi", provider: "OpenRouter", upstreamModel: "moonshotai/kimi-k2", format: "openai", stream: true, status: 200, durationMs: 900, inputTokens: 1000, outputTokens: 200, cacheReadTokens: 5000, cacheWriteTokens: 0, attempts: 1, ...extra });
  const failedRequest = (status) => served({ status, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 });

  await check("usage: requests for one model on one day add up", async () => {
    const totals = history("sum");
    totals.record(served({ cost: 0.01 }));
    totals.record(served({ cost: 0.02, inputTokens: 500, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 40 }));
    const rows = totals.rows();
    assert.equal(rows.length, 1);
    assert.deepEqual({ ...rows[0], cost: rows[0].cost.toFixed(4) }, { day: day(0), provider: "OpenRouter", model: "kimi", requests: 2, errors: 0, inputTokens: 1500, cacheReadTokens: 5000, cacheWriteTokens: 40, outputTokens: 300, cost: "0.0300" });
  });
  await check("usage: a failed request counts as an error, a request the client stopped does not", async () => {
    const totals = history("errors");
    totals.record(served()); totals.record(failedRequest(429)); totals.record(failedRequest(499));
    assert.deepEqual([totals.rows()[0].requests, totals.rows()[0].errors], [3, 1]);
  });
  await check("usage: a request no model answered is not counted for any model", async () => {
    const totals = history("not-routed");
    const { format, ...rest } = failedRequest(404);
    totals.record({ ...rest, model: "claude-haiku-5-5", provider: "", upstreamModel: "", notRouted: true });
    assert.deepEqual(totals.rows(), []);
  });
  await check("usage: days and models are kept apart, and a model without prices has no cost", async () => {
    const totals = history("apart");
    totals.record(served()); totals.record(served({ time: at(1) })); totals.record(served({ model: "glm" }));
    assert.deepEqual(totals.rows().map((row) => [row.day, row.model, row.requests, "cost" in row]), [[day(1), "kimi", 1, false], [day(0), "glm", 1, false], [day(0), "kimi", 1, false]]);
  });
  await check("usage: totals are written to disk and read back after a restart", async () => {
    const first = history("restart");
    first.record(served({ cost: 0.5 })); first.flush();
    const second = history("restart");
    assert.deepEqual(second.rows(), first.rows());
    second.record(served({ cost: 0.25 }));
    assert.deepEqual([second.rows()[0].requests, second.rows()[0].cost], [2, 0.75]);
    assert.deepEqual(fs.readdirSync(sandbox).filter((name) => name.startsWith("restart")), ["restart.json"]);
  });
  await check("usage: nothing is written until there is something new to save", async () => {
    history("idle").flush();
    assert.equal(fs.existsSync(path.join(sandbox, "idle.json")), false);
  });
  await check("usage: days older than the limit are dropped", async () => {
    const totals = history("old", { keepDays: 30 });
    totals.record(served({ time: at(31) })); totals.record(served({ time: at(29) })); totals.flush();
    assert.deepEqual(savedRows("old").map((row) => row.day), [day(29)]);
    assert.deepEqual(history("old", { keepDays: 30 }).rows().map((row) => row.day), [day(29)]);
  });
  await check("usage: a damaged file starts an empty history and is replaced on the next save", async () => {
    fs.writeFileSync(path.join(sandbox, "damaged.json"), "{ not json");
    const totals = history("damaged");
    assert.deepEqual(totals.rows(), []);
    totals.record(served()); totals.flush();
    assert.equal(savedRows("damaged").length, 1);
  });
  await check("usage: rows that are not valid are skipped when the file is read", async () => {
    const good = { day: day(1), provider: "OpenRouter", model: "kimi", requests: 2, errors: 0, inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };
    fs.writeFileSync(path.join(sandbox, "mixed.json"), JSON.stringify({ version: 1, rows: [{ ...good, requests: "many" }, { ...good, day: "yesterday" }, { ...good, outputTokens: -5 }, null, good] }));
    assert.deepEqual(history("mixed").rows(), [good]);
  });
  await check("usage: clearing empties the history on disk too", async () => {
    const totals = history("clear");
    totals.record(served()); totals.flush();
    assert.equal(savedRows("clear").length, 1);
    totals.clear();
    assert.deepEqual(totals.rows(), []);
    assert.deepEqual(savedRows("clear"), []);
  });
  await check("usage: what each Claude Code session cost is added up, kept over a restart, and cleared with the history", async () => {
    const first = history("sessions");
    first.record(served({ session: "s1", cost: 0.5 })); first.record(served({ session: "s1", model: "glm", cost: 0.25 })); first.record(served({ session: "s2" })); first.record(served({ cost: 9 }));
    assert.equal(first.session("s3"), undefined);
    first.flush();
    const second = history("sessions");
    for (const totals of [first, second]) assert.deepEqual([totals.session("s1").cost, totals.session("s1").unpriced, totals.session("s2").cost, totals.session("s2").unpriced], [0.75, false, undefined, true]);
    second.record(served({ session: "s1", cost: 0.25 }));
    assert.equal(second.session("s1").cost, 1);
    // A request that failed or that the client stopped used no tokens, so it does not make the cost uncertain.
    second.record({ ...failedRequest(429), session: "s1" });
    assert.equal(second.session("s1").unpriced, false);
    second.clear();
    assert.deepEqual([second.session("s1"), history("sessions").session("s1")], [undefined, undefined]);
  });
  await check("usage: only the 200 sessions used last are kept", async () => {
    const totals = history("many-sessions");
    for (let n = 0; n < 200; n++) totals.record(served({ session: `s${n}`, cost: 1 }));
    totals.record(served({ session: "s0", cost: 1 })); totals.record(served({ session: "new", cost: 1 }));
    totals.flush();
    for (const kept of [totals, history("many-sessions")]) assert.deepEqual([kept.session("s0")?.cost, kept.session("s1"), kept.session("s2")?.cost, kept.session("new")?.cost], [2, undefined, 1, 1]);
  });
  await check("usage: sessions that are not valid are skipped when the file is read", async () => {
    fs.writeFileSync(path.join(sandbox, "bad-sessions.json"), JSON.stringify({ version: 1, rows: [], sessions: [null, { id: 7, cost: 1 }, { id: "minus", cost: -1 }, { id: "text", cost: "1" }, { id: "good", cost: 1 }] }));
    const totals = history("bad-sessions");
    assert.deepEqual(["7", "minus", "text", "good"].map((id) => totals.session(id)?.cost), [undefined, undefined, undefined, 1]);
    fs.writeFileSync(path.join(sandbox, "old-sessions.json"), JSON.stringify({ version: 1, rows: [], sessions: "none" }));
    assert.deepEqual(history("old-sessions").rows(), []);
  });
  await check("usage: cached input uses its own price when set, the input price otherwise", async () => {
    const tokens = { inputTokens: 1_000_000, cacheWriteTokens: 0, cacheReadTokens: 2_000_000, outputTokens: 500_000 };
    assert.equal(usage().requestCost({ inputPrice: 3, outputPrice: 15, cachedInputPrice: 0.3 }, tokens).toFixed(6), "11.100000");
    assert.equal(usage().requestCost({ inputPrice: 3, outputPrice: 15 }, tokens).toFixed(6), "16.500000");
  });
  await check("usage: no prices means no cost, and a price of zero means a cost of zero", async () => {
    const tokens = { inputTokens: 1000, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 1000 };
    assert.equal(usage().requestCost({}, tokens), undefined);
    assert.equal(usage().requestCost({ inputPrice: 0, outputPrice: 0 }, tokens), 0);
  });
  fs.rmSync(sandbox, { recursive: true, force: true });

  // ---------- provider list file ----------
  const lists = () => require(path.join(__dirname, "..", "dist", "provider-list.js"));
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const listed = (alias, extra = {}) => ({ desktopModelId: alias, upstreamModelId: `vendor/${alias}`, behavesAs: "claude-sonnet-5", enabled: true, ...extra });
  const CIPHERTEXT = "Q0lQSEVSVEVYVA==";
  const savedList = [
    { id: uuid(1), providerId: "openrouter", label: "OpenRouter", apiFormat: "openai", auth: "bearer", upstreamBaseUrl: "https://openrouter.ai/api/v1", enabled: true,
      headers: { "X-Title": "Model Bridge" }, timeoutSec: 120, maxRetries: 1, secretCiphertext: CIPHERTEXT,
      models: [listed("kimi-k2", { displayName: "Kimi K2", maxEffort: "high", supports1m: true, fallbacks: ["qwen"], inputPrice: 0.6, outputPrice: 2.5, cachedInputPrice: 0.15, maxOutputTokens: 16384, contextWindow: 262144 }), listed("glm", { enabled: false })] },
    { id: uuid(2), providerId: "ollama", label: "Ollama", apiFormat: "openai", auth: "none", upstreamBaseUrl: "http://127.0.0.1:11434/v1", enabled: false, models: [listed("qwen")] }
  ];
  const exported = (profiles = savedList) => lists().buildProviderList(profiles, new Date("2026-12-12T08:00:00Z"));
  const readList = (value) => lists().readProviderList(typeof value === "string" ? value : JSON.stringify(value));
  const refused = (value, pattern) => assert.throws(() => readList(value), (error) => { assert.match(error.message, pattern); return true; });
  const plan = (existing, incoming, newId = () => { throw new Error("no new id is needed here"); }) => lists().planImport(existing, incoming, newId);

  await check("providers: the exported list holds every provider and model setting, and no key", () => {
    const { file, headersLeftOut } = exported();
    assert.deepEqual([file.format, file.version, file.exportedAt, headersLeftOut], ["model-bridge-providers", 1, "2026-12-12T08:00:00.000Z", 0]);
    const { secretCiphertext, ...openRouter } = savedList[0];
    assert.deepEqual(file.providers, [openRouter, savedList[1]]);
    assert.equal(/secret|Q0lQSEVSVEVYVA/i.test(JSON.stringify(file)), false);
  });
  await check("providers: an extra header that looks like a credential is left out of the export and counted", () => {
    const { file, headersLeftOut } = exported([
      { ...savedList[1], headers: { "X-Title": "Mine", Authorization: "Bearer sk-live-1", "X-Api-Key": "sk-live-2", Cookie: "id=sk-live-3", "X-Auth-Token": "sk-live-4" } },
      { ...savedList[0], headers: { "api-key": "sk-live-5" } }
    ]);
    assert.equal(headersLeftOut, 5);
    assert.deepEqual(file.providers[0].headers, { "X-Title": "Mine" });
    assert.equal("headers" in file.providers[1], false);
    assert.equal(JSON.stringify(file).includes("sk-live"), false);
  });
  await check("providers: an exported list reads back as the same providers", () => {
    const { file } = exported();
    assert.deepEqual(readList(JSON.stringify(file, null, 2)), file.providers);
    assert.deepEqual(readList(`\uFEFF${JSON.stringify(file)}`), file.providers, "a byte order mark added by a text editor is skipped");
  });
  await check("providers: a file that is not a provider list is refused, and the reason is said", () => {
    const { file } = exported();
    refused("{ not json", /not a Model Bridge provider list/);
    refused([file], /not a Model Bridge provider list/);
    refused({ ...file, format: "something-else" }, /not a Model Bridge provider list/);
    refused({ ...file, providers: {} }, /not a Model Bridge provider list/);
    refused({ inferenceProvider: "gateway", inferenceGatewayApiKey: "x", inferenceModels: [] }, /Claude Desktop configuration/);
    refused({ ...file, version: 2 }, /newer version of Model Bridge/);
    refused({ ...file, providers: [] }, /no providers in this file/);
    refused({ ...file, providers: Array.from({ length: 201 }, (_, i) => ({ ...file.providers[1], label: `P${i}`, models: [] })) }, /at most 200 providers/);
  });
  await check("providers: a provider in the file that breaks a rule is refused by its place and name", () => {
    const { file } = exported();
    const broken = (patch, pattern) => refused({ ...file, providers: [file.providers[1], { ...file.providers[0], ...patch }] }, pattern);
    broken({ upstreamBaseUrl: "http://example.com/v1" }, /^Provider 2 \(OpenRouter\): Remote providers must use HTTPS/);
    broken({ apiFormat: "soap" }, /^Provider 2 \(OpenRouter\): Choose a supported provider API format/);
    broken({ auth: "basic" }, /^Provider 2 \(OpenRouter\): Choose a supported provider authentication method/);
    broken({ label: " " }, /^Provider 2: Provider name is required/);
    broken({ headers: { Host: "evil.example" } }, /^Provider 2 \(OpenRouter\): The header "Host" is managed by the gateway/);
    broken({ timeoutSec: 1 }, /^Provider 2 \(OpenRouter\): Timeout must be a whole number/);
    broken({ models: [listed("a b")] }, /^Provider 2 \(OpenRouter\): Desktop aliases can use/);
    broken({ models: [listed("same"), listed("SAME")] }, /^Provider 2 \(OpenRouter\): Desktop model aliases must be unique within a provider/);
    refused({ ...file, providers: [file.providers[0], "OpenRouter"] }, /^Provider 2: /);
    // The name and the address are shown in the question asked before importing, so neither may break out of its line or hide what follows.
    const joined = "کتاب‌ها 👨‍💻";
    assert.equal(readList({ ...file, providers: [{ ...file.providers[1], label: joined }] })[0].label, joined, "joiners inside a name are kept");
    for (const label of ["Safe\n\nhttps://safe.example", "Safe \u202E", "Sa\u2028fe", "x".repeat(101)]) broken({ label }, /: Provider name must be a single line of at most 100 characters\.$/);
    for (const upstreamBaseUrl of ["https://safe.example/v1\n.evil.example", "https://safe.example/v1 x", "https://safe.example/\u202Ev1", `https://safe.example/${"v".repeat(2000)}`]) broken({ upstreamBaseUrl }, /: Provider API URL must be a single line without spaces, at most 2000 characters\.$/);
  });
  await check("providers: a model's output limit and context window are whole numbers of tokens within a range, or left empty", () => {
    const parsed = (extra) => lists().parseModels([listed("m", extra)])[0];
    // The model editor sends what was typed, so text is accepted and an empty field means no limit.
    assert.deepEqual(parsed({ maxOutputTokens: "8192", contextWindow: "32768" }), listed("m", { maxOutputTokens: 8192, contextWindow: 32768 }));
    assert.deepEqual(parsed({ maxOutputTokens: "", contextWindow: "" }), listed("m"));
    assert.deepEqual(parsed({ maxOutputTokens: 256, contextWindow: 1024 }), listed("m", { maxOutputTokens: 256, contextWindow: 1024 }));
    // "8" or "32" typed for 8K or 32K would cut every answer short, so it is refused.
    for (const maxOutputTokens of [8, 255, 1000001, 4096.5, "lots"]) assert.throws(() => parsed({ maxOutputTokens }), /^Error: Output token limit must be a whole number between 256 and 1000000\.$/);
    for (const contextWindow of [32, 1023, 10000001, 0.5, "big"]) assert.throws(() => parsed({ contextWindow }), /^Error: Context window must be a whole number between 1024 and 10000000\.$/);
  });
  await check("providers: a model that cannot read images is saved, exported and imported as such", () => {
    const parsed = (extra) => lists().parseModels([listed("m", extra)])[0];
    assert.deepEqual(parsed({ readsImages: false }), listed("m", { readsImages: false }));
    assert.deepEqual([parsed({ readsImages: true }), parsed({ readsImages: "no" })], [listed("m"), listed("m")], "a model reads images unless it is switched off");
    const { file } = exported([{ ...savedList[1], models: [listed("qwen", { readsImages: false }), listed("llava")] }]);
    assert.deepEqual(readList(file)[0].models, [listed("qwen", { readsImages: false }), listed("llava")]);
  });
  await check("providers: a key or an odd id written into the file is not taken over", () => {
    const { file } = exported();
    const [provider] = readList({ ...file, providers: [{ ...file.providers[0], secretCiphertext: CIPHERTEXT, secret: "sk-live", hasKey: true }] });
    assert.deepEqual(provider, file.providers[0]);
    assert.equal(readList({ ...file, providers: [{ ...file.providers[0], id: "../../profiles" }] })[0].id, "");
    const { id, ...withoutId } = file.providers[0];
    assert.equal(readList({ ...file, providers: [withoutId] })[0].id, "");
  });
  await check("providers: importing into an empty list adds every provider with its id and says which need a key", () => {
    const { file } = exported();
    const result = plan([], file.providers);
    assert.deepEqual(result.profiles, file.providers);
    assert.deepEqual(result.added, [
      { label: "OpenRouter", upstreamBaseUrl: "https://openrouter.ai/api/v1", models: 2, needsKey: true },
      { label: "Ollama", upstreamBaseUrl: "http://127.0.0.1:11434/v1", models: 1, needsKey: false }
    ]);
    assert.deepEqual([result.extended, result.skipped], [[], []]);
  });
  await check("providers: importing adds only what is missing and changes nothing that is there", () => {
    const { file } = exported();
    const mine = [{ ...savedList[0], label: "My OpenRouter", upstreamBaseUrl: "https://openrouter.ai/api/v1/chat/completions", enabled: false, models: [{ ...savedList[0].models[0], displayName: "Renamed here" }] }];
    const result = plan(mine, file.providers);
    assert.deepEqual(result.profiles, [{ ...mine[0], models: [mine[0].models[0], savedList[0].models[1]] }, file.providers[1]]);
    assert.equal(result.profiles[0].secretCiphertext, CIPHERTEXT);
    assert.deepEqual([result.added.map((item) => item.label), result.extended, result.skipped], [["Ollama"], [{ label: "My OpenRouter", models: 1 }], []]);
    assert.equal(mine[0].models.length, 1, "the list that was passed in must stay as it was");
  });
  await check("providers: a provider with the same name and address is the same provider, whatever its id", () => {
    const { file } = exported();
    const result = plan(savedList, [{ ...file.providers[1], id: uuid(9), label: "ollama", models: [listed("qwen"), listed("llava")] }]);
    assert.deepEqual([result.profiles.length, result.added, result.extended], [2, [], [{ label: "Ollama", models: 1 }]]);
    assert.deepEqual(result.profiles[1].models.map((item) => item.desktopModelId), ["qwen", "llava"]);
    assert.equal(result.profiles[1].id, uuid(2));
  });
  await check("providers: a model whose alias another provider already uses is left out and reported", () => {
    const { file } = exported();
    const local = (id, label, port, models) => ({ ...file.providers[1], id, label, upstreamBaseUrl: `http://127.0.0.1:${port}/v1`, models });
    const result = plan(savedList, [local(uuid(5), "LM Studio", 1234, [listed("Kimi-K2"), listed("phi")]), local(uuid(6), "Jan", 1337, [listed("PHI")])]);
    assert.deepEqual(result.profiles.slice(2).map((item) => item.models.map((route) => route.desktopModelId)), [["phi"], []]);
    assert.deepEqual(result.skipped, [{ alias: "Kimi-K2", provider: "LM Studio", usedBy: "OpenRouter" }, { alias: "PHI", provider: "Jan", usedBy: "LM Studio" }]);
    assert.deepEqual(result.added.map((item) => [item.label, item.models]), [["LM Studio", 1], ["Jan", 0]]);
  });
  await check("providers: a provider that arrives without a usable id gets a new one", () => {
    const { file } = exported();
    const result = plan(savedList, [{ ...file.providers[1], id: "", label: "Elsewhere", upstreamBaseUrl: "http://127.0.0.1:9/v1", models: [] }], () => uuid(77));
    assert.deepEqual(result.profiles.map((item) => item.id), [uuid(1), uuid(2), uuid(77)]);
  });
  await check("providers: a provider keeps at most 100 models", () => {
    const full = [{ ...savedList[1], models: Array.from({ length: 99 }, (_, i) => listed(`m${i}`)) }];
    const result = plan(full, [{ ...savedList[1], models: [listed("x1"), listed("x2"), listed("x3")] }]);
    assert.equal(result.profiles[0].models.length, 100);
    assert.deepEqual(result.skipped, [{ alias: "x2", provider: "Ollama" }, { alias: "x3", provider: "Ollama" }]);
    assert.deepEqual(result.extended, [{ label: "Ollama", models: 1 }]);
  });
  await check("providers: importing the same list again adds nothing", () => {
    const { file } = exported();
    const first = plan([], file.providers);
    const again = plan(first.profiles, file.providers);
    assert.deepEqual([again.profiles, again.added, again.extended, again.skipped], [first.profiles, [], [], []]);
  });

  // ---------- update check ----------
  const update = () => require(path.join(__dirname, "..", "dist", "update.js"));
  const releasesPage = "https://github.com/vahapogut/claude-add-model/releases";
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const settle = async (done, what) => { for (let i = 0; i < 100; i++) { if (done()) return; await pause(50); } throw new Error(`Timed out waiting for ${what}.`); };
  const release = { status: 200, body: {}, delayMs: 0, hits: 0, requests: [] };
  const answer = (tag, url = `${releasesPage}/tag/${tag}`) => Object.assign(release, { status: 200, body: { tag_name: tag, html_url: url }, delayMs: 0 });
  const releases = http.createServer((req, res) => {
    release.hits++; release.requests.push({ method: req.method, headers: req.headers });
    const { status, body } = release;
    setTimeout(() => { if (res.socket.destroyed) return; res.writeHead(status, { "content-type": "application/json" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); }, release.delayMs);
  });
  await new Promise((resolve) => releases.listen(0, "127.0.0.1", resolve));
  const releaseApi = `http://127.0.0.1:${releases.address().port}/releases/latest`;
  const latest = (currentVersion, options = {}) => update().checkForUpdate({ currentVersion, url: releaseApi, ...options });
  const checker = (options = {}) => new (update().UpdateChecker)({ currentVersion: "0.2.1", url: releaseApi, enabled: () => true, ...options });

  await check("update: versions compare by number, and a pre-release comes before its release", async () => {
    const { compareVersions } = update();
    const order = (a, b) => Math.sign(compareVersions(a, b));
    assert.deepEqual([order("0.2.1", "0.3.0"), order("0.10.0", "0.9.9"), order("v1.0.0", "1.0.0"), order("1.0.0-beta.1", "1.0.0"), order("1.0.0-beta.10", "1.0.0-beta.2"), order("1.0.0", "1.0.0+build.5")], [-1, 1, 0, -1, 1, 0]);
    assert.throws(() => compareVersions("nightly", "1.0.0"));
  });
  await check("update: a newer release is reported with its version and its page", async () => {
    answer("v0.3.0");
    const status = await latest("0.2.1");
    assert.deepEqual([status.currentVersion, status.available, status.latestVersion, status.releaseUrl, status.error], ["0.2.1", true, "0.3.0", `${releasesPage}/tag/v0.3.0`, undefined]);
    assert.ok(Math.abs(Date.now() - Date.parse(status.checkedAt)) < 5000);
  });
  await check("update: the same release, or an older one, is not reported", async () => {
    answer("v0.2.1");
    const same = await latest("0.2.1");
    assert.deepEqual([same.available, same.latestVersion, same.error, (await latest("0.4.0")).available], [false, "0.2.1", undefined, false]);
  });
  await check("update: a link that is not the project's release page is replaced by that page", async () => {
    for (const url of ["https://example.com/download", `${releasesPage}/../../../evil/releases`, `${releasesPage}@example.com/`, "javascript:alert(1)", 42]) {
      answer("v0.3.0", url);
      const status = await latest("0.2.1");
      assert.deepEqual([status.available, status.releaseUrl], [true, releasesPage], String(url));
    }
  });
  await check("update: the request names the app only, not its version or this computer", async () => {
    answer("v0.3.0"); release.requests.length = 0;
    await latest("0.2.1");
    const [{ method, headers }] = release.requests;
    assert.deepEqual([method, headers["user-agent"], headers.accept, headers.authorization, headers.cookie], ["GET", "Model-Bridge", "application/vnd.github+json", undefined, undefined]);
    assert.equal(JSON.stringify(headers).includes("0.2.1"), false);
  });
  await check("update: a failed check says why and reports no update", async () => {
    const failure = async (status, body) => { Object.assign(release, { status, body, delayMs: 0 }); const result = await latest("0.2.1"); assert.equal(result.available, false); assert.ok(result.checkedAt); return result.error; };
    assert.match(await failure(404, { message: "Not Found" }), /No release/);
    assert.match(await failure(403, { message: "API rate limit exceeded" }), /limiting requests/);
    assert.match(await failure(429, {}), /limiting requests/);
    assert.match(await failure(500, {}), /status 500/);
    assert.match(await failure(200, "<html>not json</html>"), /could not be read/);
    assert.match(await failure(200, { tag_name: "nightly" }), /could not be read/);
    assert.match(await failure(200, []), /could not be read/);
    const gone = http.createServer();
    await new Promise((resolve) => gone.listen(0, "127.0.0.1", resolve));
    const closedPort = gone.address().port;
    await new Promise((resolve) => gone.close(resolve));
    const unreachable = await update().checkForUpdate({ currentVersion: "0.2.1", url: `http://127.0.0.1:${closedPort}/releases/latest` });
    assert.deepEqual([unreachable.available, unreachable.error], [false, "GitHub could not be reached."]);
  });
  await check("update: a server that does not answer is given up on", async () => {
    answer("v0.3.0"); release.delayMs = 1200;
    const started = Date.now();
    const status = await latest("0.2.1", { timeoutMs: 150 });
    release.delayMs = 0;
    assert.deepEqual([status.available, status.error], [false, "GitHub did not answer in time."]);
    assert.ok(Date.now() - started < 1000, "the check should stop at its time limit");
  });
  await check("update: with automatic checks off, nothing is asked until a manual check", async () => {
    answer("v0.3.0"); release.hits = 0;
    const changes = [];
    const updates = checker({ enabled: () => false, onChange: (status) => changes.push(status) });
    updates.start();
    await pause(200);
    assert.deepEqual([release.hits, updates.current().available, updates.current().checkedAt], [0, false, undefined]);
    const status = await updates.check();
    updates.stop();
    assert.deepEqual([release.hits, status.available, updates.current().latestVersion, changes.length], [1, true, "0.3.0", 1]);
  });
  await check("update: with automatic checks on, starting asks at once, then again on every interval until stopped", async () => {
    answer("v0.3.0"); release.hits = 0;
    const changes = [];
    const updates = checker({ intervalMs: 40, onChange: (status) => changes.push(status) });
    updates.start();
    await settle(() => changes.length >= 3, "three checks");
    updates.stop();
    assert.deepEqual([changes[0].available, changes[0].latestVersion], [true, "0.3.0"]);
    await pause(150);
    const hits = release.hits;
    await pause(200);
    assert.equal(release.hits, hits, "no request after stop()");
  });
  await check("update: checks asked for at the same time share one request", async () => {
    answer("v0.3.0"); release.delayMs = 120; release.hits = 0;
    const updates = checker({ enabled: () => false });
    const [first, second] = await Promise.all([updates.check(), updates.check()]);
    release.delayMs = 0;
    assert.deepEqual([release.hits, first.latestVersion, second.latestVersion], [1, "0.3.0", "0.3.0"]);
  });
  await check("update: a failed check keeps the newer version that was already found", async () => {
    answer("v0.3.0");
    const updates = checker({ enabled: () => false });
    await updates.check();
    Object.assign(release, { status: 500, body: {} });
    const status = await updates.check();
    assert.deepEqual([status.available, status.latestVersion, status.releaseUrl, /status 500/.test(status.error)], [true, "0.3.0", `${releasesPage}/tag/v0.3.0`, true]);
    answer("v0.3.0");
    assert.equal((await updates.check()).error, undefined);
  });

  // ---------- provider balance ----------
  const balance = () => require(path.join(__dirname, "..", "dist", "balance.js"));
  const BALANCE_KEY = "sk-balance-secret";
  const bank = { routes: {}, requests: [], delayMs: 0 };
  const bankServer = http.createServer((req, res) => {
    bank.requests.push({ method: req.method, url: req.url, headers: req.headers });
    const route = bank.routes[req.url] ?? { status: 404, body: { error: "not found" } };
    setTimeout(() => {
      if (res.socket.destroyed) return;
      res.writeHead(route.status ?? 200, { "content-type": "application/json", ...(route.headers ?? {}) });
      res.end(typeof route.body === "string" ? route.body : JSON.stringify(route.body));
    }, bank.delayMs);
  });
  await new Promise((resolve) => bankServer.listen(0, "127.0.0.1", resolve));
  const bankOrigin = `http://127.0.0.1:${bankServer.address().port}`;
  const ask = (source, routes, options = {}) => {
    bank.routes = routes; bank.requests.length = 0;
    return balance().checkBalance({ source, upstreamBaseUrl: `${bankOrigin}/v1/chat/completions`, secret: BALANCE_KEY, ...options });
  };
  const refusal = async (promise) => { try { await promise; } catch (error) { return error.message; } throw new Error("the check should have failed"); };
  const paths = () => bank.requests.map((request) => request.url);
  const deepseekBody = (infos, available = true) => ({ is_available: available, balance_infos: infos });
  const kimiBody = (available) => ({ code: 0, data: { available_balance: available, voucher_balance: 0, cash_balance: available }, scode: "0x0", status: true });

  await check("balance: OpenRouter, DeepSeek and Moonshot are recognised by preset, or by their address when added as a custom endpoint", () => {
    const { balanceSource } = balance();
    const cases = [
      ["openrouter", "https://openrouter.ai/api/v1/chat/completions", "openrouter"],
      ["deepseek", "https://api.deepseek.com/v1/chat/completions", "deepseek"],
      ["kimi", "https://api.moonshot.cn/v1/chat/completions", "kimi"],
      ["deepseek", "http://127.0.0.1:8080/v1/chat/completions", "deepseek"],
      ["custom", "https://api.deepseek.com/anthropic", "deepseek"],
      ["custom", "https://openrouter.ai/api/v1/chat/completions", "openrouter"],
      ["custom", "https://API.Moonshot.ai/v1/chat/completions", "kimi"],
      ["siliconflow", "https://api.siliconflow.com/v1/chat/completions", undefined],
      ["openai", "https://api.openai.com/v1/chat/completions", undefined],
      ["custom", "http://127.0.0.1:8080/v1/chat/completions", undefined],
      ["custom", "https://evil-openrouter.ai/api/v1/chat/completions", undefined],
      ["custom", "https://openrouter.ai.example.com/api/v1/chat/completions", undefined],
      ["custom", "not a url", undefined]
    ];
    for (const [providerId, url, expected] of cases) assert.equal(balanceSource(providerId, url), expected, `${providerId} ${url}`);
  });
  await check("balance: a provider's public profile says whether its balance can be checked", () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), "model-bridge-smoke-balance-"));
    try {
      const { publicProfile } = settingsStore(userData);
      const profile = (providerId, upstreamBaseUrl) => publicProfile({ id: "p", providerId, label: "P", apiFormat: "openai", models: [], upstreamBaseUrl, auth: "bearer", enabled: true, secretCiphertext: "c2VjcmV0" });
      assert.deepEqual([profile("deepseek", "https://api.deepseek.com/v1/chat/completions").checksBalance, profile("openai", "https://api.openai.com/v1/chat/completions").checksBalance], [true, false]);
      assert.equal("secretCiphertext" in profile("deepseek", "https://api.deepseek.com/v1/chat/completions"), false);
    } finally { fs.rmSync(userData, { recursive: true, force: true }); }
  });
  await check("balance: DeepSeek's balance is read in each currency it has, and the key goes to the provider's own address only", async () => {
    const result = await ask("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }, { currency: "USD", total_balance: 2.5, granted_balance: 0, topped_up_balance: 2.5 }]) } });
    assert.deepEqual([result.kind, result.amounts, result.empty], ["account", [{ amount: 110, currency: "CNY" }, { amount: 2.5, currency: "USD" }], false]);
    assert.ok(Math.abs(Date.now() - Date.parse(result.checkedAt)) < 5000);
    assert.equal(bank.requests.length, 1);
    const [{ method, url, headers }] = bank.requests;
    assert.deepEqual([method, url, headers.authorization, headers["x-api-key"], headers["x-goog-api-key"]], ["GET", "/user/balance", `Bearer ${BALANCE_KEY}`, undefined, undefined]);
  });
  await check("balance: DeepSeek says when the balance is not enough for requests", async () => {
    const result = await ask("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "USD", total_balance: "0.00" }], false) } });
    assert.deepEqual([result.amounts, result.empty], [[{ amount: 0, currency: "USD" }], true]);
    assert.equal((await ask("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "CNY", total_balance: "0.01" }], false) } })).empty, true, "DeepSeek's own word counts, even with a little money left");
    assert.equal((await ask("deepseek", { "/user/balance": { body: { balance_infos: [{ currency: "CNY", total_balance: "0.00" }] } } })).empty, true, "without its word, an amount of zero is not enough");
    assert.equal((await ask("deepseek", { "/user/balance": { body: { balance_infos: [{ currency: "CNY", total_balance: "3.00" }] } } })).empty, false);
  });
  await check("balance: Moonshot's balance is in US dollars on api.moonshot.ai and in yuan on api.moonshot.cn, and requests stop at zero", async () => {
    const routes = { "/v1/users/me/balance": { body: kimiBody(49.58894) } };
    const international = await ask("kimi", routes, { upstreamBaseUrl: "https://api.moonshot.ai/v1/chat/completions", origin: bankOrigin });
    assert.deepEqual([international.kind, international.amounts, international.empty, paths()], ["account", [{ amount: 49.58894, currency: "USD" }], false, ["/v1/users/me/balance"]]);
    const china = await ask("kimi", routes, { upstreamBaseUrl: "https://api.moonshot.cn/anthropic", origin: bankOrigin });
    assert.deepEqual(china.amounts, [{ amount: 49.58894, currency: "CNY" }]);
    assert.deepEqual((await ask("kimi", { "/v1/users/me/balance": { body: kimiBody(0) } })).empty, true);
    assert.deepEqual((await ask("kimi", { "/v1/users/me/balance": { body: kimiBody(-1.2) } })).empty, true);
    assert.deepEqual((await ask("kimi", { "/v1/users/me/balance": { body: kimiBody("12.50") } })).amounts, [{ amount: 12.5, currency: "USD" }], "an amount written as text is read too");
  });
  await check("balance: OpenRouter shows the credits left on the account when the key may read them", async () => {
    const result = await ask("openrouter", { "/api/v1/credits": { body: { data: { total_credits: 100.5, total_usage: 25.75 } } } });
    assert.deepEqual([result.kind, result.amounts, result.empty, paths()], ["account", [{ amount: 74.75, currency: "USD" }], false, ["/api/v1/credits"]]);
    assert.equal(bank.requests[0].headers.authorization, `Bearer ${BALANCE_KEY}`);
    assert.equal((await ask("openrouter", { "/api/v1/credits": { body: { data: { total_credits: 10, total_usage: 10 } } } })).empty, true);
    assert.deepEqual((await ask("openrouter", { "/api/v1/credits": { body: { data: { total_credits: 0.3, total_usage: 0.1 } } } })).amounts, [{ amount: 0.2, currency: "USD" }], "without the rounding error of subtracting decimals");
  });
  await check("balance: when OpenRouter keeps the account's credits to a management key, the key's own limit, or what it spent, is shown instead", async () => {
    const credits = (status) => ({ status, body: { error: { code: status, message: "Management key required" } } });
    const limited = await ask("openrouter", { "/api/v1/credits": credits(403), "/api/v1/key": { body: { data: { label: "sk-or-v1-abc", limit: 100, limit_remaining: 74.5, usage: 25.5 } } } });
    assert.deepEqual([limited.kind, limited.amounts, limited.empty, paths()], ["key-limit", [{ amount: 74.5, currency: "USD" }], false, ["/api/v1/credits", "/api/v1/key"]]);
    assert.ok(bank.requests.every((request) => request.headers.authorization === `Bearer ${BALANCE_KEY}`));
    const unlimited = await ask("openrouter", { "/api/v1/credits": credits(401), "/api/v1/key": { body: { data: { limit: null, limit_remaining: null, usage: 25.5 } } } });
    assert.deepEqual([unlimited.kind, unlimited.amounts, unlimited.empty], ["key-spent", [{ amount: 25.5, currency: "USD" }], false]);
    const spent = await ask("openrouter", { "/api/v1/credits": credits(403), "/api/v1/key": { body: { data: { limit: 5, limit_remaining: 0, usage: 5 } } } });
    assert.deepEqual([spent.kind, spent.empty], ["key-limit", true]);
  });
  await check("balance: a failed check says why, and never shows the key or what the provider said", async () => {
    const messages = [];
    const fails = async (source, routes, pattern) => { const message = await refusal(ask(source, routes)); messages.push(message); assert.match(message, pattern, `${source} ${JSON.stringify(routes)}`); };
    await fails("deepseek", { "/user/balance": { status: 401, body: { error: { message: `Authentication Fails, your api key: ${BALANCE_KEY} is invalid` } } } }, /refused the API key \(HTTP 401\)/);
    await fails("deepseek", { "/user/balance": { status: 500, body: { error: "internal" } } }, /HTTP 500/);
    await fails("deepseek", { "/user/balance": { status: 403, body: { error: "forbidden" } } }, /refused the API key \(HTTP 403\)/);
    await fails("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "USD", total_balance: "" }]) } }, /did not include a balance/);
    await fails("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "USD", total_balance: "1e3" }]) } }, /did not include a balance/);
    await fails("deepseek", { "/user/balance": { body: "<html>maintenance</html>" } }, /did not include a balance/);
    await fails("deepseek", { "/user/balance": { body: { is_available: true } } }, /did not include a balance/);
    await fails("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "dollars", total_balance: "5" }]) } }, /did not include a balance/);
    await fails("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "USD", total_balance: "lots" }]) } }, /did not include a balance/);
    await fails("kimi", { "/v1/users/me/balance": { body: { code: 1, data: { available_balance: 5 }, scode: "0x1", status: false } } }, /did not include a balance/);
    await fails("kimi", { "/v1/users/me/balance": { body: { code: 0, data: { available_balance: "lots" } } } }, /did not include a balance/);
    await fails("openrouter", { "/api/v1/credits": { status: 500, body: {} } }, /HTTP 500/);
    assert.deepEqual(paths(), ["/api/v1/credits"], "a provider error is not a reason to ask about the key instead");
    await fails("openrouter", { "/api/v1/credits": { status: 403, body: {} }, "/api/v1/key": { status: 401, body: { error: BALANCE_KEY } } }, /refused the API key \(HTTP 401\)/);
    await fails("openrouter", { "/api/v1/credits": { status: 403, body: {} }, "/api/v1/key": { body: { data: { limit: null, limit_remaining: null } } } }, /did not include a balance/);
    const gone = http.createServer();
    await new Promise((resolve) => gone.listen(0, "127.0.0.1", resolve));
    const closedPort = gone.address().port;
    await new Promise((resolve) => gone.close(resolve));
    const unreachable = await refusal(balance().checkBalance({ source: "deepseek", upstreamBaseUrl: `http://127.0.0.1:${closedPort}/v1/chat/completions`, secret: BALANCE_KEY }));
    messages.push(unreachable);
    assert.equal(unreachable, "The provider could not be reached.");
    for (const message of messages) assert.equal(message.includes(BALANCE_KEY) || /Authentication Fails|internal|maintenance/.test(message), false, message);
  });
  await check("balance: a provider that does not answer is given up on", async () => {
    bank.delayMs = 1200;
    const started = Date.now();
    const message = await refusal(ask("deepseek", { "/user/balance": { body: deepseekBody([{ currency: "USD", total_balance: "1" }]) } }, { timeoutMs: 150 }));
    bank.delayMs = 0;
    assert.equal(message, "The provider did not answer in time.");
    assert.ok(Date.now() - started < 1000, "the check should stop at its time limit");
  });
  await check("balance: a redirect is not followed, so the key goes nowhere else", async () => {
    const message = await refusal(ask("deepseek", { "/user/balance": { status: 302, headers: { location: `${bankOrigin}/elsewhere` }, body: {} }, "/elsewhere": { body: deepseekBody([{ currency: "USD", total_balance: "1" }]) } }));
    assert.equal(message, "The provider could not be reached.");
    assert.deepEqual(paths(), ["/user/balance"]);
  });
  await check("balance: nothing is sent without a key, to a remote address over plain HTTP, or for a provider whose balance cannot be read", async () => {
    bank.requests.length = 0;
    assert.match(await refusal(ask("deepseek", {}, { secret: "" })), /API key/);
    assert.match(await refusal(ask("deepseek", {}, { secret: "   " })), /API key/);
    // .invalid never resolves, so even a broken check sends the key nowhere.
    assert.match(await refusal(balance().checkBalance({ source: "deepseek", upstreamBaseUrl: "http://balance.invalid/v1/chat/completions", secret: BALANCE_KEY })), /HTTPS/);
    assert.match(await refusal(balance().checkBalance({ source: "kimi", upstreamBaseUrl: "https://balance.invalid/v1/chat/completions", origin: "http://balance.invalid", secret: BALANCE_KEY })), /HTTPS/);
    assert.match(await refusal(balance().checkBalance({ source: "siliconflow", upstreamBaseUrl: `${bankOrigin}/v1/chat/completions`, secret: BALANCE_KEY })), /cannot check this provider's balance/);
    assert.equal(bank.requests.length, 0);
  });
  bankServer.closeAllConnections();
  bankServer.close();

  // ---------- a provider's model list ----------
  const { discoverProviderModels } = require(path.join(__dirname, "..", "dist", "gateway.js"));
  const listing = { body: {} };
  const listServer = http.createServer((req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(typeof listing.body === "string" ? listing.body : JSON.stringify(listing.body)); });
  await new Promise((resolve) => listServer.listen(0, "127.0.0.1", resolve));
  const modelsIn = (body, apiFormat = "openai") => { listing.body = body; return discoverProviderModels({ apiFormat, auth: "none", upstreamBaseUrl: `http://127.0.0.1:${listServer.address().port}/v1` }); };
  const sizeOf = async (entry) => (await modelsIn({ data: [{ id: "m", ...entry }] }))[0].contextWindow;
  await check("model list: a model's context window is read under each name the providers use", async () => {
    const cases = [
      ["OpenRouter, Moonshot, xAI", { context_length: 1048576 }, 1048576], ["Groq, DeepSeek", { context_window: 131072 }, 131072], ["Novita AI", { context_size: 262144 }, 262144],
      ["Mistral", { max_context_length: 32768 }, 32768], ["vLLM", { max_model_len: 40960 }, 40960], ["Anthropic, LiteLLM", { max_input_tokens: 200000, max_tokens: 64000 }, 200000],
      ["OpenCode", { limit: { context: 200000, output: 32000 } }, 200000], ["llama.cpp, not the size the model was trained with", { meta: { n_ctx: 16384, n_ctx_train: 131072 } }, 16384],
      ["OpenAI, Ollama", { object: "model", owned_by: "library" }, undefined]
    ];
    for (const [provider, entry, size] of cases) assert.equal(await sizeOf(entry), size, provider);
    assert.deepEqual(await modelsIn({ models: [{ name: "models/gemini-3-pro", inputTokenLimit: 1048576 }] }, "google"), [{ id: "gemini-3-pro", contextWindow: 1048576 }]);
  });
  await check("model list: of several sizes for one model the smallest counts, since a prompt has to fit in all of them", async () => {
    assert.equal(await sizeOf({ context_length: 1024000, top_provider: { context_length: 262144 } }), 262144);
    assert.equal(await sizeOf({ limit: { context: 400000, input: 272000, output: 128000 } }), 272000);
  });
  await check("model list: where several providers serve a model, the largest size counts that more than half of them take", async () => {
    const served = (...sizes) => sizeOf({ providers: sizes.map((size, at) => ({ provider: `p${at}`, ...(size ? { context_length: size } : {}) })) });
    assert.equal(await served(262144, 65536, 262144), 262144);
    assert.equal(await served(163840, 131072), 131072);
    assert.equal(await served(undefined, 131072), 131072);
    assert.equal(await served(undefined), undefined);
  });
  await check("model list: a size the app does not accept is left out, so the model can still be added", async () => {
    for (const size of [0, 512, 20_000_000, 4096.5, -1, "131072", null]) assert.equal(await sizeOf({ context_length: size }), undefined, String(size));
    assert.equal(await sizeOf({ context_length: 0, top_provider: { context_length: 128000 } }), 128000);
  });
  await check("model list: a list that is an array itself, as Together AI's, is read, sorted and without repeats", async () => {
    assert.deepEqual(await modelsIn([{ id: "b", context_length: 131072 }, { id: "a" }, { id: "b" }]), [{ id: "a" }, { id: "b", contextWindow: 131072 }]);
    await assert.rejects(modelsIn([]), /No model IDs were found/);
  });
  await check("model list: a provider that is not running, or answers with a web page, is said so in words", async () => {
    await assert.rejects(discoverProviderModels({ apiFormat: "openai", auth: "none", upstreamBaseUrl: "http://127.0.0.1:9/v1" }), { message: "The provider could not be reached." });
    await assert.rejects(modelsIn("<!DOCTYPE html><title>Welcome</title>"), { message: "No model IDs were found. You can still enter model IDs manually." });
  });
  listServer.closeAllConnections();
  listServer.close();

  releases.closeAllConnections();
  releases.close();
  await gateway.close();
  upstream.close();
  console.log(`\n${passed} checks passed${process.exitCode ? ", some failed" : ""}.`);
})().catch((error) => { console.error("Smoke run crashed:", error); process.exit(1); });
