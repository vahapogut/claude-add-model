// Says whether Model Bridge is ready for Claude Desktop and Claude Code, and what to fix.
// Imports nothing from Electron, so the smoke check can run it; the app gathers the input.
import type { ClaudeCodeConnection, ClaudeCodeJob } from "./claude-code";
import type { ApiFormat, ClaudeCodeModels, ModelRoute, RequestLogEntry } from "./config";
import type { SetAside } from "./cooldown";

export type CheckLevel = "ok" | "info" | "warn" | "fail";
export type CheckGroup = "Gateway" | "Providers and models" | "Claude Code" | "Claude Desktop" | "Recent requests";
/** What the button next to a check does: start the gateway, or open the page where it is fixed. */
export type CheckAction = "start-gateway" | "models" | "providers" | "code" | "desktop" | "requests" | "settings";
export type Overall = "ready" | "partly" | "not-ready";

export interface SetupCheck { id: string; group: CheckGroup; level: CheckLevel; title: string; detail: string; action?: CheckAction; }
export interface SetupResult { overall: Overall; checks: SetupCheck[]; }

export interface ProviderState {
  id: string;
  label: string;
  enabled: boolean;
  /** "unreadable": a key is saved but cannot be decrypted on this computer. */
  key: "not-needed" | "saved" | "missing" | "unreadable";
  models: ModelRoute[];
  apiFormat?: ApiFormat;
  /** Model Bridge can have this provider search the web. */
  canSearch?: boolean;
}

export interface SetupInput {
  port: number;
  /** `portInUse`: the gateway could not start because another program listens on its port. */
  gateway: { running: boolean; error: string; portInUse?: boolean; health: { ok: true; models: number } | { ok: false; error: string } };
  keyStorage: { available: boolean; message: string };
  providers: ProviderState[];
  claudeCodeModels: ClaudeCodeModels;
  claudeCodeSettingsPath: string;
  claudeCode: ClaudeCodeConnection;
  /** Alias of the model chosen to describe images for models that cannot read them. */
  imageModel?: string | undefined;
  /** Alias of the model chosen to run the web searches Claude Code asks for. */
  searchModel?: string | undefined;
  /** Models set aside after failing, from the gateway. */
  setAside?: readonly SetAside[];
  /** Newest first, as the Requests page lists them. */
  logs: readonly RequestLogEntry[];
}

const JOB_NAMES: Record<ClaudeCodeJob, string> = { main: "New sessions", subagents: "Subagents", haiku: "Background tasks", sonnet: "sonnet", opus: "opus", fable: "fable" };
const JOBS = Object.keys(JOB_NAMES) as ClaudeCodeJob[];
const OVERALL_NAMES: Record<Overall, string> = { ready: "Ready", partly: "Partly ready", "not-ready": "Not ready" };
const LEVEL_NAMES: Record<CheckLevel, string> = { ok: "OK", info: "Note", warn: "Problem", fail: "Blocking" };
const SHOWN_IDS = 5;

export function runSetupCheck(input: SetupInput): SetupResult {
  const checks = [...gatewayChecks(input), ...providerChecks(input), ...claudeCodeChecks(input), desktopCheck(input), ...requestChecks(input)];
  const overall: Overall = checks.some((item) => item.level === "fail") ? "not-ready" : checks.some((item) => item.level === "warn") ? "partly" : "ready";
  return { overall, checks };
}

/** Replaces each secret with [redacted] and the home folder with ~, in every title and detail. */
export function redactChecks(checks: readonly SetupCheck[], options: { secrets: readonly string[]; home: string }): SetupCheck[] {
  // Longer secrets first, so one that contains another is replaced whole.
  const secrets = [...new Set(options.secrets.filter((secret) => secret.length >= 4))].sort((a, b) => b.length - a.length);
  const clean = (text: string) => {
    let result = text;
    for (const secret of secrets) result = result.split(secret).join("[redacted]");
    return options.home ? result.split(options.home).join("~") : result;
  };
  return checks.map((item) => ({ ...item, title: clean(item.title), detail: clean(item.detail) }));
}

/** Plain text to paste into an issue: one line per check, grouped as on the page. */
export function setupReport(result: SetupResult, meta: { version: string; platform: string; time: Date }): string {
  const lines = ["Model Bridge setup check", `Version: ${meta.version}`, `System: ${meta.platform}`, `Checked: ${stamp(meta.time)}`, `Result: ${OVERALL_NAMES[result.overall]}`];
  let group = "";
  for (const item of result.checks) {
    if (item.group !== group) { group = item.group; lines.push("", group); }
    lines.push(`- ${LEVEL_NAMES[item.level]}: ${item.title}.${item.detail ? ` ${item.detail}` : ""}`);
  }
  return `${lines.join("\n")}\n`;
}

