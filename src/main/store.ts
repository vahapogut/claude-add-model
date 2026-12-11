import { app, safeStorage } from "electron";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_SETTINGS, type ApiFormat, type AppSettings, type EffortLevel, type ModelRoute, type ProviderProfile, type ResolvedProfile, type UpstreamAuth } from "../config";
import { secureStorageAvailable, secureStorageUnavailableMessage } from "./secure-storage";

interface StoredProfile extends ProviderProfile { secretCiphertext?: string; }
interface StoreData { version: 3; profiles: StoredProfile[]; }
export type PublicProfile = ProviderProfile & { hasKey: boolean };

const EFFORTS: readonly EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
const BLOCKED_HEADERS = new Set(["host", "content-length", "content-type", "connection", "transfer-encoding", "accept-encoding"]);
const storePath = () => join(app.getPath("userData"), "profiles.json");
const settingsPath = () => join(app.getPath("userData"), "settings.json");

export async function readStore(): Promise<StoreData> {
  try {
    const parsed: unknown = JSON.parse(await readFile(storePath(), "utf8"));
    if (!isRecord(parsed) || !Array.isArray(parsed.profiles) || (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3)) throw new Error("Provider storage has an unsupported format.");
    const version = parsed.version;
    return { version: 3, profiles: parsed.profiles.map((value) => parseStoredProfile(value, version)) };
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { version: 3, profiles: [] };
    throw error;
  }
}

export function publicProfile(profile: StoredProfile): PublicProfile {
  const { secretCiphertext, ...safe } = profile;
  return { ...safe, hasKey: Boolean(secretCiphertext) };
}

export async function saveProfile(input: unknown): Promise<PublicProfile> {
  if (!isRecord(input)) throw new Error("Provider profile data is invalid.");
  const store = await readStore();
  const existing = typeof input.id === "string" ? store.profiles.find((profile) => profile.id === input.id) : undefined;
  if (typeof input.id === "string" && !existing) throw new Error("This provider no longer exists. Refresh the app and try again.");

  const label = textField(input.label, "Provider name");
  const providerId = typeof input.providerPreset === "string" && /^[a-z0-9-]{1,48}$/.test(input.providerPreset) ? input.providerPreset : "custom";
  const apiFormat = parseFormat(input.apiFormat);
  const auth = parseAuth(input.auth);
  const upstreamBaseUrl = textField(input.upstreamBaseUrl, "Provider API URL");
  validateUpstreamUrl(upstreamBaseUrl);
  const models = parseModels(input.models);
  const aliases = models.map((model) => model.desktopModelId.toLowerCase());
  if (new Set(aliases).size !== aliases.length) throw new Error("Desktop model aliases must be unique within a provider.");
  // Clients send only the alias, so it has to identify one route across every provider.
  for (const other of store.profiles) {
    if (other.id === existing?.id) continue;
    const clash = other.models.find((model) => aliases.includes(model.desktopModelId.toLowerCase()));
    if (clash) throw new Error(`The alias "${clash.desktopModelId}" is already used by ${other.label}. Aliases must be unique across providers.`);
  }
  const headers = parseHeaders(input.headers);
  const timeoutSec = parseInteger(input.timeoutSec, 5, 1800, "Timeout");
  const maxRetries = parseInteger(input.maxRetries, 0, 5, "Retries");

  let secretCiphertext = auth === "none" ? undefined : existing?.secretCiphertext;
  const secret = typeof input.secret === "string" ? input.secret.trim() : "";
  if (secret && auth !== "none") {
    if (!secureStorageAvailable()) throw new Error(secureStorageUnavailableMessage());
    secretCiphertext = safeStorage.encryptString(secret).toString("base64");
  }
  if (auth !== "none" && !secretCiphertext) throw new Error("Enter an API key for this provider.");

  const saved: StoredProfile = {
    id: existing?.id ?? randomUUID(), providerId, label, apiFormat, auth, upstreamBaseUrl, models,
    enabled: typeof input.enabled === "boolean" ? input.enabled : existing?.enabled ?? true,
    ...(headers ? { headers } : {}), ...(timeoutSec !== undefined ? { timeoutSec } : {}), ...(maxRetries !== undefined ? { maxRetries } : {}),
    ...(secretCiphertext ? { secretCiphertext } : {})
  };
  store.profiles = existing ? store.profiles.map((profile) => profile.id === existing.id ? saved : profile) : [...store.profiles, saved];
  await writeStore(store);
  return publicProfile(saved);
}

export async function setProfileEnabled(id: string, enabled: boolean): Promise<void> {
  const store = await readStore();
  const profile = store.profiles.find((item) => item.id === id);
  if (!profile) throw new Error("Provider profile was not found.");
  profile.enabled = enabled;
  await writeStore(store);
}

export async function deleteProfile(id: string): Promise<void> {
  const store = await readStore();
  store.profiles = store.profiles.filter((profile) => profile.id !== id);
  await writeStore(store);
}

export async function getProfileWithSecret(id: string): Promise<ResolvedProfile> {
  const store = await readStore();
  const saved = store.profiles.find((profile) => profile.id === id);
  if (!saved) throw new Error("Provider profile was not found.");
  return resolveProfile(saved);
}

/** Every enabled profile with its key decrypted. Profiles whose key cannot be read are left out. */
export async function resolveEnabledProfiles(): Promise<ResolvedProfile[]> {
  const resolved: ResolvedProfile[] = [];
  for (const saved of (await readStore()).profiles) {
    if (!saved.enabled) continue;
    try { resolved.push(resolveProfile(saved)); } catch { /* shown in the UI as a profile without a usable key */ }
  }
  return resolved;
}

