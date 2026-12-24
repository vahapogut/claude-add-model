// Estimated cost of a request, and usage totals per day and model and per Claude Code session kept in a file.
// Only counts are stored, never prompts or answers. Imports nothing from Electron, so the smoke check can run it.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import type { ModelRoute, RequestLogEntry } from "./config";

export interface TokenCounts { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; outputTokens: number; }
export interface UsageRow extends TokenCounts {
  /** Local date, YYYY-MM-DD. */
  day: string;
  provider: string;
  model: string;
  requests: number;
  errors: number;
  /** USD. Absent when none of the requests had a price. */
  cost?: number;
}
/** What one Claude Code session has used, for its status line. */
export interface SessionUsage {
  /** USD. Absent when none of the requests had a price. */
  cost?: number;
  /** A request that used tokens had no price, so the session cost more than `cost`. */
  unpriced: boolean;
  /** Aliases of models whose latest request another model answered, each with that model's alias. Not saved. */
  answeredBy: Map<string, string>;
}
type Prices = Pick<ModelRoute, "inputPrice" | "outputPrice" | "cachedInputPrice">;
const KEEP_SESSIONS = 200;

/** Estimated cost in USD from prices per million tokens. Undefined when the model has no price. Cache writes are priced as input. */
export function requestCost(prices: Prices, tokens: TokenCounts): number | undefined {
  if (prices.inputPrice === undefined && prices.outputPrice === undefined) return undefined;
  const input = prices.inputPrice ?? 0;
  return ((tokens.inputTokens + tokens.cacheWriteTokens) * input + tokens.cacheReadTokens * (prices.cachedInputPrice ?? input) + tokens.outputTokens * (prices.outputPrice ?? 0)) / 1_000_000;
}

export class UsageHistory {
  private readonly byKey = new Map<string, UsageRow>();
  /** By session ID, the one used last at the end. */
  private readonly sessions = new Map<string, SessionUsage>();
  private readonly keepDays: number;
  private readonly saveDelayMs: number;
  private timer: NodeJS.Timeout | undefined;
  private dirty = false;

  constructor(private readonly path: string, options: { keepDays?: number; saveDelayMs?: number } = {}) {
    this.keepDays = options.keepDays ?? 365;
    this.saveDelayMs = options.saveDelayMs ?? 1500;
    this.load();
  }

  /** Adds one finished request to its day's totals and saves a moment later. */
  record(entry: RequestLogEntry): void {
    // No model of the user's answered it, so there is no model to count it for.
    if (entry.notRouted) return;
    const day = localDay(new Date(entry.time));
    const key = `${day}\n${entry.provider}\n${entry.model}`;
    let row = this.byKey.get(key);
    if (!row) { row = { day, provider: entry.provider, model: entry.model, requests: 0, errors: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }; this.byKey.set(key, row); }
    row.requests += 1;
    // 499 means the client stopped the request, which is not a failure.
    if (entry.status >= 400 && entry.status !== 499) row.errors += 1;
    row.inputTokens += entry.inputTokens; row.cacheReadTokens += entry.cacheReadTokens;
    row.cacheWriteTokens += entry.cacheWriteTokens; row.outputTokens += entry.outputTokens;
    if (entry.cost !== undefined) row.cost = (row.cost ?? 0) + entry.cost;
    if (entry.session) this.recordSession(entry.session, entry);
    this.dirty = true;
    if (!this.timer) { this.timer = setTimeout(() => this.flush(), this.saveDelayMs); this.timer.unref(); }
  }

  /** Oldest day first. */
  rows(): UsageRow[] {
    return [...this.byKey.values()].map((row) => ({ ...row })).sort((a, b) => a.day.localeCompare(b.day) || a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  }

  /** Undefined for a session no request was recorded for, or one dropped since for newer ones. */
  session(id: string): SessionUsage | undefined { return this.sessions.get(id); }

  clear(): void { this.byKey.clear(); this.sessions.clear(); this.dirty = true; this.flush(); }

  /** Writes pending changes now. A failed write is tried again after the next request. */
  flush(): void {
    clearTimeout(this.timer); this.timer = undefined;
    if (!this.dirty) return;
    this.dropOldDays();
    const temporaryPath = `${this.path}.${randomBytes(8).toString("hex")}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(temporaryPath, `${JSON.stringify({ version: 1, rows: this.rows(), sessions: this.savedSessions() })}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(temporaryPath, this.path);
      this.dirty = false;
    } catch { rmSync(temporaryPath, { force: true }); }
  }

  private recordSession(id: string, entry: RequestLogEntry): void {
    const session = this.sessions.get(id) ?? { unpriced: false, answeredBy: new Map<string, string>() };
    this.sessions.delete(id); this.sessions.set(id, session);
    for (const oldest of this.sessions.keys()) { if (this.sessions.size <= KEEP_SESSIONS) break; this.sessions.delete(oldest); }
    if (entry.cost !== undefined) session.cost = (session.cost ?? 0) + entry.cost;
    else if (entry.inputTokens + entry.cacheReadTokens + entry.cacheWriteTokens + entry.outputTokens > 0) session.unpriced = true;
    // An image description or a web search says nothing about who answers the model's own requests.
    if (entry.status >= 400 || entry.describedFor || entry.searchedFor) return;
    if (entry.fallbackFrom) session.answeredBy.set(entry.fallbackFrom, entry.model); else session.answeredBy.delete(entry.model);
  }

  private savedSessions(): unknown[] {
    return [...this.sessions].map(([id, { cost, unpriced }]) => ({ id, ...(cost !== undefined ? { cost } : {}), ...(unpriced ? { unpriced } : {}) }));
  }

  private load(): void {
    let saved: { rows?: unknown; sessions?: unknown } | null;
    try { saved = JSON.parse(readFileSync(this.path, "utf8")) as typeof saved; }
    catch { return; } // No file yet, or one that cannot be read: start empty.
    for (const item of Array.isArray(saved?.rows) ? saved.rows : []) {
      const row = parseRow(item);
      if (row) this.byKey.set(`${row.day}\n${row.provider}\n${row.model}`, row);
    }
    for (const item of Array.isArray(saved?.sessions) ? saved.sessions : []) {
      const session = parseSession(item);
      if (session) this.sessions.set(session.id, { ...(session.cost !== undefined ? { cost: session.cost } : {}), unpriced: session.unpriced, answeredBy: new Map() });
    }
    this.dropOldDays();
  }

  private dropOldDays(): void {
    const oldest = new Date(); oldest.setDate(oldest.getDate() - this.keepDays);
    const cutoff = localDay(oldest);
    for (const [key, row] of this.byKey) if (row.day < cutoff) this.byKey.delete(key);
  }
}

function parseRow(value: unknown): UsageRow | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { day, provider, model, requests, errors, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, cost } = value as Record<string, unknown>;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof provider !== "string" || typeof model !== "string") return undefined;
  if (!isCount(requests) || !isCount(errors) || !isCount(inputTokens) || !isCount(cacheReadTokens) || !isCount(cacheWriteTokens) || !isCount(outputTokens)) return undefined;
  return { day, provider, model, requests, errors, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, ...(isCount(cost) ? { cost } : {}) };
}

function parseSession(value: unknown): { id: string; cost: number | undefined; unpriced: boolean } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, cost, unpriced } = value as Record<string, unknown>;
  if (typeof id !== "string" || (cost !== undefined && !isCount(cost))) return undefined;
  return { id, cost, unpriced: unpriced === true };
}

function isCount(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 0; }

function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