function gatewayChecks({ port, gateway, keyStorage }: SetupInput): SetupCheck[] {
  const address = `http://127.0.0.1:${port}`;
  const group = "Gateway" as const;
  let state: SetupCheck;
  if (!gateway.running) {
    const parts = [gateway.error ? sentence(gateway.error) : "", "Claude Desktop and Claude Code cannot reach your models until it runs.",
      gateway.health.ok ? `Something already answers on port ${port}, maybe another copy of Model Bridge.` : ""];
    state = { id: "gateway", group, level: "fail", title: "The gateway is stopped", detail: parts.filter(Boolean).join(" "), action: gateway.portInUse ? "settings" : "start-gateway" };
  } else if (!gateway.health.ok) {
    state = { id: "gateway", group, level: "fail", title: "The gateway does not answer", detail: `It is running, but ${address}/health did not answer: ${gateway.health.error}` };
  } else {
    state = { id: "gateway", group, level: "ok", title: "The gateway is running", detail: `${address} answers, with ${plural(gateway.health.models, "model")}.` };
  }
  const storage: SetupCheck = keyStorage.available
    ? { id: "key-storage", group, level: "ok", title: "API keys are protected by the system keychain", detail: "Saved keys are encrypted with the operating system's secure storage." }
    : { id: "key-storage", group, level: "fail", title: "System key storage is unavailable", detail: keyStorage.message };
  return [state, storage];
}

/** Aliases of the models a client can use: switched on, in a provider that is switched on and has the key it needs. */
function usableAliases(providers: readonly ProviderState[]): Set<string> {
  return new Set(providers.filter(usable).flatMap((provider) => provider.models.filter((model) => model.enabled).map((model) => model.desktopModelId)));
}
const usable = (provider: ProviderState) => provider.enabled && (provider.key === "not-needed" || provider.key === "saved");

function providerChecks({ providers, imageModel, searchModel, setAside }: SetupInput): SetupCheck[] {
  const group = "Providers and models" as const;
  const aliases = usableAliases(providers);
  const offering = providers.filter((provider) => usable(provider) && provider.models.some((model) => model.enabled));
  const checks: SetupCheck[] = [aliases.size
    ? { id: "models", group, level: "ok", title: `${plural(aliases.size, "model")} can be used`, detail: `From ${listNames(offering.map((provider) => provider.label))}.` }
    : { id: "models", group, level: "fail", title: "No model can be used", detail: "Add a provider with at least one model, switch both on, and enter the provider's API key if it needs one.", action: "models" }];
  for (const provider of providers.filter((item) => item.enabled)) {
    const enabled = provider.models.filter((model) => model.enabled);
    if (provider.key === "missing") checks.push({ id: `provider-key:${provider.label}`, group, level: "warn", title: `${provider.label} has no API key`,
      detail: `Its ${plural(enabled.length, "model")} ${enabled.length === 1 ? "is" : "are"} not offered to Claude Desktop or Claude Code until you enter the key on its card.`, action: "providers" });
    if (provider.key === "unreadable") checks.push({ id: `provider-unreadable:${provider.label}`, group, level: "warn", title: `${provider.label}'s saved key cannot be read`,
      detail: "It may have been saved under another user or on another computer. Its models are not offered until you enter the key again on its card.", action: "providers" });
    if (!enabled.length) checks.push({ id: `provider-empty:${provider.label}`, group, level: "info", title: `${provider.label} has no model switched on`, detail: "Switch one of its models on, or switch the provider off.", action: "models" });
  }
  for (const provider of providers.filter(usable)) {
    for (const model of provider.models.filter((item) => item.enabled)) {
      for (const fallback of model.fallbacks ?? []) {
        if (aliases.has(fallback)) continue;
        const alias = model.desktopModelId;
        checks.push({ id: `fallback:${alias}:${fallback}`, group, level: "warn", title: `${alias}'s fallback ${fallback} cannot be used`,
          detail: `${fallback} is missing, switched off, or its provider cannot be used, so it is skipped when ${alias} fails.`, action: "models" });
      }
    }
  }
  // Only models a client can use and that cannot read images need a model to describe images for them.
  const usableModels = providers.filter(usable).flatMap((provider) => provider.models.filter((model) => model.enabled));
  const blind = listNames(usableModels.filter((model) => model.readsImages === false).map((model) => model.desktopModelId));
  if (blind) {
    const chosen = usableModels.find((model) => model.desktopModelId === imageModel);
    const where = "under Describe images with on the Models page.";
    if (!imageModel) checks.push({ id: "image-model", group, level: "info", title: `Images sent to ${blind} are left out`, detail: `${blind} cannot read images, and no model is chosen to describe them. Choose one ${where}`, action: "models" });
    else if (!chosen || chosen.readsImages === false) checks.push({ id: "image-model", group, level: "warn", title: `${imageModel} cannot describe images`,
      detail: `${imageModel} ${chosen ? "cannot read images itself" : "is missing, switched off, or its provider cannot be used"}, so images sent to ${blind} are left out. Choose another model ${where}`, action: "models" });
  }
  checks.push(...searchChecks(providers, searchModel));
  for (const record of setAside ?? []) {
    const model = providers.find((provider) => provider.id === record.profileId)?.models.find((item) => item.desktopModelId === record.alias);
    const when = model?.fallbacks?.length ? `Until ${stamp(new Date(record.until))}, its fallbacks are tried before it. Choose Use again on the Models page to try it first now.`
      : "It has no fallback, so it is still tried, with one attempt until it answers. Choose Use again on the Models page to give it its retries again.";
    checks.push({ id: `set-aside:${record.profileId}:${record.alias}`, group, level: "warn", title: `${record.alias} is set aside`, detail: `It failed: ${sentence(record.error)} ${when}`, action: "models" });
  }
  return checks;
}

