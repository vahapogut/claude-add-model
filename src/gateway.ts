import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { APP_VERSION, DEFAULT_MAX_RETRIES, DEFAULT_TIMEOUT_SEC, type ApiFormat, type ModelRoute, type ProviderProfile, type RequestLogEntry, type ResolvedProfile } from "./config";
import { StreamAdapter, UpstreamStreamError, anthroError, array, asObj, emitCompleteAsStream, estimateInputTokens, isObj, normalizeProviderResponse, str, toProviderRequest, wantsThinking, type Obj } from "./translate";
import { requestCost, type SessionUsage } from "./usage";
import { applyLimits } from "./limits";
import { Trace, type RequestDetail, type TryTrace } from "./inspector";
import { DESCRIBE_MAX_TOKENS, DESCRIBE_PROMPT, DescriptionCache, LEFT_OUT, describedText, hasImages, imageKey, leftOutText, replaceImages } from "./images";
import { NOT_SEARCHED, isSearchRequest, notSearchedText, searchBody, searchContent, searchKind, searchQuery, searchSources, withSearch, type SearchKind } from "./web-search";
import type { Cooldowns } from "./cooldown";
import { STATUS_LINE_PATH, statusLineText } from "./status-line";

const MAX_BODY_BYTES = 64 * 1024 * 1024;
const MAX_STATUS_LINE_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_FALLBACKS = 3;
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);
const BLOCKED_HEADERS = new Set(["host", "content-length", "content-type", "connection", "transfer-encoding", "accept-encoding"]);
const CONTEXT_OVERFLOW = /context (?:length|window)|maximum context|too many tokens|prompt is too long|input is too long|exceeds? the (?:model'?s? )?(?:maximum|max)/i;
// Older Claude Code builds only accept discovered model IDs that begin with "claude" or "anthropic".
const CLAUDE_CODE_MODEL_PREFIX = "claude-code/";
const LEGACY_CLAUDE_CODE_MODEL_PREFIX = "model-bridge/claude-code/";
const SESSION_ID = /^[\w-]{1,100}$/;

export interface GatewayOptions {
  port: number;
  gatewayToken: string;
  /** Read on every request, so profile edits apply without restarting the gateway. */
  profiles: () => ResolvedProfile[];
  /** Read at the start of each request: while it returns true, the request's contents are passed to onLog with its entry. */
  inspect?: () => boolean;
  /** Read on every request: the alias of the model that describes images for models that cannot read them. */
  imageModel?: () => string | undefined;
  /** Read on every request: the alias of the model that runs the web searches Claude Code asks for. */
  searchModel?: () => string | undefined;
  /** Read on every request: while it returns a store, a model that keeps failing is tried after its fallbacks for a while. */
  cooldowns?: () => Cooldowns | undefined;
  /** What a Claude Code session has used so far, for its status line. */
  session?: (id: string) => SessionUsage | undefined;
  onLog?: (entry: RequestLogEntry, detail?: RequestDetail) => void;
}
export interface GatewayHandle { close(): Promise<void>; }
export interface DiscoveryOptions { apiFormat: ApiFormat; upstreamBaseUrl: string; auth: ProviderProfile["auth"]; secret?: string; }
export interface Candidate { resolved: ResolvedProfile; route: ModelRoute; }
export interface ProbeResult { ok: boolean; status: number; durationMs: number; detail: string; }
interface Outcome { response?: Response; status: number; errorBody: string; retryAfter: string | null; attempts: number; /** Why the gateway itself did not send the request to this model. */ refusal?: string; }
interface Meter { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; }
/** Where a request came from, for its entry and those of the requests made on its behalf. */
type Client = Pick<RequestLogEntry, "client" | "session">;
interface ImageContext { all: Candidate[]; options: GatewayOptions; descriptions: DescriptionCache; incoming: IncomingHttpHeaders; signal: AbortSignal; client: Client; }
interface Prepared { body: Obj; described: number; leftOut: number; }
interface SearchContext { all: Candidate[]; options: GatewayOptions; incoming: IncomingHttpHeaders; signal: AbortSignal; client: Client; }

export async function discoverProviderModels(options: DiscoveryOptions): Promise<string[]> {
  const target = discoveryEndpoint(options);
  const headers = new Headers({ accept: "application/json" });
  if (options.auth === "bearer" && options.secret) headers.set("authorization", `Bearer ${options.secret}`);
  if (options.auth === "x-api-key" && options.secret) headers.set("x-api-key", options.secret);
  if (options.auth === "google-api-key" && options.secret) headers.set("x-goog-api-key", options.secret);
  if (options.apiFormat === "anthropic") headers.set("anthropic-version", "2023-06-01");
  const response = await fetch(target, { headers, redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`The provider model list returned HTTP ${response.status}. Check the API URL, credentials, and model-list access.`);
  const root = asObj(await response.json());
  const list = Array.isArray(root.data) ? root.data : Array.isArray(root.models) ? root.models : [];
  const ids = list.map((item) => { const entry = asObj(item); return str(entry.id) || str(entry.name).replace(/^models\//, ""); }).filter(Boolean);
  if (!ids.length) throw new Error("No model IDs were found. You can still enter model IDs manually.");
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

/** Sends one tiny request through the same translation path the gateway uses. */
export async function probeRoute(candidate: Candidate): Promise<ProbeResult> {
  const started = Date.now();
  const body: Obj = { model: candidate.route.desktopModelId, max_tokens: 64, messages: [{ role: "user", content: "Reply with the single word: ready" }] };
  const format = candidate.resolved.profile.apiFormat;
  try {
    const upstream = await callUpstream(candidate, body, false, undefined, AbortSignal.timeout(45_000), false);
    const text = await upstream.text();
    const durationMs = Date.now() - started;
    if (!upstream.ok) return { ok: false, status: upstream.status, durationMs, detail: safeProviderError(text, candidate.resolved.secret) || `The provider returned HTTP ${upstream.status}.` };
    let parsed: unknown; try { parsed = JSON.parse(text); } catch { return { ok: false, status: upstream.status, durationMs, detail: "The provider answered with something other than JSON. Check the API URL." }; }
    const message = format === "anthropic" ? asObj(parsed) : normalizeProviderResponse(format, parsed, candidate.route, 1).message;
    const reply = array(message.content).map((part) => str(asObj(part).text)).join("").trim();
    return { ok: true, status: upstream.status, durationMs, detail: reply ? reply.slice(0, 120) : "The model answered without text." };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { ok: false, status: 0, durationMs: Date.now() - started, detail: timedOut ? "The provider did not answer within 45 seconds." : error instanceof Error && /Provider API URL|Remote providers/.test(error.message) ? error.message : "The provider could not be reached." };
  }
}

export function startGateway(options: GatewayOptions): Promise<GatewayHandle> {
  const descriptions = new DescriptionCache();
  const server = createServer((request, response) => {
    void handleRequest(request, response, options, descriptions).catch(() => {
      if (!response.headersSent) sendJson(response, 500, anthroError("api_error", "The local gateway could not process this request."));
      else if (!response.destroyed) response.destroy();
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      server.on("error", () => undefined);
      resolve({ close: () => new Promise<void>((done, fail) => { server.close((error) => error ? fail(error) : done()); server.closeAllConnections(); }) });
    });
  });
}

export function listCandidates(profiles: ResolvedProfile[]): Candidate[] {
  const candidates: Candidate[] = [];
  for (const resolved of profiles) {
    if (!resolved.profile.enabled) continue;
    for (const route of resolved.profile.models) if (route.enabled) candidates.push({ resolved, route });
  }
  return candidates;
}

/** Claude Desktop 3P rejects opaque/non-Anthropic-looking IDs, so expose a stable safe route ID and keep the real provider ID behind the gateway. */
export function desktopGatewayModelId(profileId: string, route: Pick<ModelRoute, "desktopModelId">): string {
  const suffix = createHash("sha256").update(`${profileId}\0${route.desktopModelId}`).digest("hex").slice(0, 16);
  return `claude-${suffix}`;
}

/** The alias in a client's model ID, without the prefix Claude Code's picker needs and its suffix for a 1M window. */
function aliasIn(modelId: string): string {
  const id = modelId.replace(/\[1m\]$/i, "");
  const prefix = [CLAUDE_CODE_MODEL_PREFIX, LEGACY_CLAUDE_CODE_MODEL_PREFIX].find((value) => id.startsWith(value));
  return prefix ? id.slice(prefix.length) : id;
}

function findCandidate(candidates: Candidate[], alias: string): Candidate | undefined {
  return candidates.find((candidate) => desktopGatewayModelId(candidate.resolved.profile.id, candidate.route) === alias)
    ?? candidates.find((candidate) => candidate.route.desktopModelId === alias);
}

function anthropicFamily(modelId: string): string | undefined {
  return /^claude-(sonnet|opus|haiku|fable|mythos)-/i.exec(modelId)?.[1]?.toLowerCase();
}

async function handleRequest(request: IncomingMessage, response: ServerResponse, options: GatewayOptions, descriptions: DescriptionCache): Promise<void> {
  const host = request.headers.host?.toLowerCase();
  if (!host || !(host === `127.0.0.1:${options.port}` || host === `localhost:${options.port}`)) {
    sendJson(response, 403, anthroError("authentication_error", "This gateway accepts loopback requests only."));
    return;
  }
  const pathname = (request.url ?? "/").split("?", 1)[0] ?? "/";
  if (request.method === "GET" && pathname === "/health") { sendJson(response, 200, { status: "ok", models: listCandidates(options.profiles()).length }); return; }
  if (request.method === "HEAD" && pathname === "/api/hello") { response.writeHead(204).end(); return; }
  if (request.method === "GET" && pathname === "/v1/models") {
    if (!authorize(request, options.gatewayToken)) { sendAuthError(response); return; }
    const claudeCodeClient = request.headers["x-model-bridge-client"] === "claude-code";
    const data = listCandidates(options.profiles()).map(({ resolved, route }) => ({
      type: "model", id: claudeCodeClient ? `${CLAUDE_CODE_MODEL_PREFIX}${route.desktopModelId}` : desktopGatewayModelId(resolved.profile.id, route), display_name: route.displayName || route.desktopModelId,
      description: `${resolved.profile.label} · ${route.upstreamModelId}`, created_at: "2025-01-01T00:00:00Z",
      ...(route.supports1m ? { supports_1m: true } : {}),
      ...(anthropicFamily(route.behavesAs) ? { anthropic_family_tier: anthropicFamily(route.behavesAs) } : {})
    }));
    sendJson(response, 200, { data, has_more: false, first_id: data[0]?.id ?? null, last_id: data[data.length - 1]?.id ?? null });
    return;
  }
  if (request.method === "POST" && pathname === STATUS_LINE_PATH) { await answerStatusLine(request, response, options); return; }
  const isCount = pathname === "/v1/messages/count_tokens";
  if (request.method !== "POST" || (pathname !== "/v1/messages" && !isCount)) {
    sendJson(response, 404, anthroError("not_found_error", "Route not found."));
    return;
  }
  if (!authorize(request, options.gatewayToken)) { sendAuthError(response); return; }

  const clientAbort = new AbortController();
  request.once("aborted", () => clientAbort.abort());
  response.once("close", () => { if (!response.writableEnded) clientAbort.abort(); });
  let rawBody: Buffer;
  try { rawBody = await readBody(request, MAX_BODY_BYTES); }
  catch (error) {
    const tooLarge = error instanceof BodyTooLargeError;
    sendJson(response, tooLarge ? 413 : 400, anthroError(tooLarge ? "request_too_large" : "invalid_request_error", tooLarge ? "Request body exceeds the 64 MiB limit." : "Request body could not be read."));
    return;
  }
  let body: Obj;
  try {
    const value: unknown = JSON.parse(rawBody.toString("utf8"));
    if (!isObj(value) || typeof value.model !== "string") throw new Error("invalid body");
    body = value;
  } catch {
    sendJson(response, 400, anthroError("invalid_request_error", "Request JSON must include a model string."));
    return;
  }
  const trace = !isCount && options.inspect?.() ? new Trace(request.method ?? "POST", pathname, request.headers, body) : undefined;
  // Model Bridge adds this header to Claude Code's settings, so it tells Claude Code CLI and IDE requests from the rest.
  const fromClaudeCode = request.headers["x-model-bridge-client"] === "claude-code";
  const session = request.headers["x-claude-code-session-id"];
  const client: Client = fromClaudeCode ? { client: "claude-code", ...(typeof session === "string" && SESSION_ID.test(session) ? { session } : {}) } : {};
  const all = listCandidates(options.profiles());
  const requested = (body.model as string).replace(/\[1m\]$/i, "");
  const primary = findCandidate(all, aliasIn(requested));
  if (!primary) {
    const message = `Model Bridge has no enabled model called "${requested}".${fromClaudeCode ? " On Model Bridge's Claude Code page, choose which of your models Claude Code uses for each job." : ""}`;
    const payload = anthroError("not_found_error", message);
    sendJson(response, 404, payload);
    trace?.answerJson(404, payload);
    // Listed so a client asking for a model that is not set up, such as one for background work, shows in Requests.
    if (!isCount) options.onLog?.({
      id: randomUUID(), time: new Date().toISOString(), model: requested, provider: "", upstreamModel: "", stream: body.stream === true, status: 404, durationMs: 0,
      inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, attempts: 0, error: message, notRouted: true, ...client
    }, trace?.detail());
    return;
  }

  if (isCount) {
    const exact = primary.resolved.profile.apiFormat === "anthropic" ? await countUpstream(primary, body, request.headers, clientAbort.signal) : undefined;
    sendJson(response, 200, { input_tokens: exact ?? estimateInputTokens(body) });
    return;
  }

  // A web search goes to a model that can search, or is answered with why none was done, instead of being answered from memory.
  if (isSearchRequest(body) && await searchTheWeb(body, primary, { all, options, incoming: request.headers, signal: clientAbort.signal, client }, response, trace)) return;

  const started = Date.now();
  const streaming = body.stream === true;
  const chain = [primary];
  for (const alias of primary.route.fallbacks ?? []) {
    const next = all.find((candidate) => candidate.route.desktopModelId === alias);
    if (next && !chain.includes(next) && chain.length <= MAX_FALLBACKS) chain.push(next);
  }
  // A model set aside after failing goes behind the rest of the chain, so it is still tried when nothing else answers.
  const cooldowns = options.cooldowns?.();
  const setAside = cooldowns ? chain.filter((candidate) => cooldowns.isSetAside(candidate.resolved.profile.id, candidate.route.desktopModelId)) : [];
  const ordered = [...chain.filter((candidate) => !setAside.includes(candidate)), ...setAside];
  let used = primary; let attempts = 0;
  let outcome: Outcome = { status: 502, errorBody: "", retryAfter: null, attempts: 0 };
  let tried: TryTrace | undefined;
  let prepared: Prepared = { body, described: 0, leftOut: 0 };
  const images: ImageContext = { all, options, descriptions, incoming: request.headers, signal: clientAbort.signal, client };
  for (const candidate of ordered) {
    used = candidate;
    const { id: profileId } = candidate.resolved.profile; const alias = candidate.route.desktopModelId;
    // Each model in the chain gets the images it can read, and a description or a note in place of those it cannot.
    prepared = candidate.route.readsImages === false && hasImages(body) ? await describeImages(body, candidate, images) : { body, described: 0, leftOut: 0 };
    tried = trace?.startTry({ model: candidate.route.desktopModelId, upstreamModel: candidate.route.upstreamModelId, provider: candidate.resolved.profile.label, secret: candidate.resolved.secret });
    // A model that failed last time gets one attempt, not its retries, until it answers again.
    outcome = await tryCandidate(candidate, prepared.body, streaming, request.headers, clientAbort.signal, tried, undefined, cooldowns?.failedLast(profileId, alias) === true);
    tried?.finish(outcome.status, outcome.attempts);
    attempts += outcome.attempts;
    if (cooldowns && !clientAbort.signal.aborted) {
      if (outcome.response) cooldowns.succeeded(profileId, alias);
      // Only trouble at the provider counts: a refused request, a wrong key or a missing model would fail on any try.
      else if (RETRYABLE.has(outcome.status)) cooldowns.failed(profileId, alias, failurePayload(outcome, candidate).message);
    }
    if (outcome.response || clientAbort.signal.aborted) break;
  }
  // Models set aside that come before the one used in the chain were passed over.
  const passedOver = setAside.filter((candidate) => chain.indexOf(candidate) < chain.indexOf(used)).map((candidate) => candidate.route.desktopModelId);
  const log = (status: number, meter?: Meter, error?: string) => {
    const tokens = { inputTokens: meter?.inputTokens ?? 0, outputTokens: meter?.outputTokens ?? 0, cacheReadTokens: meter?.cacheReadTokens ?? 0, cacheWriteTokens: meter?.cacheWriteTokens ?? 0 };
    const cost = meter ? requestCost(used.route, tokens) : undefined;
    options.onLog?.({
      id: randomUUID(), time: new Date().toISOString(), model: used.route.desktopModelId, provider: used.resolved.profile.label,
      upstreamModel: used.route.upstreamModelId, format: used.resolved.profile.apiFormat, stream: streaming, status, durationMs: Date.now() - started,
      ...tokens, ...(cost !== undefined ? { cost } : {}), attempts,
      ...(used !== primary ? { fallbackFrom: primary.route.desktopModelId } : {}), ...(passedOver.length ? { setAside: passedOver } : {}), ...(error ? { error } : {}), ...client,
      ...(prepared.described ? { imagesDescribed: prepared.described } : {}), ...(prepared.leftOut ? { imagesLeftOut: prepared.leftOut } : {})
    }, trace?.detail());
  };
  if (clientAbort.signal.aborted) { log(499, undefined, "The client closed the request."); return; }
  if (!outcome.response) {
    const failure = failurePayload(outcome, used);
    if (outcome.retryAfter && /^\d+$/.test(outcome.retryAfter)) response.setHeader("retry-after", outcome.retryAfter);
    sendJson(response, failure.status, failure.payload);
    trace?.answerJson(failure.status, failure.payload);
    log(failure.status, undefined, failure.message);
    return;
  }
  try { log(outcome.status, await deliver(used, outcome.response, prepared.body, streaming, response, trace, tried)); }
  catch (error) {
    if (clientAbort.signal.aborted) { log(499, undefined, "The client closed the request."); return; }
    const message = error instanceof UpstreamStreamError ? error.message : "The provider stream ended unexpectedly.";
    if (!response.headersSent) { const payload = anthroError("api_error", `${used.resolved.profile.label}: ${message}`); sendJson(response, 502, payload); trace?.answerJson(502, payload); }
    else if (!response.destroyed && !response.writableEnded) response.destroy();
    log(502, undefined, message);
  }
}

/**
 * Answers the command in Claude Code's settings with the line to show under its prompt.
 * Asks for no key, since that command can be read by other users of the computer. It changes nothing and tells only about the model and session it is asked for.
 */
async function answerStatusLine(request: IncomingMessage, response: ServerResponse, options: GatewayOptions): Promise<void> {
  let state: unknown;
  try { state = JSON.parse((await readBody(request, MAX_STATUS_LINE_BYTES)).toString("utf8")); } catch { /* answered below */ }
  const model = str(asObj(asObj(state).model).id);
  if (!model) { sendText(response, 400, "Model Bridge could not read Claude Code's status line data."); return; }
  const all = listCandidates(options.profiles());
  const alias = aliasIn(model);
  const asked = findCandidate(all, alias);
  const session = options.session?.(str(asObj(state).session_id));
  const answeredBy = asked && session?.answeredBy.get(asked.route.desktopModelId);
  const answering = answeredBy ? all.find((candidate) => candidate.route.desktopModelId === answeredBy) : undefined;
  sendText(response, 200, statusLineText(asObj(state), { alias, asked, answering, session }));
}

/** Replaces each image with a description by the model the user chose, or with a note that says why there is none. */
async function describeImages(body: Obj, candidate: Candidate, context: ImageContext): Promise<Prepared> {
  const model = candidate.route.desktopModelId;
  const alias = context.options.imageModel?.();
  const by = alias ? context.all.find((item) => item.route.desktopModelId === alias && item.route.readsImages !== false) : undefined;
  let described = 0; let leftOut = 0;
  const replaced = await replaceImages(body, async (source) => {
    if (!alias || !by) { leftOut++; return leftOutText(model, alias ? LEFT_OUT.unusable(alias) : LEFT_OUT.none); }
    const key = imageKey(alias, source);
    const description = context.descriptions.get(key) ?? await describeImage(source, by, model, context);
    if (typeof description !== "string") { leftOut++; return leftOutText(model, description.reason); }
    context.descriptions.set(key, description);
    described++;
    return describedText(alias, model, description);
  });
  return { body: replaced, described, leftOut };
}

/** Asks `by` to describe one image, and lists that request with its tokens and cost. */
async function describeImage(source: Obj, by: Candidate, model: string, context: ImageContext): Promise<string | { reason: string }> {
  const started = Date.now();
  const alias = by.route.desktopModelId;
  const body: Obj = { model: alias, max_tokens: DESCRIBE_MAX_TOKENS, messages: [{ role: "user", content: [{ type: "image", source }, { type: "text", text: DESCRIBE_PROMPT }] }] };
  const outcome = await tryCandidate(by, body, false, context.incoming, context.signal);
  let meter: Meter | undefined; let description = "";
  if (outcome.response) {
    try {
      const text = await outcome.response.text();
      const format = by.resolved.profile.apiFormat;
      let message: Obj;
      if (format === "anthropic") { message = asObj(JSON.parse(text)); meter = { inputTokens: 0, outputTokens: 0 }; scanUsage(text, meter); }
      else ({ message, usage: meter } = normalizeProviderResponse(format, JSON.parse(text), by.route, estimateInputTokens(body)));
      description = array(message.content).map((part) => str(asObj(part).text)).join("").trim();
    } catch { /* an answer that is not JSON holds no description */ }
  }
  const failure = outcome.response ? undefined : failurePayload(outcome, by);
  const reason = failure ? LEFT_OUT.failed(alias, failure.status) : description ? undefined : LEFT_OUT.empty(alias);
  const tokens = { inputTokens: meter?.inputTokens ?? 0, outputTokens: meter?.outputTokens ?? 0, cacheReadTokens: meter?.cacheReadTokens ?? 0, cacheWriteTokens: meter?.cacheWriteTokens ?? 0 };
  const cost = meter ? requestCost(by.route, tokens) : undefined;
  context.options.onLog?.({
    id: randomUUID(), time: new Date().toISOString(), model: alias, provider: by.resolved.profile.label, upstreamModel: by.route.upstreamModelId, format: by.resolved.profile.apiFormat,
    stream: false, status: failure?.status ?? outcome.status, durationMs: Date.now() - started, ...tokens, ...(cost !== undefined ? { cost } : {}), attempts: outcome.attempts,
    describedFor: model, ...(failure ? { error: failure.message } : !description ? { error: "The model answered without a description." } : {}), ...context.client
  });
  return reason ? { reason } : description;
}

/**
 * Runs a web search with the model chosen to search, or with the asking model when its provider can search, and answers
 * with its sources as search results. Answers why no search was done when no model can. False: the request goes on as it is.
 */
async function searchTheWeb(body: Obj, primary: Candidate, context: SearchContext, response: ServerResponse, trace?: Trace): Promise<boolean> {
  const model = primary.route.desktopModelId;
  const chosen = context.options.searchModel?.();
  let by: Candidate | undefined; let reason: string | undefined;
  if (chosen) {
    by = context.all.find((item) => item.route.desktopModelId === chosen && searchKind(item.resolved.profile));
    if (!by) reason = NOT_SEARCHED.unusable(chosen);
  } else if (searchKind(primary.resolved.profile)) by = primary;
  // Anthropic-format endpoints may run the search tool themselves.
  else if (primary.resolved.profile.apiFormat === "anthropic") return false;
  else reason = NOT_SEARCHED.none(model);

  const started = Date.now();
  const streaming = body.stream === true;
  let content: Obj[] = []; let meter: Meter | undefined; let outcome: Outcome | undefined; let error: string | undefined; let status = 200;
  const kind = by && searchKind(by.resolved.profile);
  if (by && kind) {
    const alias = by.route.desktopModelId;
    const request = searchBody(body, alias, kind);
    const tried = trace?.startTry({ model: alias, upstreamModel: by.route.upstreamModelId, provider: by.resolved.profile.label, secret: by.resolved.secret });
    outcome = await tryCandidate(by, request, false, context.incoming, context.signal, tried, kind);
    tried?.finish(outcome.status, outcome.attempts);
    status = outcome.status;
    if (outcome.response) {
      try {
        const text = await outcome.response.text(); tried?.push(text);
        const parsed: unknown = JSON.parse(text);
        const format = by.resolved.profile.apiFormat;
        if (format === "anthropic") { content = array(asObj(parsed).content).map(asObj); meter = { inputTokens: 0, outputTokens: 0 }; scanUsage(text, meter); }
        else {
          const normalized = normalizeProviderResponse(format, parsed, by.route, estimateInputTokens(request));
          meter = normalized.usage;
          content = searchContent(searchQuery(body), searchSources(kind, parsed), array(normalized.message.content).map(asObj).filter((part) => part.type === "text" && str(part.text).trim()));
        }
      } catch { content = []; }
      if (!content.some((part) => part.type === "web_search_tool_result" || (part.type === "text" && str(part.text).trim()))) { reason = NOT_SEARCHED.empty(alias); error = "The model answered without results."; }
    } else if (!context.signal.aborted) {
      const failure = failurePayload(outcome, by);
      reason = NOT_SEARCHED.failed(alias, failure.status); error = failure.message;
    }
  }
  const logged = by && outcome ? by : primary;
  const log = () => {
    const tokens = { inputTokens: meter?.inputTokens ?? 0, outputTokens: meter?.outputTokens ?? 0, cacheReadTokens: meter?.cacheReadTokens ?? 0, cacheWriteTokens: meter?.cacheWriteTokens ?? 0 };
    const cost = meter ? requestCost(logged.route, tokens) : undefined;
    context.options.onLog?.({
      id: randomUUID(), time: new Date().toISOString(), model: logged.route.desktopModelId, provider: logged.resolved.profile.label, upstreamModel: logged.route.upstreamModelId,
      format: logged.resolved.profile.apiFormat, stream: streaming, status, durationMs: Date.now() - started, ...tokens, ...(cost !== undefined ? { cost } : {}), attempts: outcome?.attempts ?? 0,
      searchedFor: model, ...(error ? { error } : {}), ...context.client
    }, trace?.detail());
  };
  if (context.signal.aborted) { error = "The client closed the request."; status = 499; log(); return true; }
  if (reason && !error) error = notSearchedText(reason);
  const message: Obj = {
    id: `msg_${randomUUID().replace(/-/g, "")}`, type: "message", role: "assistant", model: body.model,
    content: reason ? [{ type: "text", text: notSearchedText(reason) }] : content, stop_reason: "end_turn", stop_sequence: null,
    usage: { input_tokens: meter?.inputTokens ?? 0, output_tokens: meter?.outputTokens ?? 0 }
  };
  if (streaming) {
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
    trace?.answerStream(200);
    emitCompleteAsStream(message, (event, data) => { if (!response.destroyed) response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); trace?.answerEvent(data); });
    response.end();
  } else { sendJson(response, 200, message); trace?.answerJson(200, message); }
  log();
  return true;
}

async function tryCandidate(candidate: Candidate, request: Obj, streaming: boolean, incoming: IncomingHttpHeaders, client: AbortSignal, tried?: TryTrace, search?: SearchKind, once = false): Promise<Outcome> {
  const { profile } = candidate.resolved;
  // Each model in the chain has its own output limit and context window.
  const limited = applyLimits(request, candidate.route);
  if ("tooLong" in limited) { tried?.refuse(limited.tooLong); return { status: 400, errorBody: "", retryAfter: null, attempts: 0, refusal: limited.tooLong }; }
  const { body } = limited;
  const retries = once ? 0 : clamp(profile.maxRetries ?? DEFAULT_MAX_RETRIES, 0, 5);
  const headerTimeoutMs = clamp(profile.timeoutSec ?? DEFAULT_TIMEOUT_SEC, 5, 1800) * 1000;
  let includeUsage = true;
  let last: Outcome = { status: 502, errorBody: "", retryAfter: null, attempts: 0 };
  for (let attempt = 0; attempt <= retries && !client.aborted; attempt++) {
    const headerTimer = new AbortController();
    const timer = setTimeout(() => headerTimer.abort(), headerTimeoutMs);
    try {
      const signal = AbortSignal.any([client, headerTimer.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
      const upstream = await callUpstream(candidate, body, streaming, incoming, signal, includeUsage, tried, search);
      clearTimeout(timer);
      if (upstream.ok) { tried?.received(upstream.status, upstream.headers); return { response: upstream, status: upstream.status, errorBody: "", retryAfter: null, attempts: attempt + 1 }; }
      const errorBody = await upstream.text().catch(() => "");
      tried?.received(upstream.status, upstream.headers, errorBody);
      last = { status: upstream.status, errorBody, retryAfter: upstream.headers.get("retry-after"), attempts: attempt + 1 };
      // Some OpenAI-compatible servers reject stream_options; ask again without it instead of failing the turn.
      if (upstream.status === 400 && includeUsage && /stream_options|include_usage/i.test(errorBody)) { includeUsage = false; attempt--; continue; }
      if (!RETRYABLE.has(upstream.status)) return last;
    } catch (error) {
      clearTimeout(timer);
      if (client.aborted) break;
      if (error instanceof Error && /Provider API URL|Remote providers/.test(error.message)) { tried?.refuse(error.message); return { status: 400, errorBody: JSON.stringify({ error: { message: error.message } }), retryAfter: null, attempts: attempt + 1 }; }
      const timedOut = headerTimer.signal.aborted || (error instanceof Error && error.name === "TimeoutError");
      tried?.received(0, undefined, timedOut ? "The provider did not answer in time." : "The provider could not be reached.");
      last = { status: timedOut ? 504 : 502, errorBody: "", retryAfter: null, attempts: attempt + 1 };
    }
    if (attempt < retries) await sleep(retryDelay(attempt, last.retryAfter), client);
  }
  return last;
}

function callUpstream(candidate: Candidate, body: Obj, streaming: boolean, incoming: IncomingHttpHeaders | undefined, signal: AbortSignal, includeUsage: boolean, tried?: TryTrace, search?: SearchKind): Promise<Response> {
  const { profile, secret } = candidate.resolved;
  const headers = makeUpstreamHeaders(profile, secret);
  let payload: Obj;
  if (profile.apiFormat === "anthropic") {
    payload = { ...body, model: candidate.route.upstreamModelId };
    copyAnthropicHeaders(incoming, headers);
  } else payload = toProviderRequest(profile.apiFormat, body, candidate.route, streaming, includeUsage);
  if (search) payload = withSearch(search, payload);
  const endpoint = buildEndpoint(profile, candidate.route, streaming);
  tried?.sent(endpoint, headers, payload);
  return fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload), redirect: "error", signal });
}

async function countUpstream(candidate: Candidate, body: Obj, incoming: IncomingHttpHeaders, client: AbortSignal): Promise<number | undefined> {
  const { profile, secret } = candidate.resolved;
  try {
    const target = buildEndpoint(profile, candidate.route, false);
    target.pathname = target.pathname.replace(/\/messages$/i, "/messages/count_tokens");
    const headers = makeUpstreamHeaders(profile, secret); copyAnthropicHeaders(incoming, headers);
    const upstream = await fetch(target, { method: "POST", headers, body: JSON.stringify({ ...body, model: candidate.route.upstreamModelId }), redirect: "error", signal: AbortSignal.any([client, AbortSignal.timeout(30_000)]) });
    if (!upstream.ok) return undefined;
    const tokens = asObj(await upstream.json()).input_tokens;
    return typeof tokens === "number" ? tokens : undefined;
  } catch { return undefined; }
}

async function deliver(candidate: Candidate, upstream: Response, body: Obj, streaming: boolean, response: ServerResponse, trace?: Trace, tried?: TryTrace): Promise<Meter> {
  const format = candidate.resolved.profile.apiFormat; const route = candidate.route;
  if (format === "anthropic") {
    const meter: Meter = { inputTokens: 0, outputTokens: 0 };
    response.statusCode = upstream.status; copyResponseHeaders(upstream.headers, response);
    if (!upstream.body) { response.end(); return meter; }
    const source = Readable.from(upstream.body as unknown as AsyncIterable<Uint8Array>);
    source.on("data", (chunk: Uint8Array) => { scanUsage(Buffer.from(chunk).toString("latin1"), meter); tried?.push(chunk); });
    await pipeline(source, response);
    trace?.answerAsReceived(upstream.status, upstream.headers.get("content-type") ?? "", tried?.text() ?? "");
    return meter;
  }
  const estimatedInput = estimateInputTokens(body);
  // Read as text first, so the inspector can keep the answer as it came.
  const complete = async () => { const text = await upstream.text(); tried?.push(text); return normalizeProviderResponse(format, JSON.parse(text), route, estimatedInput); };
  if (!streaming) {
    const { message, usage } = await complete();
    sendJson(response, 200, message);
    trace?.answerJson(200, message);
    return usage;
  }
  response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive" });
  trace?.answerStream(200);
  const emit = (event: string, data: unknown) => { if (!response.destroyed) response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); trace?.answerEvent(data); };
  if (!upstream.body || !upstream.headers.get("content-type")?.includes("text/event-stream")) {
    const { message, usage } = await complete();
    emitCompleteAsStream(message, emit); response.end();
    return usage;
  }
  const adapter = new StreamAdapter(format, route, emit, { thinking: wantsThinking(body), estimatedInput });
  adapter.start();
  try { await pumpSse(upstream.body, (event, data) => adapter.feed(event, data), response, tried); }
  catch (error) {
    emit("error", anthroError("api_error", error instanceof UpstreamStreamError ? error.message : "The provider stream ended unexpectedly."));
    response.end();
    throw error;
  }
  const usage = adapter.finish(); response.end();
  return usage;
}

async function pumpSse(body: ReadableStream<Uint8Array>, onEvent: (event: string, data: string) => void, response: ServerResponse, tried?: TryTrace): Promise<void> {
  const reader = body.getReader(); const decoder = new TextDecoder(); let buffer = "";
  const flush = (frame: string) => {
    const lines = frame.split("\n");
    const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim() ?? "";
    const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
    if (data) onEvent(event, data);
  };
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      tried?.push(value);
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) { const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2); flush(frame); }
      if (response.destroyed) { await reader.cancel(); return; }
    }
    buffer += decoder.decode();
    if (buffer.trim()) flush(buffer);
  } finally { reader.releaseLock(); }
}

