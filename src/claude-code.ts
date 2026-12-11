// Adds and removes the gateway settings in Claude Code's user settings file.
// Imports nothing from Electron, so the smoke check can run it.
import { chmod, mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";

export interface ClaudeCodeTarget { settingsPath: string; baseUrl: string; }
type Settings = Record<string, unknown>;

const MARKER = /^\s*x-model-bridge-client\s*:/i;
const COPY_NAME = /^settings\.model-bridge-backup-\d{8}-\d{6}-\d{3}\.json$/;

export async function claudeCodeStatus(target: ClaudeCodeTarget): Promise<{ connected: boolean }> {
  try { return { connected: isConnected((await readSettings(target.settingsPath))?.settings, target.baseUrl) }; }
  catch { return { connected: false }; }
}

/** Points Claude Code at the gateway. `backupPath` is the copy of the file as it was before Model Bridge changed it. */
export async function connectClaudeCode(target: ClaudeCodeTarget & { token: string }): Promise<{ backupPath?: string }> {
  const current = await readSettings(target.settingsPath);
  const settings = current?.settings ?? {};
  const env = envOf(settings);
  const next = { ...settings, env: {
    ...env,
    ANTHROPIC_BASE_URL: target.baseUrl,
    ANTHROPIC_AUTH_TOKEN: target.token,
    CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY: "1",
    ANTHROPIC_CUSTOM_HEADERS: [...headerLines(env.ANTHROPIC_CUSTOM_HEADERS), "X-Model-Bridge-Client: claude-code"].join("\n")
  } };
  // A file that is already connected holds the gateway token, so it is never copied.
  const backupPath = current && !isConnected(settings, target.baseUrl) ? await saveCopy(target.settingsPath, current.raw) : undefined;
  await writeSettings(target.settingsPath, next);
  return backupPath ? { backupPath } : {};
}

/** Removes what `connectClaudeCode` added and leaves every other setting alone. */
export async function disconnectClaudeCode(target: ClaudeCodeTarget): Promise<{ changed: boolean }> {
  const current = await readSettings(target.settingsPath);
  if (!current || !isConnected(current.settings, target.baseUrl)) return { changed: false };
  const env = { ...envOf(current.settings) };
  delete env.ANTHROPIC_BASE_URL;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY;
  const headers = headerLines(env.ANTHROPIC_CUSTOM_HEADERS).join("\n");
  if (headers) env.ANTHROPIC_CUSTOM_HEADERS = headers; else delete env.ANTHROPIC_CUSTOM_HEADERS;
  const next = { ...current.settings };
  if (Object.keys(env).length) next.env = env; else delete next.env;
  await writeSettings(target.settingsPath, next);
  return { changed: true };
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