function resolveProfile(saved: StoredProfile): ResolvedProfile {
  const { secretCiphertext, ...profile } = saved;
  if (saved.auth === "none") return { profile };
  if (!secretCiphertext) throw new Error("This profile has no saved API key. Edit the profile and add one.");
  if (!secureStorageAvailable()) throw new Error(secureStorageUnavailableMessage());
  return { profile, secret: safeStorage.decryptString(Buffer.from(secretCiphertext, "base64")) };
}

export async function readSettings(): Promise<AppSettings> {
  try {
    const parsed: unknown = JSON.parse(await readFile(settingsPath(), "utf8"));
    return mergeSettings(DEFAULT_SETTINGS, parsed);
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export async function writeSettings(current: AppSettings, patch: unknown): Promise<AppSettings> {
  const next = mergeSettings(current, patch);
  await writeJson(settingsPath(), next);
  return next;
}

function mergeSettings(base: AppSettings, patch: unknown): AppSettings {
  const next = { ...base };
  if (!isRecord(patch)) return next;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) if (typeof patch[key] === "boolean") next[key] = patch[key];
  return next;
}

async function writeStore(data: StoreData): Promise<void> { await writeJson(storePath(), data); }

async function writeJson(path: string, data: unknown): Promise<void> {
  await mkdir(app.getPath("userData"), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") await chmod(temporary, 0o600);
  await rename(temporary, path);
}

function parseStoredProfile(value: unknown, version: number): StoredProfile {
  if (!isRecord(value)) throw new Error("A saved provider profile is invalid.");
  const oldModel: ModelRoute[] = version === 1 ? [{
    desktopModelId: textField(value.desktopModelId, "Desktop model ID"),
    upstreamModelId: textField(value.upstreamModelId, "Provider model ID"),
    behavesAs: typeof value.behavesAs === "string" ? value.behavesAs : "claude-sonnet-5",
    enabled: true
  }] : [];
  const headers = parseHeaders(value.headers);
  const timeoutSec = parseInteger(value.timeoutSec, 5, 1800, "Timeout");
  const maxRetries = parseInteger(value.maxRetries, 0, 5, "Retries");
  const profile: ProviderProfile = {
    id: textField(value.id, "Profile ID"),
    providerId: version === 1 ? "custom" : typeof value.providerId === "string" ? value.providerId : "custom",
    label: textField(value.label, "Provider name"),
    apiFormat: version === 1 ? "anthropic" : parseFormat(value.apiFormat),
    models: version === 1 ? oldModel : parseModels(value.models),
    upstreamBaseUrl: textField(value.upstreamBaseUrl, "Provider API URL"),
    auth: parseAuth(value.auth),
    enabled: value.enabled !== false,
    ...(headers ? { headers } : {}), ...(timeoutSec !== undefined ? { timeoutSec } : {}), ...(maxRetries !== undefined ? { maxRetries } : {})
  };
  validateUpstreamUrl(profile.upstreamBaseUrl);
  return { ...profile, ...(typeof value.secretCiphertext === "string" ? { secretCiphertext: value.secretCiphertext } : {}) };
}

function parseModels(value: unknown): ModelRoute[] {
  // A provider may be saved before any of its models is added.
  if (!Array.isArray(value) || value.length > 100) throw new Error("A provider holds at most 100 models.");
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
    const fallbacks = Array.isArray(item.fallbacks) ? [...new Set(item.fallbacks.filter((alias): alias is string => typeof alias === "string").map((alias) => alias.trim()).filter((alias) => alias && alias !== desktopModelId))].slice(0, 3) : [];
    return {
      desktopModelId, upstreamModelId, behavesAs, enabled: item.enabled !== false,
      ...(displayName ? { displayName } : {}), ...(item.supports1m === true ? { supports1m: true } : {}),
      ...(maxEffort ? { maxEffort } : {}), ...(fallbacks.length ? { fallbacks } : {}),
      ...(inputPrice !== undefined ? { inputPrice } : {}), ...(outputPrice !== undefined ? { outputPrice } : {}), ...(cachedInputPrice !== undefined ? { cachedInputPrice } : {})
    };
  });
}

function parseHeaders(value: unknown): Record<string, string> | undefined {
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

function parseInteger(value: unknown, min: number, max: number, label: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  return number;
}

function parseFormat(value: unknown): ApiFormat {
  if (value === "anthropic" || value === "openai" || value === "responses" || value === "google") return value;
  throw new Error("Choose a supported provider API format.");
}
function parseAuth(value: unknown): UpstreamAuth {
  if (value === "bearer" || value === "x-api-key" || value === "google-api-key" || value === "none") return value;
  throw new Error("Choose a supported provider authentication method.");
}
function validateUpstreamUrl(value: string): void {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Provider API URL must be a complete URL."); }
  if (url.username || url.password || url.search || url.hash) throw new Error("Provider URL cannot contain credentials, a query, or a fragment.");
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  const loopback = host === "localhost" || host.endsWith(".localhost") || (isIP(host) === 4 && host.startsWith("127.")) || host === "::1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) throw new Error("Remote providers must use HTTPS. HTTP is allowed only on loopback.");
}
function textField(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function isErrno(error: unknown, code: string): boolean { return typeof error === "object" && error !== null && "code" in error && (error as NodeJS.ErrnoException).code === code; }
