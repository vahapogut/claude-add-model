// Adds and removes the gateway settings in Claude Code's user settings file.
// Imports nothing from Electron, so the smoke check can run it.
import { chmod, mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { CLAUDE_CODE_MODEL_PREFIX, type ClaudeCodeModels } from "./config";
import { isModelBridgeStatusLine, statusLineCommand } from "./status-line";

export interface ClaudeCodeTarget { settingsPath: string; baseUrl: string; }
/** `aliases` are the values Model Bridge may have written for a job; a job's variable with any other value is the user's own. */
interface ModelChoices { models?: ClaudeCodeModels; aliases?: readonly string[]; }
type Settings = Record<string, unknown>;
/** `statusLine`: Model Bridge's status line is in the file. `ownStatusLine`: another one is. `windows`: one for each model asked about. */
export interface ClaudeCodeStatus { connected: boolean; statusLine?: true; ownStatusLine?: unknown; windows?: WindowStatus[]; }
/** A model clients can use, with its context window in tokens when it is known. */
export interface ModelWindow { alias: string; window?: number; }
/** The size Model Bridge wrote for each model ID. Any other size under the same ID is one the user set. */
export type WrittenWindows = Record<string, number>;
/**
 * The size Claude Code shortens a model's conversations by. `written`: the model's window, from Model Bridge. `ready`: the same, once it is written.
 * `own`: one the user set, for this model or for all. In the other states Model Bridge writes none: the window is not set (`unknown`)
 * or too small for Claude Code (`small`), or Claude Code knows the model and has a better size itself (`known`).
 */
export interface WindowStatus { alias: string; state: "written" | "ready" | "own" | "unknown" | "small" | "known"; size?: number; }

const MARKER = /^\s*x-model-bridge-client\s*:/i;
const COPY_NAME = /^settings\.model-bridge-backup-\d{8}-\d{6}-\d{3}\.json$/;
/** Claude Code's documented variable for each job. */
const JOB_VARIABLES = {
  main: "ANTHROPIC_DEFAULT_MODEL",
  subagents: "CLAUDE_CODE_SUBAGENT_MODEL",
  haiku: "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  sonnet: "ANTHROPIC_DEFAULT_SONNET_MODEL",
  opus: "ANTHROPIC_DEFAULT_OPUS_MODEL",
  fable: "ANTHROPIC_DEFAULT_FABLE_MODEL"
} as const;
const ALL_SUBAGENTS = "CLAUDE_CODE_SUBAGENT_MODEL_FORCE";
export type ClaudeCodeJob = keyof typeof JOB_VARIABLES;
type Job = ClaudeCodeJob;
export const CLAUDE_CODE_JOBS = Object.keys(JOB_VARIABLES) as Job[];
const JOBS = CLAUDE_CODE_JOBS;
/** Claude Code ignores a smaller size for one model. It still shortens the conversation when the gateway answers that the prompt is too long. */
const SMALLEST_SIZE = 100_000;
/** Claude Code knows a Claude model by the family and version in its name, and shortens its conversations here or sooner to keep long sessions cheaper. */
const CLAUDE_MODEL = /claude-(?:(?:opus|sonnet|haiku|fable|mythos)-\d|\d+(?:[-.]\d+)?-(?:opus|sonnet|haiku))/i;
const CLAUDE_SIZE = 400_000;

/** What Claude Code's settings file holds, for the setup check. The token itself is never returned. */
export type ClaudeCodeConnection =
  | { state: "missing" }
  | { state: "unreadable"; error: string }
  | { state: "read"; baseUrl?: string; tokenMatches?: boolean; jobs: Partial<Record<Job, string>>; allSubagents: boolean };

/** Checks model choices. With `aliases`, each chosen model must be one of them. */
export function parseClaudeCodeModels(value: unknown, aliases?: readonly string[]): ClaudeCodeModels {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new Error("Claude Code model choices are invalid.");
  const models: ClaudeCodeModels = {};
  for (const job of JOBS) {
    const chosen = value[job];
    if (chosen === undefined || chosen === null) continue;
    if (typeof chosen !== "string") throw new Error("Claude Code model choices are invalid.");
    const alias = chosen.trim();
    if (!alias) continue;
    if (aliases && !aliases.includes(alias)) throw new Error(`"${alias}" is not one of your models.`);
    models[job] = alias;
  }
  if (models.subagents && value.allSubagents === true) models.allSubagents = true;
  return models;
}

/** Reads back which sizes Model Bridge wrote, without any it cannot have written. */
export function parseWrittenWindows(value: unknown): WrittenWindows {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => Number.isInteger(entry[1]) && Number(entry[1]) >= SMALLEST_SIZE));
}

