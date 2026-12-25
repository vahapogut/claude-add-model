// The rules a provider and its models must meet, and the provider list as a file:
// written without keys, read back, and merged into the saved list.
// Nothing here uses Electron, so the smoke script can load it.
import { isIP } from "node:net";
import { CONTEXT_WINDOW_MAX, CONTEXT_WINDOW_MIN } from "./config";
import type { ApiFormat, EffortLevel, ModelRoute, ProviderProfile, UpstreamAuth } from "./config";

export const PROVIDER_LIST_FORMAT = "model-bridge-providers";
export const MAX_MODELS = 100;
const MAX_LISTED_PROVIDERS = 200;
const EFFORTS: readonly EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
const BLOCKED_HEADERS = new Set(["host", "content-length", "content-type", "connection", "transfer-encoding", "accept-encoding"]);
/** Extra headers are saved as plain text, so one named like this may hold a key: it stays out of an exported list, and its value out of the request inspector. */
export const CREDENTIAL_HEADER = /auth|key|token|secret|passw|cookie|credential/i;
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOT_A_LIST = "This file is not a Model Bridge provider list.";
/** Line breaks, control characters, and the marks that change the direction of the text around them. Joiners stay allowed: emoji and Persian need them. */
const BREAKS_ITS_LINE = /[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export interface ProviderListFile {
  format: typeof PROVIDER_LIST_FORMAT;
  version: 1;
  exportedAt: string;
  providers: ProviderProfile[];
}

export interface ImportPlan<T extends ProviderProfile> {
  /** The whole list as it will be saved. */
  profiles: (T | ProviderProfile)[];
  /** Providers that were not in the list. */
  added: { label: string; upstreamBaseUrl: string; models: number; needsKey: boolean }[];
  /** Providers already in the list that get models they did not have. */
  extended: { label: string; models: number }[];
  /** Models left out: their alias belongs to `usedBy`, or their provider is full. */
  skipped: { alias: string; provider: string; usedBy?: string }[];
}

/** The saved providers as a file. API keys never go in, and neither does an extra header that may hold one. */
export function buildProviderList(profiles: readonly ProviderProfile[], exportedAt: Date): { file: ProviderListFile; headersLeftOut: number } {
  let headersLeftOut = 0;
  const providers = profiles.map((profile): ProviderProfile => {
    const kept = Object.entries(profile.headers ?? {}).filter(([name]) => !CREDENTIAL_HEADER.test(name));
    headersLeftOut += Object.keys(profile.headers ?? {}).length - kept.length;
    return {
      id: profile.id, providerId: profile.providerId, label: profile.label, apiFormat: profile.apiFormat,
      models: profile.models.map((model) => ({ ...model })), upstreamBaseUrl: profile.upstreamBaseUrl, auth: profile.auth, enabled: profile.enabled,
      ...(kept.length ? { headers: Object.fromEntries(kept) } : {}),
      ...(profile.timeoutSec !== undefined ? { timeoutSec: profile.timeoutSec } : {}), ...(profile.maxRetries !== undefined ? { maxRetries: profile.maxRetries } : {})
    };
  });
  return { file: { format: PROVIDER_LIST_FORMAT, version: 1, exportedAt: exportedAt.toISOString(), providers }, headersLeftOut };
}

/** Reads a provider list file. Every provider must meet the rules a provider saved in the app meets, or the whole file is refused. */
export function readProviderList(text: string): ProviderProfile[] {
  let parsed: unknown;
  // Some text editors put a byte order mark in front of the file.
  try { parsed = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error(NOT_A_LIST); }
  if (isRecord(parsed) && "inferenceProvider" in parsed) throw new Error("This is a Claude Desktop configuration file. Import it in Claude Desktop, not here.");
  if (!isRecord(parsed) || parsed.format !== PROVIDER_LIST_FORMAT || !Array.isArray(parsed.providers)) throw new Error(NOT_A_LIST);
  if (parsed.version !== 1) throw new Error("This provider list was made by a newer version of Model Bridge. Update Model Bridge, then import it again.");
  if (!parsed.providers.length) throw new Error("There are no providers in this file.");
  if (parsed.providers.length > MAX_LISTED_PROVIDERS) throw new Error(`A provider list holds at most ${MAX_LISTED_PROVIDERS} providers.`);
  return parsed.providers.map((value, index) => {
    try { return parseListedProvider(value); }
    catch (error) {
      const label = isRecord(value) && typeof value.label === "string" ? value.label.trim() : "";
      throw new Error(`Provider ${index + 1}${label ? ` (${label})` : ""}: ${error instanceof Error ? error.message : "It is not valid."}`);
    }
  });
}

/** Only the fields named here are read, so a key written into the file is never taken over. */
function parseListedProvider(value: unknown): ProviderProfile {
  if (!isRecord(value)) throw new Error("It is not a provider.");
  const label = textField(value.label, "Provider name");
  const upstreamBaseUrl = textField(value.upstreamBaseUrl, "Provider API URL");
  // Both are shown in the question asked before a list is imported, so neither may break out of its line or hide what follows it.
  if (BREAKS_ITS_LINE.test(label) || label.length > 100) throw new Error("Provider name must be a single line of at most 100 characters.");
  if (BREAKS_ITS_LINE.test(upstreamBaseUrl) || /\s/.test(upstreamBaseUrl) || upstreamBaseUrl.length > 2000) throw new Error("Provider API URL must be a single line without spaces, at most 2000 characters.");
  validateUpstreamUrl(upstreamBaseUrl);
  const models = parseModels(value.models);
  if (new Set(models.map((model) => model.desktopModelId.toLowerCase())).size !== models.length) throw new Error("Desktop model aliases must be unique within a provider.");
  const headers = parseHeaders(value.headers);
  const timeoutSec = parseInteger(value.timeoutSec, 5, 1800, "Timeout");
  const maxRetries = parseInteger(value.maxRetries, 0, 5, "Retries");
  return {
    // An id made by Model Bridge is kept, so a list restored on the same computer keeps the model IDs Claude Desktop already knows.
    id: typeof value.id === "string" && PROFILE_ID.test(value.id) ? value.id : "",
    providerId: typeof value.providerId === "string" && /^[a-z0-9-]{1,48}$/.test(value.providerId) ? value.providerId : "custom",
    label, apiFormat: parseFormat(value.apiFormat), models, upstreamBaseUrl, auth: parseAuth(value.auth), enabled: value.enabled !== false,
    ...(headers ? { headers } : {}), ...(timeoutSec !== undefined ? { timeoutSec } : {}), ...(maxRetries !== undefined ? { maxRetries } : {})
  };
}

/**
 * Works out what a provider list adds to the saved one. Nothing that is saved is changed or removed:
 * a provider that is missing is added, and one that is there (same id, or same name and address) gets the models it lacks.
 */
export function planImport<T extends ProviderProfile>(existing: readonly T[], incoming: readonly ProviderProfile[], newId: () => string): ImportPlan<T> {
  const plan: ImportPlan<T> = { profiles: [...existing], added: [], extended: [], skipped: [] };
  // Clients send only the alias, so it has to identify one route across every provider.
  const owner = new Map<string, string>();
  for (const profile of plan.profiles) for (const model of profile.models) owner.set(model.desktopModelId.toLowerCase(), profile.id);
  const labelOf = (id: string) => plan.profiles.find((profile) => profile.id === id)?.label ?? "";

  for (const provider of incoming) {
    const at = plan.profiles.findIndex((profile) => (provider.id !== "" && profile.id === provider.id)
      || (profile.label.toLowerCase() === provider.label.toLowerCase() && profile.upstreamBaseUrl === provider.upstreamBaseUrl));
    const known = plan.profiles[at];
    const target: T | ProviderProfile = known ?? { ...provider, id: provider.id || newId(), models: [] };
    if (!known) plan.profiles.push(target);
    const models = [...target.models];
    for (const model of provider.models) {
      const alias = model.desktopModelId.toLowerCase(); const usedBy = owner.get(alias);
      if (usedBy === target.id) continue;
      if (usedBy !== undefined) { plan.skipped.push({ alias: model.desktopModelId, provider: provider.label, usedBy: labelOf(usedBy) }); continue; }
      if (models.length >= MAX_MODELS) { plan.skipped.push({ alias: model.desktopModelId, provider: provider.label }); continue; }
      models.push(model); owner.set(alias, target.id);
    }
    const addedModels = models.length - target.models.length;
    if (addedModels) plan.profiles[plan.profiles.indexOf(target)] = { ...target, models };
    if (!known) plan.added.push({ label: provider.label, upstreamBaseUrl: provider.upstreamBaseUrl, models: addedModels, needsKey: provider.auth !== "none" });
    else if (addedModels) plan.extended.push({ label: known.label, models: addedModels });
  }
  return plan;
}

// ---------- the rules ----------

export function parseModels(value: unknown): ModelRoute[] {
  // A provider may be saved before any of its models is added.
  if (!Array.isArray(value) || value.length > MAX_MODELS) throw new Error(`A provider holds at most ${MAX_MODELS} models.`);
  return value.map((item) => {
    if (!isRecord(item)) throw new Error("A model route is invalid.");
    const desktopModelId = textField(item.desktopModelId, "Desktop model alias");
    const upstreamModelId = textField(item.upstreamModelId, "Provider model ID");
    const behavesAs = textField(item.behavesAs, "Claude model behavior");
    if (desktopModelId.length > 128 || upstreamModelId.length > 256) throw new Error("Model IDs are too long.");
    if (!/^[\w][\w./:@+-]*$/.test(desktopModelId)) throw new Error("Desktop aliases can use letters, numbers, dot, slash, colon, underscore, plus, and hyphen.");
    const displayName = typeof item.displayName === "string" ? item.displayName.trim().slice(0, 64) : "";
    const maxEffort = EFFORTS.find((effort) => effort === item.maxEffort);
    const inputPrice = parsePrice(item.inputPrice, "Input price"); const outputPrice = parsePrice(item.outputPrice, "Output price");
    const cachedInputPrice = parsePrice(item.cachedInputPrice, "Cached input price");
    // The lower bounds refuse "8" or "32" typed for 8K or 32K, which would cut every answer short.
    const maxOutputTokens = parseInteger(item.maxOutputTokens, 256, 1_000_000, "Output token limit");
    const contextWindow = parseInteger(item.contextWindow, CONTEXT_WINDOW_MIN, CONTEXT_WINDOW_MAX, "Context window");
    const fallbacks = Array.isArray(item.fallbacks) ? [...new Set(item.fallbacks.filter((alias): alias is string => typeof alias === "string").map((alias) => alias.trim()).filter((alias) => alias && alias !== desktopModelId))].slice(0, 3) : [];
    return {
      desktopModelId, upstreamModelId, behavesAs, enabled: item.enabled !== false,
      ...(displayName ? { displayName } : {}), ...(item.supports1m === true ? { supports1m: true } : {}),
      ...(maxEffort ? { maxEffort } : {}), ...(fallbacks.length ? { fallbacks } : {}),
      ...(inputPrice !== undefined ? { inputPrice } : {}), ...(outputPrice !== undefined ? { outputPrice } : {}), ...(cachedInputPrice !== undefined ? { cachedInputPrice } : {}),
      ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}), ...(contextWindow !== undefined ? { contextWindow } : {}),
      // A model reads images unless it is switched off.
      ...(item.readsImages === false ? { readsImages: false as const } : {})
    };
  });
}

