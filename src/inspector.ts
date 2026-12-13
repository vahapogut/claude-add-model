// The request inspector: while it is on, the gateway keeps what a request contained as text to read.
// Kept in memory only. Keys and credential headers are hidden, and base64 data is left out.
// Nothing here uses Electron, so the smoke script can load it.
import type { IncomingHttpHeaders } from "node:http";
import { CREDENTIAL_HEADER } from "./provider-list";
import { asObj, isObj, str, type Obj } from "./translate";

/** What one request contained. A section is empty when there is nothing to show. */
export interface RequestDetail {
  /** The request as the client sent it. */
  client: string;
  /** The request sent to each model tried, in order. */
  sent: string;
  /** What each provider answered, as it came. */
  received: string;
  /** What Model Bridge answered the client. A stream is put together into one message. */
  answer: string;
}

export interface TryInfo { model: string; upstreamModel: string; provider: string; secret?: string | undefined; }

export const MAX_SECTION_CHARS = 1_000_000;
const HIDDEN = "[hidden]";
const SECRET_HEADERS = new Set(["authorization", "proxy-authorization", "x-api-key", "x-goog-api-key", "api-key", "cookie", "set-cookie"]);
const BASE64_RUN = /[A-Za-z0-9+/]{2000,}={0,2}/g;
const count = (value: number) => value.toLocaleString("en-US");

/** Leaves out base64 data, then keeps the start and the end of a text longer than max. */
export function shorten(text: string, max = MAX_SECTION_CHARS): string {
  const lean = text.replace(BASE64_RUN, (run) => `[${count(run.length)} base64 characters left out]`);
  if (lean.length <= max) return lean;
  const head = Math.floor(max / 2);
  return `${lean.slice(0, head)}\n\n[… ${count(lean.length - max)} characters left out …]\n\n${lean.slice(lean.length - (max - head))}`;
}

/** Puts the events of an Anthropic message stream together into the message they describe. */
export function assembleMessage(events: unknown[]): Obj {
  let message: Obj = {};
  const blocks: Obj[] = []; const toolInput: string[] = [];
  for (const item of events) {
    const event = asObj(item); const index = typeof event.index === "number" ? event.index : 0;
    if (event.type === "message_start") message = { ...asObj(event.message) };
    else if (event.type === "content_block_start") blocks[index] = { ...asObj(event.content_block) };
    else if (event.type === "content_block_delta") {
      const block = (blocks[index] ??= {}); const delta = asObj(event.delta);
      if (delta.type === "text_delta") block.text = str(block.text) + str(delta.text);
      else if (delta.type === "thinking_delta") block.thinking = str(block.thinking) + str(delta.thinking);
      else if (delta.type === "signature_delta") block.signature = str(block.signature) + str(delta.signature);
      else if (delta.type === "input_json_delta") toolInput[index] = (toolInput[index] ?? "") + str(delta.partial_json);
    } else if (event.type === "message_delta") {
      Object.assign(message, asObj(event.delta));
      message.usage = { ...asObj(message.usage), ...asObj(event.usage) };
    } else if (event.type === "error") message.error = event.error;
  }
  toolInput.forEach((json, index) => { const block = blocks[index]; if (block && json) { try { block.input = JSON.parse(json); } catch { block.input = json; } } });
  message.content = blocks.filter(Boolean);
  return message;
}

/** Collects one request while it passes through the gateway. Text is only built when the request is logged. */
export class Trace {
  private readonly tries: TryTrace[] = [];
  private answer = "";
  private events: unknown[] | undefined;
  private streamStatus = 0;

  constructor(private readonly method: string, private readonly path: string, private readonly headers: IncomingHttpHeaders, private readonly body: unknown) {}

  startTry(info: TryInfo): TryTrace { const tried = new TryTrace(info); this.tries.push(tried); return tried; }

  /** A complete JSON answer: a message, or the error sent instead. */
  answerJson(status: number, body: unknown): void { this.events = undefined; this.answer = exchange(`HTTP ${status}`, [["content-type", "application/json"]], bodyText(body)); }
  /** The client is sent a stream; each event written to it is passed to answerEvent. */
  answerStream(status: number): void { this.streamStatus = status; this.events = []; }
  answerEvent(data: unknown): void { this.events?.push(data); }
  /** An answer passed on as it came from an Anthropic-format provider. */
  answerAsReceived(status: number, contentType: string, text: string): void {
    if (contentType.includes("text/event-stream")) { this.answerStream(status); this.events = parseEvents(text); }
    else { let body: unknown = text; try { body = JSON.parse(text); } catch { /* shown as text */ } this.answerJson(status, body); }
  }

  detail(): RequestDetail {
    const answer = this.events ? exchange(`HTTP ${this.streamStatus}`, [["content-type", "text/event-stream"]], bodyText(assembleMessage(this.events))) : this.answer;
    return {
      client: shorten(exchange(`${this.method} ${this.path}`, headerList(this.headers), bodyText(this.body))),
      sent: shorten(this.tries.map((tried) => tried.sentText()).filter(Boolean).join("\n\n")),
      received: shorten(this.tries.map((tried) => tried.receivedText()).filter(Boolean).join("\n\n")),
      answer: shorten(answer)
    };
  }
}