function scanUsage(text: string, meter: Meter): void {
  if (!meter.inputTokens) { const input = /"input_tokens"\s*:\s*(\d+)/.exec(text); if (input?.[1]) meter.inputTokens = Number(input[1]); }
  if (!meter.cacheReadTokens) { const read = /"cache_read_input_tokens"\s*:\s*(\d+)/.exec(text); if (read?.[1]) meter.cacheReadTokens = Number(read[1]); }
  if (!meter.cacheWriteTokens) { const written = /"cache_creation_input_tokens"\s*:\s*(\d+)/.exec(text); if (written?.[1]) meter.cacheWriteTokens = Number(written[1]); }
  const outputs = text.match(/"output_tokens"\s*:\s*\d+/g);
  const last = outputs?.[outputs.length - 1];
  if (last) meter.outputTokens = Number(last.replace(/\D+/g, ""));
}

function failurePayload(outcome: Outcome, candidate: Candidate): { status: number; payload: unknown; message: string } {
  const { profile, secret } = candidate.resolved;
  if (outcome.refusal) return { status: outcome.status, payload: anthroError("invalid_request_error", outcome.refusal), message: outcome.refusal };
  if (profile.apiFormat === "anthropic" && outcome.errorBody) {
    try { const parsed: unknown = JSON.parse(outcome.errorBody); if (isObj(parsed) && parsed.type === "error") return { status: outcome.status, payload: parsed, message: str(asObj(parsed.error).message) || `HTTP ${outcome.status}` }; } catch { /* fall through to a synthesised error */ }
  }
  const detail = safeProviderError(outcome.errorBody, secret);
  if (detail && CONTEXT_OVERFLOW.test(detail)) { const message = `prompt is too long: ${detail}`; return { status: 400, payload: anthroError("invalid_request_error", message), message }; }
  const status = outcome.status;
  const generic = status === 504 ? "The provider did not answer in time." : status === 502 && !outcome.errorBody ? "The provider could not be reached." : `The provider returned HTTP ${status}. Check the model ID, credentials, and provider limits.`;
  const message = `${profile.label}: ${detail || generic}`;
  const type = status === 429 ? "rate_limit_error" : status === 401 || status === 403 ? "authentication_error" : status === 404 ? "not_found_error" : status === 400 || status === 422 ? "invalid_request_error" : status === 402 ? "billing_error" : status === 529 ? "overloaded_error" : "api_error";
  return { status, payload: anthroError(type, message), message };
}