function claudeCodeChecks({ port, providers, claudeCodeModels, claudeCodeSettingsPath, claudeCode }: SetupInput): SetupCheck[] {
  const group = "Claude Code" as const;
  const ours = `http://127.0.0.1:${port}`;
  const checks: SetupCheck[] = [];
  const connected = claudeCode.state === "read" && claudeCode.baseUrl === ours;
  if (claudeCode.state === "unreadable") {
    checks.push({ id: "claude-code", group, level: "warn", title: "Claude Code's settings file cannot be read", detail: `${claudeCodeSettingsPath}: ${sentence(claudeCode.error)} Model Bridge does not change the file until it is fixed.`, action: "code" });
  } else if (claudeCode.state === "missing" || claudeCode.baseUrl === undefined) {
    checks.push({ id: "claude-code", group, level: "info", title: "Claude Code is not connected", detail: "If you use Claude Code in a terminal or an IDE, connect it on the Claude Code page.", action: "code" });
  } else if (!connected) {
    checks.push({ id: "claude-code", group, level: "info", title: "Claude Code uses another gateway", detail: `Its settings file sends requests to ${claudeCode.baseUrl}, not to Model Bridge.`, action: "code" });
  } else if (claudeCode.tokenMatches === false) {
    checks.push({ id: "claude-code", group, level: "fail", title: "Claude Code has an old gateway key", detail: "The gateway refuses its requests. Choose Configure CLI and IDE on the Claude Code page to write the current key.", action: "code" });
  } else {
    checks.push({ id: "claude-code", group, level: "ok", title: "Claude Code is connected", detail: claudeCode.tokenMatches ? "Its settings file points at the gateway with the current key." : "Its settings file points at the gateway." });
  }
  const aliases = usableAliases(providers);
  const chosen = JOBS.flatMap((job) => { const alias = claudeCodeModels[job]; return alias ? [{ job, alias }] : []; });
  for (const { job, alias } of chosen) {
    if (aliases.has(alias)) continue;
    checks.push({ id: `job:${job}`, group, level: "warn", title: `The model for ${JOB_NAMES[job]} cannot be used`, detail: `${alias} is missing, switched off, or its provider cannot be used. Claude Code's requests for it fail.`, action: "code" });
  }
  if (connected && claudeCode.state === "read") {
    for (const { job, alias } of chosen) {
      const written = claudeCode.jobs[job];
      if (written === alias) continue;
      checks.push({ id: `job-file:${job}`, group, level: "warn", title: `Claude Code's settings file has another model for ${JOB_NAMES[job]}`,
        detail: `Model Bridge has ${alias}; the file has ${written ?? "none"}. Choose Configure CLI and IDE on the Claude Code page to write it again.`, action: "code" });
    }
  }
  return checks;
}