/** One model tried for a request. A retry replaces what the attempt before it sent and received. */
export class TryTrace {
  private request?: { url: string; headers: [string, string][]; body: unknown };
  private answer: { status: number; headers: [string, string][]; text: string; dropped: number } | undefined;
  private refusal?: string;
  private status = 0;
  private attempts = 0;
  private readonly decoder = new TextDecoder();

  constructor(private readonly info: TryInfo) {}

  sent(url: URL, headers: Headers, body: unknown): void { this.request = { url: url.toString(), headers: [...headers.entries()], body }; this.answer = undefined; }
  received(status: number, headers?: Headers, text = ""): void { this.answer = { status, headers: headers ? [...headers.entries()] : [], text: "", dropped: 0 }; this.push(text); }
  /** Adds a piece of the provider's answer; past the section limit only its length is counted. */
  push(chunk: string | Uint8Array): void {
    if (!this.answer) return;
    const text = typeof chunk === "string" ? chunk : this.decoder.decode(chunk, { stream: true });
    const room = MAX_SECTION_CHARS - this.answer.text.length;
    this.answer.text += text.slice(0, Math.max(0, room));
    this.answer.dropped += Math.max(0, text.length - Math.max(0, room));
  }
  /** The gateway did not send the request to this model. */
  refuse(reason: string): void { this.refusal = reason; }
  finish(status: number, attempts: number): void { this.status = status; this.attempts = attempts; }
  /** The provider's answer as kept so far. */
  text(): string { return this.answer?.text ?? ""; }

  sentText(): string {
    if (this.refusal) return `${this.heading()}\n${this.refusal}`;
    if (!this.request) return "";
    return `${this.heading()}\n${this.redact(exchange(`POST ${this.request.url}`, this.request.headers, bodyText(this.request.body)))}`;
  }
  receivedText(): string {
    if (!this.answer) return "";
    const { status, headers, text, dropped } = this.answer;
    const body = bodyText(text) + (dropped ? `\n\n[… ${count(dropped)} more characters not kept …]` : "");
    return `${this.heading()}\n${this.redact(exchange(status ? `HTTP ${status}` : "No answer", headers, body, false))}`;
  }

  private heading(): string {
    const { model, upstreamModel, provider } = this.info;
    const result = this.refusal ? "not sent" : this.status ? `HTTP ${this.status}` : "no answer";
    return `── ${model} (${upstreamModel}) on ${provider} · ${result}${this.attempts > 1 ? ` · ${this.attempts} attempts` : ""} ──`;
  }
  private redact(text: string): string { return this.info.secret ? text.split(this.info.secret).join("[redacted]") : text; }
}

/** A first line, its headers sorted by name with secret values hidden, a blank line, then the body. */
function exchange(first: string, headers: Iterable<[string, string]>, body: string, isRequest = true): string {
  const lines = [...headers].map(([name, value]) => [name.toLowerCase(), value] as const).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}: ${SECRET_HEADERS.has(name) || (isRequest && CREDENTIAL_HEADER.test(name)) ? HIDDEN : value}`);
  return `${[first, ...lines].join("\n")}${body ? `\n\n${body}` : ""}`;
}

function headerList(headers: IncomingHttpHeaders): [string, string][] {
  return Object.entries(headers).filter((entry): entry is [string, string | string[]] => entry[1] !== undefined).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : value]);
}

/** JSON is shown indented; other text as it is. */
function bodyText(value: unknown): string {
  if (typeof value === "string") { try { const parsed: unknown = JSON.parse(value); if (isObj(parsed) || Array.isArray(parsed)) return JSON.stringify(parsed, null, 2); } catch { /* not JSON */ } return value; }
  return value === undefined ? "" : JSON.stringify(value, null, 2);
}

function parseEvents(text: string): unknown[] {
  const events: unknown[] = [];
  for (const frame of text.replace(/\r\n/g, "\n").split("\n\n")) {
    const data = frame.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
    if (!data) continue;
    try { events.push(JSON.parse(data)); } catch { /* not an event */ }
  }
  return events;
}

/** The latest requests' contents, newest last, within a count and a size in characters. */
export class InspectorStore {
  private readonly entries = new Map<string, RequestDetail>();
  private chars = 0;

  constructor(private readonly limits = { maxEntries: 50, maxChars: 20_000_000 }) {}

  add(id: string, detail: RequestDetail): void {
    this.entries.set(id, detail); this.chars += size(detail);
    for (const [oldest, kept] of this.entries) {
      if (this.entries.size <= 1 || (this.entries.size <= this.limits.maxEntries && this.chars <= this.limits.maxChars)) break;
      this.entries.delete(oldest); this.chars -= size(kept);
    }
  }
  get(id: string): RequestDetail | undefined { return this.entries.get(id); }
  has(id: string): boolean { return this.entries.has(id); }
  clear(): void { this.entries.clear(); this.chars = 0; }
}

function size(detail: RequestDetail): number { return detail.client.length + detail.sent.length + detail.received.length + detail.answer.length; }