function safeProviderError(raw: string, secret?: string): string | undefined {
  let message = "";
  try {
    const parsed: unknown = JSON.parse(raw);
    // Gemini wraps streaming errors in a one-element array.
    const first = asObj(Array.isArray(parsed) ? parsed[0] : parsed);
    const error = first.error;
    message = typeof error === "string" ? error : str(asObj(error).message) || str(first.message) || str(first.detail);
  } catch { message = /^\s*</.test(raw) ? "" : raw.trim(); }
  if (secret) message = message.split(secret).join("[redacted]");
  return message ? message.slice(0, 500) : undefined;
}

function makeUpstreamHeaders(profile: ProviderProfile, secret?: string): Headers {
  const headers = new Headers({ "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": `Model-Bridge/${APP_VERSION} (Claude Desktop gateway)` });
  if (profile.auth === "bearer" && secret) headers.set("authorization", `Bearer ${secret}`);
  if (profile.auth === "x-api-key" && secret) headers.set("x-api-key", secret);
  if (profile.auth === "google-api-key" && secret) headers.set("x-goog-api-key", secret);
  for (const [name, value] of Object.entries(profile.headers ?? {})) if (!BLOCKED_HEADERS.has(name.toLowerCase())) headers.set(name, value);
  return headers;
}

function copyAnthropicHeaders(incoming: IncomingHttpHeaders | undefined, headers: Headers): void {
  const version = incoming?.["anthropic-version"];
  headers.set("anthropic-version", typeof version === "string" ? version : "2023-06-01");
  for (const [name, value] of Object.entries(incoming ?? {})) if (name.startsWith("anthropic-") && name !== "anthropic-version" && typeof value === "string") headers.set(name, value);
}