/** With `windows`, says for each of these models what Claude Code goes by; `written` is what Model Bridge wrote. */
export async function claudeCodeStatus(target: ClaudeCodeTarget, windows?: readonly ModelWindow[], written: WrittenWindows = {}): Promise<ClaudeCodeStatus> {
  try {
    const settings = (await readSettings(target.settingsPath))?.settings;
    const statusLine = settings?.statusLine;
    return {
      connected: isConnected(settings, target.baseUrl),
      ...(isModelBridgeStatusLine(statusLine) ? { statusLine: true } : statusLine !== undefined ? { ownStatusLine: statusLine } : {}),
      ...(windows ? { windows: windows.map((model) => windowStatus(settings ?? {}, model, written)) } : {})
    };
  } catch { return { connected: false }; }
}

/** Reads the gateway address, whether the token is `token`, and the model for each job. */
export async function readClaudeCodeConnection(target: Pick<ClaudeCodeTarget, "settingsPath">, token?: string): Promise<ClaudeCodeConnection> {
  let raw: string;
  try { raw = await readFile(target.settingsPath, "utf8"); }
  catch (error) { return isErrno(error, "ENOENT") ? { state: "missing" } : { state: "unreadable", error: error instanceof Error ? error.message : "It could not be read." }; }
  let parsed: unknown;
  // The parser's own message can quote part of the file, which may hold other keys.
  try { parsed = JSON.parse(raw); } catch { return { state: "unreadable", error: "It is not valid JSON." }; }
  if (!isRecord(parsed)) return { state: "unreadable", error: "It does not hold a JSON object." };
  if (parsed.env !== undefined && !isRecord(parsed.env)) return { state: "unreadable", error: "Its env setting is not an object." };
  const env: Settings = isRecord(parsed.env) ? parsed.env : {};
  const jobs: Partial<Record<Job, string>> = {};
  for (const job of JOBS) { const value = env[JOB_VARIABLES[job]]; if (typeof value === "string" && value) jobs[job] = value; }
  return {
    state: "read",
    ...(typeof env.ANTHROPIC_BASE_URL === "string" ? { baseUrl: env.ANTHROPIC_BASE_URL } : {}),
    ...(token !== undefined && typeof env.ANTHROPIC_BASE_URL === "string" ? { tokenMatches: env.ANTHROPIC_AUTH_TOKEN === token } : {}),
    jobs,
    allSubagents: env[ALL_SUBAGENTS] === "1"
  };
}

/**
 * Points Claude Code at the gateway and at the models chosen for its jobs. `backupPath` is the copy of the file as it was before Model Bridge changed it.
 * `previousBaseUrl` is the gateway's address before its port changed: a file that points there is Model Bridge's too.
 * `statusLine` puts Model Bridge's status line in place of any other. Without it, one that is already Model Bridge's gets the current address and any other stays.
 * `windows` are the models' context windows to write, and `written` those written before; the new `written` is given back.
 */
