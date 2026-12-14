import { randomUUID } from "node:crypto";
import type { ApiFormat, ModelRoute } from "./config";

export type Obj = Record<string, unknown>;
export type TranslatedFormat = Exclude<ApiFormat, "anthropic">;
export type Emit = (event: string, data: unknown) => void;
export interface Usage { inputTokens: number; outputTokens: number; cacheReadTokens: number; }
export class UpstreamStreamError extends Error {}

const REASONING_MODEL = /^(?:[\w.-]+\/)?(?:gpt-5|o[134])(?:[-./:]|$)/i;
const GEMINI_THINKING_MODEL = /^(?:models\/)?gemini-(?:2\.5|[3-9])/i;
const GEMINI_BUDGET_MODEL = /^(?:models\/)?gemini-2\.5/i;
const GEMINI_SCHEMA_KEYS = new Set(["type", "format", "title", "description", "nullable", "enum", "maxItems", "minItems", "properties", "required", "minProperties", "maxProperties", "minLength", "maxLength", "pattern", "example", "anyOf", "propertyOrdering", "default", "items", "minimum", "maximum"]);
const GEMINI_FORMATS = new Set(["date-time", "float", "double", "int32", "int64"]);

// Gemini returns a signature with each function call and expects it back on the next turn.
// Claude Desktop cannot carry it, so it is kept here against the tool-use id for the life of the process.
const signatures = new Map<string, string>();
function rememberSignature(id: string, signature: unknown): void {
  if (typeof signature !== "string" || !signature) return;
  if (signatures.size >= 4000) { const oldest = signatures.keys().next().value; if (oldest !== undefined) signatures.delete(oldest); }
  signatures.set(id, signature);
}