function buildEndpoint(profile: ProviderProfile, route: ModelRoute, streaming: boolean): URL {
  const base = validateBaseUrl(profile.upstreamBaseUrl);
  const path = base.pathname.replace(/\/+$/, "");
  const url = new URL(base);
  url.pathname = path || "/";
  const suffix = profile.apiFormat === "anthropic" ? "messages" : profile.apiFormat === "openai" ? "chat/completions" : profile.apiFormat === "responses" ? "responses" : "";
  if (suffix) {
    if (path.toLowerCase().endsWith(`/${suffix}`)) return url;
    url.pathname = /\/v\d+$/i.test(path) ? `${path}/${suffix}` : `${path}/v1/${suffix}`;
    return url;
  }
  const action = streaming ? "streamGenerateContent" : "generateContent";
  const model = route.upstreamModelId.replace(/^\/+/, "");
  const modelPath = model.startsWith("models/") || model.startsWith("tunedModels/") ? model : `models/${model}`;
  const root = path.replace(/\/(?:models|tunedModels)(?:\/.*)?$/i, "");
  url.pathname = `${/\/v\d+(?:beta\d*)?$/i.test(root) ? root : `${root}/v1beta`}/${modelPath}:${action}`;
  if (streaming) url.searchParams.set("alt", "sse");
  return url;
}