export async function connectClaudeCode(target: ClaudeCodeTarget & ModelChoices & { token: string; previousBaseUrl?: string; statusLine?: boolean; windows?: readonly ModelWindow[]; written?: WrittenWindows }): Promise<{ backupPath?: string; written?: WrittenWindows }> {
  const current = await readSettings(target.settingsPath);
  const settings = current?.settings ?? {};
  const env = envOf(settings);
  const base = target.statusLine || isModelBridgeStatusLine(settings.statusLine) ? withStatusLine(settings, target.baseUrl) : settings;
  const next = { ...base, env: withJobs({
    ...env,
    ANTHROPIC_BASE_URL: target.baseUrl,
    ANTHROPIC_AUTH_TOKEN: target.token,
    CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: "1",
    ANTHROPIC_CUSTOM_HEADERS: [...headerLines(env.ANTHROPIC_CUSTOM_HEADERS), "X-Model-Bridge-Client: claude-code"].join("\n")
  }, target.models ?? {}, target.aliases ?? []) };
  // A file that is already connected holds the gateway token, so it is never copied.
  const ours = isConnected(settings, target.baseUrl) || (target.previousBaseUrl !== undefined && isConnected(settings, target.previousBaseUrl));
  const backupPath = current && !ours ? await saveCopy(target.settingsPath, current.raw) : undefined;
  const sized = target.windows && withWindows(next, target.windows, target.written ?? {});
  await writeSettings(target.settingsPath, sized?.settings ?? next);
  return { ...(backupPath ? { backupPath } : {}), ...(sized ? { written: sized.written } : {}) };
}

/** Removes what `connectClaudeCode` added and leaves every other setting alone. `ownStatusLine` is put back in place of Model Bridge's status line. */
export async function disconnectClaudeCode(target: ClaudeCodeTarget & Pick<ModelChoices, "aliases"> & { ownStatusLine?: unknown; written?: WrittenWindows }): Promise<{ changed: boolean }> {
  const current = await readSettings(target.settingsPath);
  if (!current || !isConnected(current.settings, target.baseUrl)) return { changed: false };
  const env = withJobs(envOf(current.settings), {}, target.aliases ?? []);
  delete env.ANTHROPIC_BASE_URL;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY;
  const headers = headerLines(env.ANTHROPIC_CUSTOM_HEADERS).join("\n");
  if (headers) env.ANTHROPIC_CUSTOM_HEADERS = headers; else delete env.ANTHROPIC_CUSTOM_HEADERS;
  const next = { ...withWindows(withoutStatusLine(current.settings, target.ownStatusLine), [], target.written ?? {}).settings };
  if (Object.keys(env).length) next.env = env; else delete next.env;
  await writeSettings(target.settingsPath, next);
  return { changed: true };
}

/** Puts Model Bridge's status line in the settings file, or takes it out and puts the user's own back. Another status line is never taken out. */
export async function writeStatusLine(target: ClaudeCodeTarget, on: boolean, ownStatusLine?: unknown): Promise<void> {
  const settings = (await readSettings(target.settingsPath))?.settings ?? {};
  const next = on ? withStatusLine(settings, target.baseUrl) : withoutStatusLine(settings, ownStatusLine);
  if (next !== settings) await writeSettings(target.settingsPath, next);
}

/** Writes the models' context windows while Claude Code is connected, and gives back what is written now; undefined while it is not connected. */
export async function writeContextWindows(target: ClaudeCodeTarget, windows: readonly ModelWindow[], written: WrittenWindows): Promise<WrittenWindows | undefined> {
  const settings = (await readSettings(target.settingsPath))?.settings;
  if (!settings || !isConnected(settings, target.baseUrl)) return undefined;
  const next = withWindows(settings, windows, written);
  if (next.settings !== settings) await writeSettings(target.settingsPath, next.settings);
  return next.written;
}

/**
 * Puts each model's context window where Claude Code's /autocompact command keeps the size for one model, and takes out those written before that no longer apply.
 * A size the user set for a model stays, and so does one for all models that is not larger than the window.
 */