export function parseHeaders(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > 20) throw new Error("Add at most 20 custom headers.");
  const headers: Record<string, string> = {};
  for (const [name, raw] of entries) {
    if (typeof raw !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(name) || /[\r\n]/.test(raw) || raw.length > 2000) throw new Error(`The custom header "${name}" is not valid.`);
    if (BLOCKED_HEADERS.has(name.toLowerCase())) throw new Error(`The header "${name}" is managed by the gateway and cannot be overridden.`);
    headers[name] = raw.trim();
  }
  return Object.keys(headers).length ? headers : undefined;
}

/** USD per million tokens. An empty field means no price. */
function parsePrice(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100000) throw new Error(`${label} must be a number from 0 to 100000.`);
  return number;
}

export function parseInteger(value: unknown, min: number, max: number, label: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  return number;
}

export function parseFormat(value: unknown): ApiFormat {
  if (value === "anthropic" || value === "openai" || value === "responses" || value === "google") return value;
  throw new Error("Choose a supported provider API format.");
}
export function parseAuth(value: unknown): UpstreamAuth {
  if (value === "bearer" || value === "x-api-key" || value === "google-api-key" || value === "none") return value;
  throw new Error("Choose a supported provider authentication method.");
}
export function validateUpstreamUrl(value: string): void {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Provider API URL must be a complete URL."); }
  if (url.username || url.password || url.search || url.hash) throw new Error("Provider URL cannot contain credentials, a query, or a fragment.");
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  const loopback = host === "localhost" || host.endsWith(".localhost") || (isIP(host) === 4 && host.startsWith("127.")) || host === "::1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) throw new Error("Remote providers must use HTTPS. HTTP is allowed only on loopback.");
}
export function textField(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}
export function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