function discoveryEndpoint(options: DiscoveryOptions): URL {
  const url = validateBaseUrl(options.upstreamBaseUrl); const path = url.pathname.replace(/\/+$/, "");
  if (options.apiFormat === "google") {
    const root = path.replace(/\/(?:models|tunedModels)(?:\/.*)?$/i, "");
    url.pathname = `${/\/v\d+(?:beta\d*)?$/i.test(root) ? root : `${root}/v1beta`}/models`;
    url.searchParams.set("pageSize", "1000");
    return url;
  }
  if (/\/models$/i.test(path)) return url;
  const trimmed = path.replace(/\/(?:chat\/completions|responses|messages)$/i, "");
  url.pathname = /\/v\d+(?:beta\d*)?$/i.test(trimmed) || trimmed !== path ? `${trimmed}/models` : `${path}/v1/models`;
  return url;
}

function retryDelay(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 10_000);
  return Math.min(500 * 2 ** attempt, 8_000);
}
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}
function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)); }

function authorize(request: IncomingMessage, token: string): boolean {
  const authorization = request.headers.authorization;
  const key = request.headers["x-api-key"];
  const supplied = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : typeof key === "string" ? key : "";
  const provided = Buffer.from(supplied); const expected = Buffer.from(token);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
function sendAuthError(response: ServerResponse): void { response.setHeader("www-authenticate", "Bearer"); sendJson(response, 401, anthroError("authentication_error", "A valid local gateway key is required.")); }
async function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) { const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += buffer.length; if (size > limit) throw new BodyTooLargeError(); chunks.push(buffer); }
  return Buffer.concat(chunks, size);
}
class BodyTooLargeError extends Error {}
function copyResponseHeaders(source: Headers, target: ServerResponse): void {
  for (const name of ["content-type", "cache-control", "retry-after", "x-should-retry", "request-id", "anthropic-request-id"]) { const value = source.get(name); if (value !== null) target.setHeader(name, value); }
  for (const [name, value] of source.entries()) if (name.startsWith("anthropic-ratelimit-")) target.setHeader(name, value);
}
function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  if (response.destroyed || response.writableEnded) return;
  const data = JSON.stringify(payload); response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(data), "cache-control": "no-store" }); response.end(data);
}
function sendText(response: ServerResponse, status: number, text: string): void {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8", "content-length": Buffer.byteLength(text), "cache-control": "no-store" }); response.end(text);
}
export function validateBaseUrl(value: string): URL {
  let url: URL; try { url = new URL(value); } catch { throw new Error("Provider API URL must be an absolute URL."); }
  if (url.username || url.password || url.search || url.hash) throw new Error("Provider API URL cannot contain credentials, query parameters, or a fragment.");
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, ""); const version = isIP(host);
  const loopback = host === "localhost" || host.endsWith(".localhost") || (version === 4 && host.startsWith("127.")) || host === "::1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) throw new Error("Remote providers must use HTTPS. Plain HTTP is allowed only for loopback providers.");
  return url;
}
