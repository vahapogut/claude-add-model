// Estimated cost of a request, and usage totals per day and model kept in a file.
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
type Prices = Pick<ModelRoute, "inputPrice" | "outputPrice" | "cachedInputPrice">;

/** Estimated cost in USD from prices per million tokens. Undefined when the model has no price. Cache writes are priced as input. */
export function requestCost(prices: Prices, tokens: TokenCounts): number | undefined {
  if (prices.inputPrice === undefined && prices.outputPrice === undefined) return undefined;
  const input = prices.inputPrice ?? 0;
  return ((tokens.inputTokens + tokens.cacheWriteTokens) * input + tokens.cacheReadTokens * (prices.cachedInputPrice ?? input) + tokens.outputTokens * (prices.outputPrice ?? 0)) / 1_000_000;
}

export class UsageHistory {
  private readonly byKey = new Map<string, UsageRow>();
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
    this.dirty = true;
    if (!this.timer) { this.timer = setTimeout(() => this.flush(), this.saveDelayMs); this.timer.unref(); }
  }

  /** Oldest day first. */
  rows(): UsageRow[] {
    return [...this.byKey.values()].map((row) => ({ ...row })).sort((a, b) => a.day.localeCompare(b.day) || a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  }

  clear(): void { this.byKey.clear(); this.dirty = true; this.flush(); }

  /** Writes pending changes now. A failed write is tried again after the next request. */
  flush(): void {
    clearTimeout(this.timer); this.timer = undefined;
    if (!this.dirty) return;
    this.dropOldDays();
    const temporaryPath = `${this.path}.${randomBytes(8).toString("hex")}.tmp`;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(temporaryPath, `${JSON.stringify({ version: 1, rows: this.rows() })}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(temporaryPath, this.path);
      this.dirty = false;
    } catch { rmSync(temporaryPath, { force: true }); }
  }

  private load(): void {
    let rows: unknown;
    try { rows = (JSON.parse(readFileSync(this.path, "utf8")) as { rows?: unknown } | null)?.rows; }
    catch { return; } // No file yet, or one that cannot be read: start empty.
    if (!Array.isArray(rows)) return;
    for (const item of rows) {
      const row = parseRow(item);
      if (row) this.byKey.set(`${row.day}\n${row.provider}\n${row.model}`, row);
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

function isCount(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 0; }

function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