function withWindows(settings: Settings, models: readonly ModelWindow[], written: WrittenWindows): { settings: Settings; written: WrittenWindows } {
  const saved = settings.modelSettings ?? {};
  // Claude Code cannot read it either, and it is not Model Bridge's to repair.
  if (!isRecord(saved)) return { settings, written: {} };
  const wanted: WrittenWindows = {};
  for (const model of models) {
    const size = sizeFor(model);
    if (typeof size === "number" && size < (sizeForAll(settings) ?? Infinity)) for (const id of idsOf(model.alias)) wanted[id] = size;
  }
  const entries: Settings = { ...saved };
  const now: WrittenWindows = {};
  for (const id of new Set([...Object.keys(written), ...Object.keys(wanted)])) {
    const names = entriesOf(entries, id);
    const size = names.some((name) => sizeIn(entries[name]) !== undefined && sizeIn(entries[name]) !== written[id]) ? undefined : wanted[id];
    const place = size === undefined ? undefined : names.includes(id) ? id : names[0] ?? id;
    for (const name of names) {
      const entry = entries[name];
      if (name === place || !isRecord(entry) || entry.autoCompactWindow === undefined || entry.autoCompactWindow !== written[id]) continue;
      const { autoCompactWindow: _, ...rest } = entry;
      if (Object.keys(rest).length) entries[name] = rest; else delete entries[name];
    }
    if (size === undefined || place === undefined) continue;
    const entry = entries[place];
    entries[place] = { ...(isRecord(entry) ? entry : {}), autoCompactWindow: size };
    now[id] = size;
  }
  if (JSON.stringify(entries) === JSON.stringify(saved)) return { settings, written: now };
  const { modelSettings: _, ...rest } = settings;
  return { settings: Object.keys(entries).length ? { ...settings, modelSettings: entries } : rest, written: now };
}

function windowStatus(settings: Settings, model: ModelWindow, written: WrittenWindows): WindowStatus {
  const { alias, window } = model;
  const saved = isRecord(settings.modelSettings) ? settings.modelSettings : {};
  const sizesOf = (id: string) => entriesOf(saved, id).map((name) => sizeIn(saved[name])).filter((size) => size !== undefined);
  const own = idsOf(alias).flatMap((id) => sizesOf(id).filter((size) => size !== written[id]))[0];
  if (own !== undefined) return { alias, state: "own", ...(typeof own === "number" ? { size: own } : {}) };
  const size = sizeFor(model);
  const forAll = sizeForAll(settings);
  if (forAll !== undefined && size !== "small" && (typeof size !== "number" || forAll <= size)) return { alias, state: "own", size: forAll };
  if (typeof size !== "number") return { alias, state: size, ...(size === "small" && window !== undefined ? { size: window } : {}) };
  return { alias, state: idsOf(alias).every((id) => sizesOf(id).includes(size)) ? "written" : "ready", size };
}

/** The size to write for a model, or why there is none. */
function sizeFor({ alias, window }: ModelWindow): number | "unknown" | "small" | "known" {
  if (CLAUDE_MODEL.test(alias) && (window ?? CLAUDE_SIZE) >= CLAUDE_SIZE) return "known";
  if (window === undefined) return "unknown";
  return window < SMALLEST_SIZE ? "small" : window;
}

/** The IDs a session can run a model under, as Claude Code writes them: the alias when it is chosen for a job, and the one in its picker. */
function idsOf(alias: string): string[] { return [alias, `${CLAUDE_CODE_MODEL_PREFIX}${alias}`].map((id) => id.toLowerCase()); }

/** The names of a model ID's entries. The user may have written one in another case; of several, Claude Code reads the one in lower case. */
function entriesOf(saved: Settings, id: string): string[] { return Object.keys(saved).filter((name) => name.toLowerCase() === id); }
function sizeIn(entry: unknown): unknown { return isRecord(entry) ? entry.autoCompactWindow : undefined; }
function sizeForAll(settings: Settings): number | undefined { return typeof settings.autoCompactWindow === "number" ? settings.autoCompactWindow : undefined; }

