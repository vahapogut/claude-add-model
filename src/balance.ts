// Shows how much money is left with a provider whose API reports it: OpenRouter, DeepSeek and Moonshot.
// Asked only when the user presses the button, with the provider's own key, at the provider's own address.
// Imports nothing from Electron, so the smoke check can run it.
import { isRecord, validateUpstreamUrl } from "./provider-list";

export type BalanceSource = "openrouter" | "deepseek" | "kimi";

const PRESETS = new Map<string, BalanceSource>([["openrouter", "openrouter"], ["deepseek", "deepseek"], ["kimi", "kimi"]]);
/** A provider added as a custom endpoint is recognised by the host its API uses. */
const HOSTS = new Map<string, BalanceSource>([["openrouter.ai", "openrouter"], ["api.deepseek.com", "deepseek"], ["api.moonshot.ai", "kimi"], ["api.moonshot.cn", "kimi"]]);
const SOURCES = new Set<string>(PRESETS.values());

export interface Money { amount: number; currency: string; }

export interface ProviderBalance {
  /** account: money left on the account. key-limit: money left under the key's spending limit. key-spent: what the key has spent, when no balance can be read with it. */
  kind: "account" | "key-limit" | "key-spent";
  /** One amount for each currency the provider reports. */
  amounts: Money[];
  /** The provider says requests are refused until money is added. */
  empty: boolean;
  checkedAt: string;
}

export interface BalanceOptions {
  source: string;
  upstreamBaseUrl: string;
  secret: string;
  /** Where to ask instead of the origin of the provider URL. Tests point this at a local server. */
  origin?: string;
  timeoutMs?: number;
}

const NO_BALANCE = "The provider's answer did not include a balance.";

/** The provider's balance API, or undefined when Model Bridge cannot read its balance. */
export function balanceSource(providerId: string, upstreamBaseUrl: string): BalanceSource | undefined {
  const preset = PRESETS.get(providerId);
  if (preset) return preset;
  try { return HOSTS.get(new URL(upstreamBaseUrl).hostname); } catch { return undefined; }
}

export async function checkBalance(options: BalanceOptions): Promise<ProviderBalance> {
  if (!SOURCES.has(options.source)) throw new Error("Model Bridge cannot check this provider's balance.");
  const secret = options.secret.trim();
  if (!secret) throw new Error("Save the provider's API key before checking its balance.");
  validateUpstreamUrl(options.upstreamBaseUrl);
  if (options.origin !== undefined) validateUpstreamUrl(options.origin);
  const origin = new URL(options.origin ?? options.upstreamBaseUrl).origin;
  const ask = (path: string) => get(`${origin}${path}`, secret, options.timeoutMs ?? 20_000);
  const found = (kind: ProviderBalance["kind"], amounts: Money[], empty: boolean): ProviderBalance => ({ kind, amounts, empty, checkedAt: new Date().toISOString() });

  if (options.source === "deepseek") {
    const root = record(await answer(await ask("/user/balance")));
    const amounts = (Array.isArray(root.balance_infos) ? root.balance_infos : []).flatMap((entry) => {
      const info = record(entry), amount = money(info.total_balance), currency = info.currency;
      return amount !== undefined && typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? [{ amount, currency }] : [];
    });
    if (!amounts.length) throw new Error(NO_BALANCE);
    return found("account", amounts, typeof root.is_available === "boolean" ? !root.is_available : amounts.every((item) => item.amount <= 0));
  }

  if (options.source === "kimi") {
    const root = record(await answer(await ask("/v1/users/me/balance")));
    const available = root.code === 0 ? money(record(root.data).available_balance) : undefined;
    if (available === undefined) throw new Error(NO_BALANCE);
    // Moonshot's China platform counts in yuan, its international platform in US dollars.
    const currency = new URL(options.upstreamBaseUrl).hostname.endsWith(".cn") ? "CNY" : "USD";
    return found("account", [{ amount: available, currency }], available <= 0);
  }

  // OpenRouter shows the account's credits to a management key only. An ordinary key can still read its own limit and spending.
  const credits = await ask("/api/v1/credits");
  if (credits.ok) {
    const data = record(record(await credits.json()).data);
    const total = money(data.total_credits), used = money(data.total_usage);
    if (total === undefined || used === undefined) throw new Error(NO_BALANCE);
    const left = Math.round((total - used) * 1e6) / 1e6;
    return found("account", [{ amount: left, currency: "USD" }], left <= 0);
  }
  if (credits.status !== 401 && credits.status !== 403) throw refused(credits.status);
  credits.discard();
  const data = record(record(await answer(await ask("/api/v1/key"))).data);
  const limitLeft = money(data.limit_remaining);
  if (limitLeft !== undefined) return found("key-limit", [{ amount: limitLeft, currency: "USD" }], limitLeft <= 0);
  const spent = money(data.usage);
  if (spent !== undefined) return found("key-spent", [{ amount: spent, currency: "USD" }], false);
  throw new Error(NO_BALANCE);
}

interface Reply { ok: boolean; status: number; json(): Promise<unknown>; discard(): void; }

/** Never follows a redirect, so the key reaches no other address. */
async function get(url: string, secret: string, timeoutMs: number): Promise<Reply> {
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, { headers: { accept: "application/json", authorization: `Bearer ${secret}` }, redirect: "error", signal });
  } catch (error) { throw unreachable(error); }
  return {
    ok: response.ok,
    status: response.status,
    json: async () => { try { return await response.json(); } catch (error) { if (signal.aborted) throw unreachable(error); return undefined; } },
    discard: () => { void response.body?.cancel().catch(() => undefined); }
  };
}

/** The parsed body of a successful reply. What a provider said in a failed one is never shown, since it may repeat the key. */
async function answer(reply: Reply): Promise<unknown> {
  if (!reply.ok) { reply.discard(); throw refused(reply.status); }
  return reply.json();
}

function refused(status: number): Error {
  return new Error(status === 401 || status === 403 ? `The provider refused the API key (HTTP ${status}).` : `The provider's balance check answered HTTP ${status}.`);
}

/** Why a provider gave no answer at all, in words. */
export function unreachable(error: unknown): Error {
  return new Error(error instanceof Error && error.name === "TimeoutError" ? "The provider did not answer in time." : "The provider could not be reached.");
}

const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};

/** An amount, given as a number or as text such as "110.00". */
function money(value: unknown): number | undefined {
  const amount = typeof value === "number" ? value : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(amount) ? amount : undefined;
}
