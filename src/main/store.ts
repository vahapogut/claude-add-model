import { app, safeStorage } from "electron";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseClaudeCodeModels, parseWrittenWindows, type WrittenWindows } from "../claude-code";
import { DEFAULT_SETTINGS, type AppSettings, type ClaudeCodeModels, type ModelRoute, type ProviderProfile, type ResolvedProfile } from "../config";
import { isRecord, parseAuth, parseFormat, parseHeaders, parseInteger, parseModels, planImport, textField, validateUpstreamUrl, type ImportPlan } from "../provider-list";
import { secureStorageAvailable, secureStorageUnavailableMessage } from "./secure-storage";
import { searchKind } from "../web-search";
import { balanceSource } from "../balance";
import { parseGatewayPort } from "../port";

interface StoredProfile extends ProviderProfile { secretCiphertext?: string; }
interface StoreData { version: 3; profiles: StoredProfile[]; }
/** canSearch: Model Bridge can have this provider search the web. checksBalance: Model Bridge can read the money left with this provider. */
export type PublicProfile = ProviderProfile & { hasKey: boolean; canSearch: boolean; checksBalance: boolean };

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
  return { ...safe, hasKey: Boolean(secretCiphertext), canSearch: searchKind(profile) !== undefined, checksBalance: balanceSource(profile.providerId, profile.upstreamBaseUrl) !== undefined };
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
  // A provider that came from an imported list has no key yet. It can still be edited before one is entered.
  const keylessBefore = existing !== undefined && existing.auth !== "none" && !existing.secretCiphertext;
  if (auth !== "none" && !secretCiphertext && !keylessBefore) throw new Error("Enter an API key for this provider.");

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

/** Adds what a provider list file holds and the saved list lacks. `confirm` is shown the plan before anything is saved; nothing is asked when there is nothing to add. */
export async function importProviders(incoming: ProviderProfile[], confirm: (plan: ImportPlan<StoredProfile>) => Promise<boolean>): Promise<{ plan: ImportPlan<StoredProfile>; saved: boolean }> {
  const plan = planImport((await readStore()).profiles, incoming, randomUUID);
  if (!plan.added.length && !plan.extended.length) return { plan, saved: false };
  if (!await confirm(plan)) return { plan, saved: false };
  await writeStore({ version: 3, profiles: plan.profiles });
  return { plan, saved: true };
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
    let claudeCodeModels: ClaudeCodeModels = {};
    try { claudeCodeModels = parseClaudeCodeModels(isRecord(parsed) ? parsed.claudeCodeModels : undefined); } catch { /* an unreadable choice is left out */ }
    const imageModel = isRecord(parsed) && typeof parsed.imageModel === "string" ? parsed.imageModel.trim() : "";
    const searchModel = isRecord(parsed) && typeof parsed.searchModel === "string" ? parsed.searchModel.trim() : "";
    let gatewayPort = DEFAULT_SETTINGS.gatewayPort;
    try { gatewayPort = parseGatewayPort(isRecord(parsed) ? parsed.gatewayPort ?? gatewayPort : gatewayPort); } catch { /* a port that is not allowed is replaced by the default */ }
    const ownStatusLine = isRecord(parsed) ? parsed.ownStatusLine : undefined;
    const claudeCodeWindows = parseWrittenWindows(isRecord(parsed) ? parsed.claudeCodeWindows : undefined);
    return { ...mergeSettings(DEFAULT_SETTINGS, parsed), gatewayPort, claudeCodeModels, ...(ownStatusLine !== undefined ? { ownStatusLine } : {}), ...(Object.keys(claudeCodeWindows).length ? { claudeCodeWindows } : {}), ...(imageModel ? { imageModel } : {}), ...(searchModel ? { searchModel } : {}) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

/** Saves the switches in `patch`. Model choices are saved only through `writeClaudeCodeModels`, which checks them. */
export async function writeSettings(current: AppSettings, patch: unknown): Promise<AppSettings> {
  const next = mergeSettings(current, patch);
  await writeJson(settingsPath(), next);
  return next;
}

export async function writeClaudeCodeModels(current: AppSettings, claudeCodeModels: ClaudeCodeModels): Promise<AppSettings> {
  const next = { ...current, claudeCodeModels };
  await writeJson(settingsPath(), next);
  return next;
}

/** Saves whether Claude Code gets Model Bridge's status line, and the user's own one it takes the place of; undefined when there is none. */
export async function writeStatusLineChoice(current: AppSettings, claudeCodeStatusLine: boolean, ownStatusLine: unknown): Promise<AppSettings> {
  const { ownStatusLine: _, ...rest } = current;
  const next: AppSettings = { ...rest, claudeCodeStatusLine, ...(ownStatusLine !== undefined ? { ownStatusLine } : {}) };
  await writeJson(settingsPath(), next);
  return next;
}

/** Saves which context windows Model Bridge has written to Claude Code's settings. */
export async function writeClaudeCodeWindows(current: AppSettings, written: WrittenWindows): Promise<AppSettings> {
  const { claudeCodeWindows: _, ...rest } = current;
  const next: AppSettings = Object.keys(written).length ? { ...rest, claudeCodeWindows: written } : rest;
  await writeJson(settingsPath(), next);
  return next;
}

/** Saves the model that describes images, already checked by `chooseImageModel`; undefined clears it. */
export async function writeImageModel(current: AppSettings, imageModel: string | undefined): Promise<AppSettings> {
  const { imageModel: _, ...rest } = current;
  const next: AppSettings = imageModel ? { ...rest, imageModel } : rest;
  await writeJson(settingsPath(), next);
  return next;
}

/** Saves the gateway port, already checked by `parseGatewayPort`. */
export async function writeGatewayPort(current: AppSettings, gatewayPort: number): Promise<AppSettings> {
  const next = { ...current, gatewayPort };
  await writeJson(settingsPath(), next);
  return next;
}

/** Saves the model that runs web searches, already checked by `chooseSearchModel`; undefined clears it. */
export async function writeSearchModel(current: AppSettings, searchModel: string | undefined): Promise<AppSettings> {
  const { searchModel: _, ...rest } = current;
  const next: AppSettings = searchModel ? { ...rest, searchModel } : rest;
  await writeJson(settingsPath(), next);
  return next;
}

type Switch = { [K in keyof AppSettings]-?: AppSettings[K] extends boolean ? K : never }[keyof AppSettings];

function mergeSettings(base: AppSettings, patch: unknown): AppSettings {
  const next = { ...base };
  if (!isRecord(patch)) return next;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    const value = patch[key];
    if (typeof DEFAULT_SETTINGS[key] === "boolean" && typeof value === "boolean") next[key as Switch] = value;
  }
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

function isErrno(error: unknown, code: string): boolean { return typeof error === "object" && error !== null && "code" in error && (error as NodeJS.ErrnoException).code === code; }