/** Settings the user added to Model Bridge's own status line, such as its padding, stay. */
function withStatusLine(settings: Settings, baseUrl: string): Settings {
  const current = isModelBridgeStatusLine(settings.statusLine) ? settings.statusLine as Settings : {};
  return { ...settings, statusLine: { ...current, type: "command", command: statusLineCommand(baseUrl) } };
}

function withoutStatusLine(settings: Settings, ownStatusLine: unknown): Settings {
  if (!isModelBridgeStatusLine(settings.statusLine)) return settings;
  const { statusLine: _, ...rest } = settings;
  return ownStatusLine === undefined ? rest : { ...settings, statusLine: ownStatusLine };
}

/** Sets each chosen job's variable. A job that is not chosen loses its variable only when the value is Model Bridge's. */
function withJobs(env: Settings, models: ClaudeCodeModels, aliases: readonly string[]): Settings {
  const next = { ...env };
  const ours = (value: unknown) => typeof value === "string" && aliases.includes(value);
  const subagentsWereOurs = ours(env[JOB_VARIABLES.subagents]);
  for (const job of JOBS) {
    const variable = JOB_VARIABLES[job];
    const alias = models[job];
    if (alias) next[variable] = alias;
    else if (ours(next[variable])) delete next[variable];
  }
  if (models.subagents && models.allSubagents) next[ALL_SUBAGENTS] = "1";
  else if (models.subagents || subagentsWereOurs) delete next[ALL_SUBAGENTS];
  return next;
}

function isConnected(settings: Settings | undefined, baseUrl: string): boolean {
  return isRecord(settings?.env) && settings.env.ANTHROPIC_BASE_URL === baseUrl;
}

function envOf(settings: Settings): Settings {
  if (settings.env === undefined) return {};
  if (!isRecord(settings.env)) throw new Error("Claude Code settings contain an invalid env object; no changes were written.");
  return settings.env;
}

/** The user's own header lines, without the one Model Bridge adds. */
function headerLines(value: unknown): string[] {
  if (value !== undefined && typeof value !== "string") throw new Error("Claude Code's ANTHROPIC_CUSTOM_HEADERS value must be text; no changes were written.");
  return (value ?? "").split(/\r?\n/).filter((line) => line && !MARKER.test(line));
}

async function readSettings(path: string): Promise<{ raw: Buffer; settings: Settings } | undefined> {
  let raw: Buffer;
  try { raw = await readFile(path); }
  catch (error) { if (isErrno(error, "ENOENT")) return undefined; throw error; }
  const parsed: unknown = JSON.parse(raw.toString("utf8"));
  if (!isRecord(parsed)) throw new Error("Claude Code settings must contain a JSON object.");
  return { raw, settings: parsed };
}

async function writeSettings(path: string, value: Settings): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporaryPath, path);
    if (process.platform !== "win32") await chmod(path, 0o600);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

/** Saves the bytes next to the settings file, or returns the newest copy when it already holds the same bytes. */
async function saveCopy(settingsPath: string, raw: Buffer): Promise<string> {
  const folder = dirname(settingsPath);
  const newest = (await readdir(folder)).filter((name) => COPY_NAME.test(name)).sort().at(-1);
  if (newest && raw.equals(await readFile(join(folder, newest)))) return join(folder, newest);
  // 2026-12-11T15:30:45.123Z becomes 20261211-153045-123, which sorts by time.
  const stamp = new Date().toISOString().replace(/[-:Z]/g, "").replace(/[T.]/g, "-");
  const path = join(folder, `settings.model-bridge-backup-${stamp}.json`);
  await writeFile(path, raw, { mode: 0o600, flag: "wx" });
  if (process.platform !== "win32") await chmod(path, 0o600);
  return path;
}

function isRecord(value: unknown): value is Settings { return typeof value === "object" && value !== null && !Array.isArray(value); }
function isErrno(error: unknown, code: string): boolean { return typeof error === "object" && error !== null && "code" in error && (error as NodeJS.ErrnoException).code === code; }