function desktopCheck({ logs }: SetupInput): SetupCheck {
  const latest = logs.find((entry) => entry.client !== "claude-code");
  const detail = latest
    ? `Model Bridge cannot read them. The latest request from a client other than Claude Code CLI or IDE, such as Claude Desktop, arrived at ${stamp(new Date(latest.time))}.`
    : "Model Bridge cannot read them, and no request from a client other than Claude Code CLI or IDE, such as Claude Desktop, has arrived since it opened. After importing the configuration, relaunch Claude Desktop and send a message.";
  return { id: "desktop", group: "Claude Desktop", level: "info", title: "Claude Desktop's settings are not checked", detail, action: "desktop" };
}

function requestChecks({ logs }: SetupInput): SetupCheck[] {
  const group = "Recent requests" as const;
  if (!logs.length) return [{ id: "no-requests", group, level: "info", title: "No requests yet", detail: "Nothing has reached the gateway since Model Bridge opened." }];
  const checks: SetupCheck[] = [];
  const unrouted = new Map<string, number>();
  for (const entry of logs) if (entry.notRouted) unrouted.set(entry.model, (unrouted.get(entry.model) ?? 0) + 1);
  if (unrouted.size) {
    // Most asked first; a tie keeps the newest first.
    const counted = [...unrouted].sort((a, b) => b[1] - a[1]);
    const shown = counted.slice(0, SHOWN_IDS).map(([id, count]) => `${id} (${count})`).join(", ");
    const more = counted.length > SHOWN_IDS ? ` and ${counted.length - SHOWN_IDS} more` : "";
    const total = counted.reduce((sum, [, count]) => sum + count, 0);
    checks.push({ id: "not-routed", group, level: "warn", title: `${plural(total, "request")} asked for a model no route answers`,
      detail: `Asked for: ${shown}${more}. If Claude Code asked, choose a model for that job on the Claude Code page; otherwise add a model with that alias.`, action: "code" });
  }
  // The newest request that reached each provider. A refusal before sending and a request the client closed say nothing about the provider.
  const latest = new Map<string, RequestLogEntry>();
  for (const entry of logs) {
    if (entry.notRouted || !entry.provider || entry.attempts === 0 || entry.status === 499 || latest.has(entry.provider)) continue;
    latest.set(entry.provider, entry);
  }
  for (const [provider, entry] of latest) {
    if (entry.status < 400) continue;
    checks.push({ id: `provider-failing:${provider}`, group, level: "warn", title: `The latest request to ${provider} failed`,
      detail: `${entry.model}, ${stamp(new Date(entry.time))}: HTTP ${entry.status}.${entry.error ? ` ${entry.error}` : ""}`, action: "requests" });
  }
  if (!checks.length) checks.push({ id: "recent-ok", group, level: "ok", title: "Recent requests look fine", detail: "The latest request to each provider succeeded, and every model asked for was found." });
  return checks;
}

function plural(count: number, word: string): string { return `${count} ${word}${count === 1 ? "" : "s"}`; }
/** A chosen model runs every web search, so it must be able to; without one, models that cannot search get no search. */
function searchChecks(providers: readonly ProviderState[], searchModel: string | undefined): SetupCheck[] {
  const group = "Providers and models" as const;
  const where = "under Search the web with on the Models page.";
  const usableProviders = providers.filter(usable);
  if (searchModel) {
    const owner = usableProviders.find((provider) => provider.models.some((model) => model.enabled && model.desktopModelId === searchModel));
    if (owner?.canSearch) return [];
    return [{ id: "web-search", group, level: "warn", title: `${searchModel} cannot search the web`,
      detail: `${owner ? `${searchModel}'s provider cannot search the web` : `${searchModel} is missing, switched off, or its provider cannot be used`}, so no web search is done. Choose another model ${where}`, action: "models" }];
  }
  // Anthropic-format endpoints get searches as they are, and may run them.
  const cannot = usableProviders.filter((provider) => !provider.canSearch && provider.apiFormat !== "anthropic")
    .flatMap((provider) => provider.models.filter((model) => model.enabled).map((model) => model.desktopModelId));
  if (!cannot.length) return [];
  // A long list of names makes a long title, so the title counts them.
  const named = cannot.length > 3 ? plural(cannot.length, "model") : listNames(cannot);
  return [{ id: "web-search", group, level: "info", title: `Web searches asked of ${named} are not done`,
    detail: `${listNames(cannot)} cannot search the web, and no model is chosen to search for them. Choose one ${where}`, action: "models" }];
}

function listNames(names: readonly string[]): string { return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`; }
function sentence(text: string): string { return `${text.trim().replace(/\.+$/, "")}.`; }
/** Local time as 2026-12-13 21:40. */
function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