export function isObj(value: unknown): value is Obj { return typeof value === "object" && value !== null && !Array.isArray(value); }
export function asObj(value: unknown): Obj { return isObj(value) ? value : {}; }
export function array(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
export function str(value: unknown): string { return typeof value === "string" ? value : ""; }
export function num(value: unknown): number | undefined { return typeof value === "number" && Number.isFinite(value) ? value : undefined; }
export function anthroError(type: string, message: string): Obj { return { type: "error", error: { type, message } }; }
export function wantsThinking(body: Obj): boolean { const type = asObj(body.thinking).type; return type === "enabled" || type === "adaptive"; }

export function estimateInputTokens(body: Obj): number {
  // The bytes of an attached image or document are not text: a screenshot would count as tens of thousands of tokens.
  const text = JSON.stringify({ system: body.system, messages: body.messages, tools: body.tools ?? [] }, function (this: unknown, key: string, value: unknown) {
    return key === "data" && typeof value === "string" && asObj(this).type === "base64" ? "" : value;
  });
  const images = (text.match(/"type"\s*:\s*"image"/g) || []).length;
  return Math.max(1, Math.ceil(text.length / 4) + images * 256);
}

export function usageJson(usage: Usage): Obj {
  return { input_tokens: usage.inputTokens, output_tokens: usage.outputTokens, cache_creation_input_tokens: 0, cache_read_input_tokens: usage.cacheReadTokens };
}

// ---------- request translation ----------

export function toProviderRequest(format: TranslatedFormat, body: Obj, route: ModelRoute, streaming: boolean, includeUsage = true): Obj {
  if (format === "openai") return toOpenAiChat(body, route, streaming, includeUsage);
  if (format === "responses") return toOpenAiResponses(body, route, streaming);
  return toGemini(body, route);
}

function blocksOf(message: Obj): Obj[] {
  const content = message.content;
  if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
  return array(content).map(asObj);
}

function textFrom(value: unknown): string {
  if (typeof value === "string") return value;
  return array(value).map((item) => { const part = asObj(item); return part.type === "text" ? str(part.text) : ""; }).filter(Boolean).join("\n");
}

/** Client tools only. Server tools (web search, tool search) have a versioned `type` and no schema to translate. */
function functionTools(value: unknown): Obj[] {
  return array(value).map(asObj).filter((tool) => str(tool.name).length > 0 && (tool.type === undefined || tool.type === "custom"));
}

function resultContent(value: unknown): { text: string; images: Obj[] } {
  if (typeof value === "string") return { text: value, images: [] };
  const texts: string[] = []; const images: Obj[] = [];
  for (const item of array(value)) {
    const part = asObj(item);
    if (part.type === "text" && typeof part.text === "string") texts.push(part.text);
    else if (part.type === "image") images.push(asObj(part.source));
    else if (part.type === "tool_reference" && typeof part.tool_name === "string") texts.push(`Tool available: ${part.tool_name}`);
  }
  return { text: texts.join("\n"), images };
}

function resultText(result: { text: string; images: Obj[] }): string {
  return result.text || (result.images.length ? "(see the attached image)" : "(no output)");
}

function toImageUrl(sourceValue: unknown): string | undefined {
  const source = asObj(sourceValue);
  if (source.type === "base64" && typeof source.data === "string") return `data:${str(source.media_type) || "image/png"};base64,${source.data}`;
  if (source.type === "url" && typeof source.url === "string") return source.url;
  return undefined;
}

function effortFrom(body: Obj): "low" | "medium" | "high" | undefined {
  const effort = str(asObj(body.output_config).effort);
  if (effort === "low" || effort === "medium") return effort;
  if (effort === "high" || effort === "xhigh" || effort === "max") return "high";
  const budget = num(asObj(body.thinking).budget_tokens);
  if (budget === undefined) return undefined;
  return budget >= 8192 ? "high" : budget >= 4096 ? "medium" : "low";
}

function toOpenAiChat(body: Obj, route: ModelRoute, streaming: boolean, includeUsage: boolean): Obj {
  const messages: Obj[] = [];
  const system = textFrom(body.system);
  if (system) messages.push({ role: "system", content: system });
  for (const item of array(body.messages)) {
    const message = asObj(item); const blocks = blocksOf(message);
    if (message.role === "assistant") {
      const text = blocks.filter((block) => block.type === "text").map((block) => str(block.text)).join("");
      const toolCalls = blocks.filter((block) => block.type === "tool_use").map((block) => ({ id: str(block.id) || `call_${randomUUID()}`, type: "function", function: { name: str(block.name) || "tool", arguments: JSON.stringify(block.input ?? {}) } }));
      if (text || toolCalls.length) messages.push({ role: "assistant", content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
      continue;
    }
    // Tool results must directly follow the assistant turn, so they are emitted before the user's own parts.
    const parts: Obj[] = [];
    for (const block of blocks) {
      if (block.type === "tool_result") {
        const result = resultContent(block.content);
        messages.push({ role: "tool", tool_call_id: str(block.tool_use_id), content: resultText(result) });
        for (const image of result.images) { const url = toImageUrl(image); if (url) parts.push({ type: "image_url", image_url: { url } }); }
      } else if (block.type === "text" && typeof block.text === "string") parts.push({ type: "text", text: block.text });
      else if (block.type === "image") { const url = toImageUrl(block.source); if (url) parts.push({ type: "image_url", image_url: { url } }); }
      else if (block.type === "document") parts.push({ type: "text", text: "[A document attachment was omitted: this provider format cannot receive it.]" });
    }
    if (parts.length) messages.push({ role: "user", content: parts.every((part) => part.type === "text") ? parts.map((part) => str(part.text)).join("\n") : parts });
  }
  const result: Obj = { model: route.upstreamModelId, messages, stream: streaming };
  if (streaming && includeUsage) result.stream_options = { include_usage: true };
  const reasoningModel = REASONING_MODEL.test(route.upstreamModelId);
  const maxTokens = num(body.max_tokens);
  if (maxTokens !== undefined) { if (reasoningModel) result.max_completion_tokens = maxTokens; else result.max_tokens = maxTokens; }
  const temperature = num(body.temperature); if (temperature !== undefined && !reasoningModel) result.temperature = temperature;
  const topP = num(body.top_p); if (topP !== undefined && !reasoningModel) result.top_p = topP;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length) result.stop = body.stop_sequences;
  const tools = functionTools(body.tools);
  if (tools.length) result.tools = tools.map((tool) => ({ type: "function", function: { name: tool.name, description: str(tool.description), parameters: tool.input_schema ?? { type: "object", properties: {} } } }));
  if (isObj(body.tool_choice) && tools.length) {
    const choice = body.tool_choice;
    if (choice.type === "auto") result.tool_choice = "auto";
    else if (choice.type === "any") result.tool_choice = "required";
    else if (choice.type === "none") result.tool_choice = "none";
    else if (choice.type === "tool") result.tool_choice = { type: "function", function: { name: choice.name } };
    if (typeof choice.disable_parallel_tool_use === "boolean") result.parallel_tool_calls = !choice.disable_parallel_tool_use;
  }
  const effort = effortFrom(body);
  if (effort && reasoningModel) result.reasoning_effort = effort;
  return result;
}

function toOpenAiResponses(body: Obj, route: ModelRoute, streaming: boolean): Obj {
  const input: Obj[] = [];
  for (const item of array(body.messages)) {
    const message = asObj(item); const assistant = message.role === "assistant";
    let content: Obj[] = [];
    const flush = () => { if (content.length) { input.push({ role: assistant ? "assistant" : "user", content }); content = []; } };
    for (const block of blocksOf(message)) {
      if (block.type === "text" && typeof block.text === "string") content.push({ type: assistant ? "output_text" : "input_text", text: block.text });
      else if (block.type === "image" && !assistant) { const url = toImageUrl(block.source); if (url) content.push({ type: "input_image", image_url: url }); }
      else if (block.type === "tool_use" && assistant) { flush(); input.push({ type: "function_call", call_id: str(block.id) || `call_${randomUUID()}`, name: str(block.name) || "tool", arguments: JSON.stringify(block.input ?? {}) }); }
      else if (block.type === "tool_result" && !assistant) {
        const result = resultContent(block.content);
        input.push({ type: "function_call_output", call_id: str(block.tool_use_id), output: resultText(result) });
        for (const image of result.images) { const url = toImageUrl(image); if (url) content.push({ type: "input_image", image_url: url }); }
      }
    }
    flush();
  }
  const result: Obj = { model: route.upstreamModelId, input, stream: streaming, store: false };
  const instructions = textFrom(body.system); if (instructions) result.instructions = instructions;
  const reasoningModel = REASONING_MODEL.test(route.upstreamModelId);
  const maxTokens = num(body.max_tokens); if (maxTokens !== undefined) result.max_output_tokens = maxTokens;
  const temperature = num(body.temperature); if (temperature !== undefined && !reasoningModel) result.temperature = temperature;
  const topP = num(body.top_p); if (topP !== undefined && !reasoningModel) result.top_p = topP;
  const tools = functionTools(body.tools);
  if (tools.length) result.tools = tools.map((tool) => ({ type: "function", name: tool.name, description: str(tool.description), parameters: tool.input_schema ?? { type: "object", properties: {} }, strict: false }));
  if (isObj(body.tool_choice) && tools.length) {
    const choice = body.tool_choice;
    if (choice.type === "auto") result.tool_choice = "auto";
    else if (choice.type === "any") result.tool_choice = "required";
    else if (choice.type === "none") result.tool_choice = "none";
    else if (choice.type === "tool") result.tool_choice = { type: "function", name: choice.name };
    if (typeof choice.disable_parallel_tool_use === "boolean") result.parallel_tool_calls = !choice.disable_parallel_tool_use;
  }
  const effort = effortFrom(body);
  if (reasoningModel && (effort || wantsThinking(body))) result.reasoning = { ...(effort ? { effort } : {}), ...(wantsThinking(body) ? { summary: "auto" } : {}) };
  return result;
}

/** Gemini accepts an OpenAPI subset. Unknown keywords such as $schema are rejected, so only known ones are kept. */
export function geminiSchema(value: unknown, depth = 0): Obj {
  const source = asObj(value); const out: Obj = {};
  if (depth > 24) return { type: "object" };
  for (const [key, entry] of Object.entries(source)) {
    if (key === "const") { if (typeof entry === "string") out.enum = [entry]; continue; }
    if (key === "anyOf" || key === "oneOf") { const options = array(entry).map((option) => geminiSchema(option, depth + 1)); if (options.length) out.anyOf = options; continue; }
    if (!GEMINI_SCHEMA_KEYS.has(key)) continue;
    if (key === "type") {
      if (Array.isArray(entry)) { const types = entry.filter((type) => type !== "null"); if (types.length !== entry.length) out.nullable = true; out.type = typeof types[0] === "string" ? types[0] : "string"; }
      else if (typeof entry === "string") out.type = entry;
    } else if (key === "properties") { const properties: Obj = {}; for (const [name, schema] of Object.entries(asObj(entry))) properties[name] = geminiSchema(schema, depth + 1); out.properties = properties; }
    else if (key === "items") out.items = geminiSchema(entry, depth + 1);
    else if (key === "format") { if (typeof entry === "string" && GEMINI_FORMATS.has(entry)) out.format = entry; }
    else if (key === "enum") { const values = array(entry).filter((item): item is string => typeof item === "string"); if (values.length) out.enum = values; }
    else out[key] = entry;
  }
  if (out.type === undefined && out.anyOf === undefined) out.type = out.properties ? "object" : out.items ? "array" : out.enum ? "string" : "string";
  if (out.enum && out.type !== "string") delete out.enum;
  if (out.type === "array" && out.items === undefined) out.items = { type: "string" };
  if (Array.isArray(out.required)) { const known = asObj(out.properties); const required = out.required.filter((name) => typeof name === "string" && name in known); if (required.length) out.required = required; else delete out.required; }
  return out;
}

function toGemini(body: Obj, route: ModelRoute): Obj {
  const contents: Obj[] = [];
  const toolNames = new Map<string, string>();
  for (const item of array(body.messages)) {
    const message = asObj(item); const assistant = message.role === "assistant";
    const parts: Obj[] = [];
    for (const block of blocksOf(message)) {
      if (block.type === "text" && typeof block.text === "string" && block.text) parts.push({ text: block.text });
      else if (block.type === "image") { const image = asObj(block.source); if (image.type === "base64" && typeof image.data === "string") parts.push({ inlineData: { mimeType: str(image.media_type) || "image/png", data: image.data } }); }
      else if (block.type === "tool_use" && assistant) {
        const id = str(block.id); const name = str(block.name) || "tool"; toolNames.set(id, name);
        const signature = signatures.get(id);
        parts.push({ functionCall: { name, args: isObj(block.input) ? block.input : {} }, ...(signature ? { thoughtSignature: signature } : {}) });
      } else if (block.type === "tool_result" && !assistant) {
        const result = resultContent(block.content);
        parts.push({ functionResponse: { name: toolNames.get(str(block.tool_use_id)) || "tool", response: { content: resultText(result) } } });
        for (const image of result.images) if (image.type === "base64" && typeof image.data === "string") parts.push({ inlineData: { mimeType: str(image.media_type) || "image/png", data: image.data } });
      }
    }
    if (parts.length) contents.push({ role: assistant ? "model" : "user", parts });
  }
  const generationConfig: Obj = {};
  const maxTokens = num(body.max_tokens); if (maxTokens !== undefined) generationConfig.maxOutputTokens = maxTokens;
  const temperature = num(body.temperature); if (temperature !== undefined) generationConfig.temperature = temperature;
  const topP = num(body.top_p); if (topP !== undefined) generationConfig.topP = topP;
  const topK = num(body.top_k); if (topK !== undefined) generationConfig.topK = topK;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length) generationConfig.stopSequences = body.stop_sequences.slice(0, 5);
  if (wantsThinking(body) && GEMINI_THINKING_MODEL.test(route.upstreamModelId)) {
    const budget = num(asObj(body.thinking).budget_tokens);
    generationConfig.thinkingConfig = { includeThoughts: true, ...(budget !== undefined && GEMINI_BUDGET_MODEL.test(route.upstreamModelId) ? { thinkingBudget: budget } : {}) };
  }
  const result: Obj = { contents, generationConfig };
  const system = textFrom(body.system); if (system) result.systemInstruction = { parts: [{ text: system }] };
  const tools = functionTools(body.tools);
  if (tools.length) result.tools = [{ functionDeclarations: tools.map((tool) => ({ name: tool.name, description: str(tool.description), parameters: geminiSchema(tool.input_schema ?? { type: "object", properties: {} }) })) }];
  if (isObj(body.tool_choice) && tools.length) {
    const choice = body.tool_choice;
    const mode = choice.type === "any" || choice.type === "tool" ? "ANY" : choice.type === "none" ? "NONE" : "AUTO";
    result.toolConfig = { functionCallingConfig: { mode, ...(choice.type === "tool" && typeof choice.name === "string" ? { allowedFunctionNames: [choice.name] } : {}) } };
  }
  return result;
}

// ---------- usage ----------

function openAiUsage(value: unknown): Usage | undefined {
  const usage = asObj(value); const prompt = num(usage.prompt_tokens); const completion = num(usage.completion_tokens);
  if (prompt === undefined && completion === undefined) return undefined;
  const cached = num(asObj(usage.prompt_tokens_details).cached_tokens) ?? 0;
  return { inputTokens: Math.max(0, (prompt ?? 0) - cached), outputTokens: completion ?? 0, cacheReadTokens: cached };
}
function responsesUsage(value: unknown): Usage | undefined {
  const usage = asObj(value); const input = num(usage.input_tokens); const output = num(usage.output_tokens);
  if (input === undefined && output === undefined) return undefined;
  const cached = num(asObj(usage.input_tokens_details).cached_tokens) ?? 0;
  return { inputTokens: Math.max(0, (input ?? 0) - cached), outputTokens: output ?? 0, cacheReadTokens: cached };
}
function geminiUsage(value: unknown): Usage | undefined {
  const usage = asObj(value); const prompt = num(usage.promptTokenCount);
  if (prompt === undefined) return undefined;
  const cached = num(usage.cachedContentTokenCount) ?? 0;
  return { inputTokens: Math.max(0, prompt - cached), outputTokens: (num(usage.candidatesTokenCount) ?? 0) + (num(usage.thoughtsTokenCount) ?? 0), cacheReadTokens: cached };
}

// ---------- complete (non-streaming) responses ----------

export function normalizeProviderResponse(format: TranslatedFormat, value: unknown, route: ModelRoute, estimatedInput: number): { message: Obj; usage: Usage } {
  const root = asObj(value); const content: Obj[] = [];
  let stop = "end_turn"; let usage: Usage | undefined; let id = "";
  if (format === "openai") {
    const choice = asObj(array(root.choices)[0]); const message = asObj(choice.message);
    if (typeof message.content === "string" && message.content) content.push({ type: "text", text: message.content });
    else for (const item of array(message.content)) { const part = asObj(item); if (typeof part.text === "string" && part.text) content.push({ type: "text", text: part.text }); }
    for (const item of array(message.tool_calls)) { const call = asObj(item); const fn = asObj(call.function); content.push({ type: "tool_use", id: str(call.id) || `toolu_${randomUUID()}`, name: str(fn.name) || "tool", input: parseJsonObject(fn.arguments) }); }
    if (!content.length && typeof message.refusal === "string" && message.refusal) content.push({ type: "text", text: message.refusal });
    stop = mapOpenAiStop(str(choice.finish_reason)); usage = openAiUsage(root.usage); id = str(root.id);
  } else if (format === "responses") {
    for (const itemValue of array(root.output)) {
      const item = asObj(itemValue);
      if (item.type === "message") for (const partValue of array(item.content)) { const part = asObj(partValue); if (typeof part.text === "string" && (part.type === "output_text" || part.type === "refusal")) content.push({ type: "text", text: part.text }); }
      if (item.type === "function_call") content.push({ type: "tool_use", id: str(item.call_id) || str(item.id) || `toolu_${randomUUID()}`, name: str(item.name) || "tool", input: parseJsonObject(item.arguments) });
    }
    if (root.status === "incomplete") stop = "max_tokens";
    usage = responsesUsage(root.usage); id = str(root.id);
  } else {
    const candidate = asObj(array(root.candidates)[0]);
    for (const partValue of array(asObj(candidate.content).parts)) {
      const part = asObj(partValue);
      if (typeof part.text === "string" && part.text && part.thought !== true) content.push({ type: "text", text: part.text });
      if (isObj(part.functionCall)) { const toolId = `toolu_${randomUUID()}`; rememberSignature(toolId, part.thoughtSignature); content.push({ type: "tool_use", id: toolId, name: str(part.functionCall.name) || "tool", input: isObj(part.functionCall.args) ? part.functionCall.args : {} }); }
    }
    stop = mapGeminiStop(str(candidate.finishReason)); usage = geminiUsage(root.usageMetadata);
  }
  if (content.some((part) => part.type === "tool_use")) stop = "tool_use";
  const text = content.map((part) => str(part.text)).join("");
  const final = usage ?? { inputTokens: estimatedInput, outputTokens: Math.ceil(text.length / 4), cacheReadTokens: 0 };
  return { usage: final, message: { id: id || `msg_${randomUUID()}`, type: "message", role: "assistant", model: route.desktopModelId, content, stop_reason: stop, stop_sequence: null, usage: usageJson(final) } };
}

export function emitCompleteAsStream(message: Obj, emit: Emit): void {
  emit("message_start", { type: "message_start", message: { ...message, content: [], stop_reason: null } });
  let index = 0;
  for (const blockValue of array(message.content)) {
    const block = asObj(blockValue); const tool = block.type === "tool_use" || block.type === "server_tool_use";
    // Search results come whole, as the Anthropic API streams them.
    if (block.type === "web_search_tool_result") {
      emit("content_block_start", { type: "content_block_start", index, content_block: block });
      emit("content_block_stop", { type: "content_block_stop", index }); index++;
      continue;
    }
    emit("content_block_start", { type: "content_block_start", index, content_block: tool ? { type: block.type, id: block.id, name: block.name, input: {} } : { type: "text", text: "" } });
    emit("content_block_delta", { type: "content_block_delta", index, delta: tool ? { type: "input_json_delta", partial_json: JSON.stringify(block.input ?? {}) } : { type: "text_delta", text: str(block.text) } });
    emit("content_block_stop", { type: "content_block_stop", index }); index++;
  }
  emit("message_delta", { type: "message_delta", delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: message.usage });
  emit("message_stop", { type: "message_stop" });
}

// ---------- streaming ----------

interface ToolState { index: number; sentArgs: boolean; }

/** Turns one provider's SSE events into the Anthropic Messages event sequence. */
export class StreamAdapter {
  private nextIndex = 0;
  private open: { index: number; kind: "text" | "thinking" } | undefined;
  private readonly tools = new Map<string, ToolState>();
  private reported: Usage | undefined;
  private stopReason = "end_turn";
  private outputChars = 0;

  constructor(private readonly format: TranslatedFormat, private readonly route: ModelRoute, private readonly emit: Emit, private readonly options: { thinking: boolean; estimatedInput: number }) {}

  start(): void {
    const usage = usageJson({ inputTokens: this.options.estimatedInput, outputTokens: 0, cacheReadTokens: 0 });
    this.emit("message_start", { type: "message_start", message: { id: `msg_${randomUUID()}`, type: "message", role: "assistant", model: this.route.desktopModelId, content: [], stop_reason: null, stop_sequence: null, usage } });
  }

  feed(eventName: string, raw: string): void {
    if (!raw || raw === "[DONE]") return;
    let parsed: unknown; try { parsed = JSON.parse(raw); } catch { return; }
    const data = asObj(parsed);
    const failure = asObj(data.error);
    if (typeof failure.message === "string" && failure.message) throw new UpstreamStreamError(failure.message);
    if (this.format === "openai") this.feedChat(data);
    else if (this.format === "responses") this.feedResponses(eventName || str(data.type), data);
    else this.feedGemini(data);
  }

  finish(): Usage {
    this.closeOpen();
    for (const tool of new Set(this.tools.values())) this.emit("content_block_stop", { type: "content_block_stop", index: tool.index });
    const usage = this.reported ?? { inputTokens: this.options.estimatedInput, outputTokens: Math.ceil(this.outputChars / 4), cacheReadTokens: 0 };
    this.emit("message_delta", { type: "message_delta", delta: { stop_reason: this.tools.size ? "tool_use" : this.stopReason, stop_sequence: null }, usage: usageJson(usage) });
    this.emit("message_stop", { type: "message_stop" });
    return usage;
  }

  private closeOpen(): void {
    if (!this.open) return;
    this.emit("content_block_stop", { type: "content_block_stop", index: this.open.index }); this.open = undefined;
  }

  private write(kind: "text" | "thinking", text: string): void {
    if (!text || (kind === "thinking" && !this.options.thinking)) return;
    if (this.open?.kind !== kind) {
      this.closeOpen(); this.open = { index: this.nextIndex++, kind };
      this.emit("content_block_start", { type: "content_block_start", index: this.open.index, content_block: kind === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "", signature: "" } });
    }
    this.outputChars += text.length;
    this.emit("content_block_delta", { type: "content_block_delta", index: this.open.index, delta: kind === "text" ? { type: "text_delta", text } : { type: "thinking_delta", thinking: text } });
  }

  private tool(key: string, name: string, id: string): ToolState {
    const existing = this.tools.get(key); if (existing) return existing;
    this.closeOpen();
    const state: ToolState = { index: this.nextIndex++, sentArgs: false }; this.tools.set(key, state);
    this.emit("content_block_start", { type: "content_block_start", index: state.index, content_block: { type: "tool_use", id: id || `toolu_${randomUUID()}`, name: name || "tool", input: {} } });
    return state;
  }

  private args(state: ToolState, json: string): void {
    if (!json) return;
    state.sentArgs = true; this.outputChars += json.length;
    this.emit("content_block_delta", { type: "content_block_delta", index: state.index, delta: { type: "input_json_delta", partial_json: json } });
  }

  private feedChat(data: Obj): void {
    const choice = asObj(array(data.choices)[0]); const delta = asObj(choice.delta);
    this.write("thinking", str(delta.reasoning_content) || str(delta.reasoning));
    this.write("text", str(delta.content));
    for (const callValue of array(delta.tool_calls)) {
      const call = asObj(callValue); const fn = asObj(call.function);
      const state = this.tool(String(call.index ?? call.id ?? this.tools.size), str(fn.name), str(call.id));
      this.args(state, str(fn.arguments));
    }
    this.reported = openAiUsage(data.usage) ?? this.reported;
    if (choice.finish_reason) this.stopReason = mapOpenAiStop(str(choice.finish_reason));
  }

  private feedResponses(eventName: string, data: Obj): void {
    const item = asObj(data.item);
    if (eventName === "response.output_text.delta") this.write("text", str(data.delta));
    else if (eventName === "response.reasoning_summary_text.delta") this.write("thinking", str(data.delta));
    else if (eventName === "response.output_item.added" && item.type === "function_call") {
      const itemId = str(item.id); const callId = str(item.call_id) || itemId;
      const state = this.tool(itemId || callId, str(item.name), callId);
      if (callId) this.tools.set(callId, state);
    } else if (eventName === "response.function_call_arguments.delta") {
      const key = str(data.item_id) || str(data.call_id);
      this.args(this.tool(key, "tool", key), str(data.delta));
    } else if (eventName === "response.output_item.done" && item.type === "function_call") {
      const itemId = str(item.id); const callId = str(item.call_id) || itemId;
      const state = this.tool(itemId || callId, str(item.name), callId);
      if (!state.sentArgs) this.args(state, str(item.arguments) || "{}");
    } else if (eventName === "response.failed") throw new UpstreamStreamError(str(asObj(asObj(data.response).error).message) || "The provider reported a failed response.");
    const result = asObj(data.response);
    this.reported = responsesUsage(result.usage) ?? this.reported;
    if (eventName === "response.incomplete" || (eventName === "response.completed" && result.status === "incomplete")) this.stopReason = "max_tokens";
  }

  private feedGemini(data: Obj): void {
    const candidate = asObj(array(data.candidates)[0]);
    for (const partValue of array(asObj(candidate.content).parts)) {
      const part = asObj(partValue);
      if (typeof part.text === "string") this.write(part.thought === true ? "thinking" : "text", part.text);
      if (isObj(part.functionCall)) {
        const id = `toolu_${randomUUID()}`; rememberSignature(id, part.thoughtSignature);
        this.args(this.tool(id, str(part.functionCall.name), id), JSON.stringify(isObj(part.functionCall.args) ? part.functionCall.args : {}));
      }
    }
    this.reported = geminiUsage(data.usageMetadata) ?? this.reported;
    if (candidate.finishReason) this.stopReason = mapGeminiStop(str(candidate.finishReason));
  }
}

function parseJsonObject(value: unknown): Obj {
  if (isObj(value)) return value;
  if (typeof value !== "string") return {};
  try { const parsed: unknown = JSON.parse(value); return isObj(parsed) ? parsed : {}; } catch { return {}; }
}
function mapOpenAiStop(reason: string): string { return reason === "length" ? "max_tokens" : reason === "tool_calls" || reason === "function_call" ? "tool_use" : "end_turn"; }
function mapGeminiStop(reason: string): string { return reason === "MAX_TOKENS" ? "max_tokens" : "end_turn"; }
