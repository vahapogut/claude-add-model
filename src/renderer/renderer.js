const api = window.modelBridge;
const $ = (id) => document.getElementById(id);

const DEFAULT_BEHAVIOR = "claude-sonnet-5";
const MAX_MODELS = 100;
const FORMAT_NAMES = { openai: "OpenAI compatible", responses: "OpenAI Responses", anthropic: "Anthropic", google: "Gemini" };
const TITLES = { dashboard: "Dashboard", models: "Models", providers: "Providers", requests: "Requests", usage: "Usage", desktop: "Claude Desktop", code: "Claude Code", check: "Setup check", settings: "Settings" };
const CHECK_ICONS = { ok: "✓", info: "i", warn: "!", fail: "✕" };
const CHECK_ACTIONS = { "start-gateway": "Start gateway", models: "Open Models", providers: "Open Providers", code: "Open Claude Code", desktop: "Open Claude Desktop", requests: "Open Requests", settings: "Open Settings" };
const CHECK_OVERALL = {
  ready: ["Ready", "green", "Claude Desktop and Claude Code can use your models."],
  partly: ["Partly ready", "yellow", "Some things need attention. Each one says where to fix it."],
  "not-ready": ["Not ready", "red", "Something stops your models from answering. Fix the blocking items first."]
};

const INSPECT_HINTS = {
  client: "The request as the client sent it.",
  sent: "What Model Bridge sent to each model it tried, after translation and the model's limits.",
  received: "What each provider answered, as it came.",
  answer: "What Model Bridge answered the client. A stream is shown as the one message it adds up to."
};
const USAGE_DAYS = { today: 1, week: 7, month: 30 }; // "all" has no limit
const USAGE_COUNTS = ["requests", "errors", "inputTokens", "cacheReadTokens", "cacheWriteTokens", "outputTokens"];
const emptyUsage = () => Object.fromEntries(USAGE_COUNTS.map((field) => [field, 0]));

const state = { update: { available: false }, usage: [], profiles: [], presets: [], logs: [], settings: {}, isRunning: false, gatewayError: "", keyStorageAvailable: false, port: 4317, launchAtLoginAvailable: false, claudeCode: { connected: false, settingsPath: "" } };
const testResults = new Map(); // alias -> { ok, text }
const testing = new Set(); // aliases with a test in flight
const balances = new Map(); // provider id -> { checking } | { result } | { error }, from the last balance check
const picked = new Set(); // provider model IDs ticked in the fetch list
let fetched = []; // [{ id, contextWindow, added }] from the last fetch
let query = "";
let usageRange = "month";
let fillingWindows = false; // the providers' lists are being fetched for missing context windows
let editingProviderId = null;
let editingModel = null; // { profileId, alias } while an existing model is open
let inspected = null; // { detail, part } while a request's contents are open
let setupResult = null; // { overall, checks, report } from the last setup check
let checkTests = []; // [{ alias, name, provider, profileId, result }] from Test every model
let toastTimer;

// ---------- small helpers ----------

/** Builds an element. Text always goes through textContent, so provider data is never parsed as markup. */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key === "dataset") Object.assign(el.dataset, value);
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value" || key === "checked" || key === "disabled") el[key] = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) if (child !== undefined && child !== null && child !== false) el.append(child);
  return el;
}
const button = (label, onclick, options = {}) => h("button", { class: `btn${options.small ? " btn-sm" : ""}${options.danger ? " btn-danger" : ""}${options.primary ? " btn-primary" : ""}`, type: "button", text: label, onclick, disabled: options.disabled === true, dataset: options.action ? { action: options.action } : undefined });
const tag = (text, tone) => h("span", { class: `tag tag-${tone}`, text });
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const formatNumber = (value) => Number(value || 0).toLocaleString("en-US");
/** Estimated USD. Small amounts keep four decimals so cheap models do not all read as zero. */
const formatCost = (value) => value === undefined ? "–" : value >= 1 ? `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : value > 0 && value < 0.00005 ? "<$0.0001" : `$${value.toFixed(4)}`;
const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const formatDuration = (ms) => ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const failed = (entry) => entry.status >= 400 && entry.status !== 499;
/** A provider imported from a list arrives without its key. Its models are not offered to clients until one is saved. */
const needsKey = (profile) => profile.auth !== "none" && !profile.hasKey;
const listedModels = () => state.profiles.filter((profile) => profile.enabled && !needsKey(profile)).flatMap((profile) => profile.models.filter((model) => model.enabled).map((model) => ({ profile, model })));
const profileById = (id) => state.profiles.find((profile) => profile.id === id);

function notify(message, error = false) {
  const toast = $("toast"); toast.textContent = message; toast.classList.toggle("error", error); toast.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), error ? 7000 : 4500);
}
/** Wraps an action so a rejected call becomes a message instead of an unhandled rejection. */
const guard = (action) => async (...args) => { try { await action(...args); } catch (error) { notify(error.message || "That did not work. Try again.", true); } };

function setTab(name) {
  for (const section of document.querySelectorAll(".section")) section.classList.toggle("active", section.id === `sec-${name}`);
  for (const item of document.querySelectorAll(".nav-item")) item.classList.toggle("active", item.dataset.tab === name);
  $("page-title").textContent = TITLES[name]; $("content").scrollTop = 0;
  // The settings file can change outside the app, so its state is read again when the view opens.
  if (name === "code") guard(refreshClaudeCode)();
  if (name === "usage") guard(refreshUsage)();
  if (name === "check") guard(runSetupCheck)();
}
function showModal(id) { $(id).classList.remove("hidden"); }
function hideModals() { for (const modal of document.querySelectorAll(".modal-backdrop")) modal.classList.add("hidden"); }

// ---------- saving ----------

/** Saves a provider with some fields replaced. A blank secret keeps the stored key. */
async function saveProfileWith(profile, overrides = {}) {
  const result = await api.saveProfile({
    id: profile.id, label: profile.label, providerPreset: profile.providerId, apiFormat: profile.apiFormat, auth: profile.auth,
    upstreamBaseUrl: profile.upstreamBaseUrl, models: profile.models, headers: profile.headers || {}, timeoutSec: profile.timeoutSec ?? "",
    maxRetries: profile.maxRetries ?? "", secret: "", enabled: profile.enabled, ...overrides
  });
  // A balance read with another key, or at another address, no longer applies.
  if (overrides.secret || (overrides.upstreamBaseUrl !== undefined && overrides.upstreamBaseUrl !== profile.upstreamBaseUrl)) balances.delete(profile.id);
  state.profiles = result.profiles; renderAll();
  return result.profile;
}
function aliasFrom(modelId) {
  let alias = (modelId.split("/").pop() || modelId).trim().replace(/\s+/g, "-").replace(/[^\w./:@+-]/g, "-").slice(0, 120);
  if (!/^\w/.test(alias)) alias = `model-${alias}`;
  return alias;
}
function uniqueAlias(base, extraTaken = [], ignore = "") {
  const taken = new Set([...state.profiles.flatMap((profile) => profile.models.map((model) => model.desktopModelId)), ...extraTaken].filter((alias) => alias !== ignore).map((alias) => alias.toLowerCase()));
  let alias = base; let suffix = 2;
  while (taken.has(alias.toLowerCase())) alias = `${base}-${suffix++}`;
  return alias;
}

// ---------- model actions ----------

async function patchModel(profile, alias, patch) {
  await saveProfileWith(profile, { models: profile.models.map((model) => model.desktopModelId === alias ? { ...model, ...patch } : model) });
}
async function duplicateModel(profile, alias) {
  if (profile.models.length >= MAX_MODELS) throw new Error(`A provider holds at most ${MAX_MODELS} models.`);
  const index = profile.models.findIndex((model) => model.desktopModelId === alias); const source = profile.models[index];
  const copy = { ...source, desktopModelId: uniqueAlias(`${alias}-copy`), displayName: `${source.displayName || alias} copy`.slice(0, 64) };
  await saveProfileWith(profile, { models: [...profile.models.slice(0, index + 1), copy, ...profile.models.slice(index + 1)] });
  notify(`Duplicated as ${copy.desktopModelId}. Export again for Claude Desktop unless gateway discovery is on; restart Desktop or its Code session to refresh.`);
}
async function deleteModel(profile, alias) {
  const model = profile.models.find((item) => item.desktopModelId === alias);
  if (!window.confirm(`Delete ${model.displayName || alias} from ${profile.label}?`)) return;
  await saveProfileWith(profile, { models: profile.models.filter((item) => item.desktopModelId !== alias) });
  testResults.delete(alias); renderModels();
  notify(`Deleted ${model.displayName || alias}.`);
}
async function testModel(profile, alias) {
  testing.add(alias); testResults.delete(alias); renderModels();
  try { testResults.set(alias, await runTest(profile.id, alias)); }
  finally { testing.delete(alias); renderModels(); }
}
async function runTest(profileId, alias) {
  const result = await api.testRoute(profileId, alias);
  return { ok: result.ok, text: result.ok ? `Answered in ${formatDuration(result.durationMs)}: ${result.detail}` : `${result.status ? `HTTP ${result.status}` : "No answer"}: ${result.detail}` };
}
async function toggleGroup(profile) {
  state.profiles = await api.toggleProfile(profile.id, !profile.enabled); renderAll();
}
async function deleteProvider(profile) {
  if (!window.confirm(`Delete ${profile.label} and its ${plural(profile.models.length, "model")}? The saved API key is deleted too.`)) return;
  state.profiles = await api.deleteProfile(profile.id); balances.delete(profile.id); renderAll();
  notify(`Deleted ${profile.label}.`);
}

// ---------- rendering ----------

function matches(...texts) { return !query || texts.some((text) => (text || "").toLowerCase().includes(query)); }

function renderStatus() {
  const count = listedModels().length; const broken = Boolean(state.gatewayError) && !state.isRunning;
  $("status-dot").className = `proxy-status-indicator ${state.isRunning ? "online" : broken ? "error" : "offline"}`;
  $("status-text").textContent = state.isRunning ? "Running" : broken ? "Could not start" : "Stopped";
  $("status-sub").textContent = `${plural(count, "model")} on 127.0.0.1:${state.port}`;
  const toggle = $("toggle-gateway"); toggle.textContent = state.isRunning ? "Stop gateway" : "Start gateway";
  toggle.className = `btn ${state.isRunning ? "btn-running" : "btn-primary"}`;
  $("dash-gateway-dot").className = `dot${state.isRunning ? " on" : broken ? " bad" : ""}`;
  $("dash-gateway").textContent = state.isRunning ? "Running" : broken ? "Could not start" : "Stopped";
  $("dash-gateway-sub").textContent = broken ? state.gatewayError : `http://127.0.0.1:${state.port}`;
  const providers = new Set(listedModels().map((item) => item.profile.id)).size;
  $("dash-picker").textContent = `${plural(count, "model")} from ${plural(providers, "provider")}`;
  $("dash-picker-sub").textContent = count ? "Export again for Claude Desktop unless gateway discovery is on; restart Desktop or its Code session to refresh." : "Add a provider and models to list them in connected Claude model pickers.";
  $("export-summary").textContent = count
    ? `${plural(count, "model")} from ${plural(providers, "provider")} will be listed. The file contains this computer's gateway key, so keep it private.`
    : "Add a provider with at least one listed model first.";
  for (const id of ["export-config", "export-config-chip"]) $(id).disabled = !count || !state.keyStorageAvailable;
  $("models-badge").textContent = String(count);
}

function requestRow(entry, full) {
  const tone = entry.status === 499 ? "muted" : failed(entry) ? "red" : "green";
  const notes = [];
  if (entry.describedFor) notes.push(`Describes an image for ${entry.describedFor}`);
  if (entry.searchedFor && entry.attempts) notes.push(entry.searchedFor === entry.model ? "Searches the web" : `Searches the web for ${entry.searchedFor}`);
  if (entry.fallbackFrom) notes.push(`Answered in place of ${entry.fallbackFrom}`);
  if (entry.setAside?.length) notes.push(`${entry.setAside.join(", ")} set aside`);
  if (entry.imagesDescribed) notes.push(`${plural(entry.imagesDescribed, "image")} described`);
  if (entry.imagesLeftOut) notes.push(`${plural(entry.imagesLeftOut, "image")} left out`);
  if (entry.attempts > 1) notes.push(`${entry.attempts} attempts`);
  if (entry.error) notes.push(entry.error);
  return h("tr", {},
    h("td", { class: "time", text: new Date(entry.time).toLocaleTimeString([], { hour12: false }) }),
    h("td", { class: "mono", text: entry.model }),
    entry.notRouted ? h("td", {}, tag("Not routed", "yellow")) : h("td", { text: entry.provider }),
    full ? h("td", {}, entry.format ? tag(FORMAT_NAMES[entry.format] || entry.format, "accent") : null) : null,
    h("td", {}, tag(entry.status === 499 ? "Stopped" : String(entry.status), tone)),
    h("td", { class: "num", text: formatDuration(entry.durationMs) }),
    h("td", { class: "num", text: formatNumber(entry.inputTokens) }),
    h("td", { class: "num", text: formatNumber(entry.outputTokens) }),
    full ? h("td", { class: "notes", text: notes.join(". ") }) : null,
    full ? h("td", { class: "actions" }, entry.hasDetail ? button("View", guard(() => openInspector(entry)), { small: true, action: "inspect" }) : null) : null);
}

async function openInspector(entry) {
  const detail = await api.getLogDetail(entry.id);
  if (!detail) {
    delete entry.hasDetail; renderRequests();
    notify("The contents of this request are no longer kept. Only the latest requests keep theirs.");
    return;
  }
  inspected = { detail, part: "client" };
  $("inspect-sub").textContent = [entry.model, entry.fallbackFrom ? `in place of ${entry.fallbackFrom}` : "", entry.status === 499 ? "Stopped" : String(entry.status), new Date(entry.time).toLocaleTimeString([], { hour12: false })].filter(Boolean).join(" · ");
  renderInspector(); showModal("inspect-modal");
}
function renderInspector() {
  const { detail, part } = inspected;
  for (const item of $("inspect-tabs").querySelectorAll("[data-part]")) { item.classList.toggle("btn-primary", item.dataset.part === part); item.disabled = !detail[item.dataset.part]; }
  $("inspect-hint").textContent = INSPECT_HINTS[part];
  $("inspect-text").textContent = detail[part]; $("inspect-text").scrollTop = 0;
}

function renderDashboard() {
  const logs = state.logs; const totalIn = logs.reduce((sum, entry) => sum + entry.inputTokens, 0); const totalOut = logs.reduce((sum, entry) => sum + entry.outputTokens, 0);
  const durations = logs.filter((entry) => entry.status < 400).map((entry) => entry.durationMs).sort((a, b) => a - b);
  $("stat-requests").textContent = formatNumber(logs.length); $("stat-tokens").textContent = formatNumber(totalIn + totalOut);
  $("stat-in").textContent = formatNumber(totalIn); $("stat-out").textContent = formatNumber(totalOut);
  $("stat-latency").textContent = durations.length ? formatDuration(durations[Math.floor(durations.length / 2)]) : "–";
  $("stat-errors").textContent = formatNumber(logs.filter(failed).length);
  const listed = listedModels();
  $("picker-body").replaceChildren(...listed.map(({ profile, model }) => h("tr", {},
    h("td", { class: "strong", text: model.displayName || model.desktopModelId }),
    h("td", { class: "mono", text: model.desktopModelId }),
    h("td", { text: profile.label }),
    h("td", { class: "mono", text: model.upstreamModelId }),
    h("td", { class: "mono", text: model.behavesAs }))));
  $("picker-empty").classList.toggle("hidden", listed.length > 0);
  $("recent-body").replaceChildren(...logs.slice(0, 6).map((entry) => requestRow(entry, false)));
  $("recent-empty").classList.toggle("hidden", logs.length > 0);
}

/** The model's time set aside after failing, while it lasts. */
const setAsideFor = (profileId, alias) => (state.setAside || []).find((item) => item.profileId === profileId && item.alias === alias && item.until > Date.now());
const clockTime = (time) => new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
let setAsideTimer;
/** Shows a model as tried first again once its time runs out. */
function scheduleSetAsideEnd() {
  clearTimeout(setAsideTimer);
  const next = Math.min(...(state.setAside || []).map((item) => item.until).filter((until) => until > Date.now()));
  if (Number.isFinite(next)) setAsideTimer = setTimeout(() => { state.setAside = state.setAside.filter((item) => item.until > Date.now()); renderModels(); }, next - Date.now() + 250);
}
async function useAgain(profileId, alias) {
  state.setAside = await api.useModelAgain(profileId, alias);
  renderModels();
  notify(`${alias} is tried first again.`);
}

function modelRow(profile, model) {
  const alias = model.desktopModelId; const result = testResults.get(alias); const busy = testing.has(alias); const aside = setAsideFor(profile.id, alias);
  return h("div", { class: `mm-row${model.enabled ? "" : " off"}`, dataset: { alias } },
    h("div", {},
      h("div", { class: "mm-name" },
        h("b", { text: model.displayName || alias }), h("code", { text: alias }),
        model.enabled ? null : tag("Disabled", "muted"),
        model.supports1m ? tag("1M context", "blue") : null,
        model.readsImages === false ? tag("No images", "muted") : null,
        model.maxEffort ? tag(`effort up to ${model.maxEffort}`, "yellow") : null,
        model.maxOutputTokens ? tag(`output up to ${formatNumber(model.maxOutputTokens)}`, "yellow") : null,
        model.contextWindow ? tag(`${formatNumber(model.contextWindow)}-token window`, "blue") : null,
        model.fallbacks?.length ? tag(`falls back to ${model.fallbacks.join(", ")}`, "accent") : null,
        aside ? h("span", { class: "tag tag-red", text: `Set aside until ${clockTime(aside.until)}`, title: aside.error }) : null),
      h("div", { class: "mm-id" }, h("span", { text: model.upstreamModelId }), ` behaves like ${model.behavesAs}`),
      result ? h("div", { class: `mm-result${result.ok ? "" : " failed"}`, text: result.text }) : null),
    h("div", { class: "btn-row" },
      aside ? button("Use again", guard(() => useAgain(profile.id, alias)), { action: "use-again" }) : null,
      button(model.enabled ? "Disable" : "Enable", guard(() => patchModel(profile, alias, { enabled: !model.enabled })), { action: "toggle" }),
      button(busy ? "Testing…" : "Test", guard(() => testModel(profile, alias)), { action: "test", disabled: busy }),
      button("Edit", () => openModelModal({ profileId: profile.id, alias }), { action: "edit" }),
      button("Duplicate", guard(() => duplicateModel(profile, alias)), { action: "duplicate" }),
      button("Delete", guard(() => deleteModel(profile, alias)), { action: "delete", danger: true })));
}

/** Offers the models clients can use that read images, keeping a saved choice that is no longer one of them. */
function renderImageModel() {
  const alias = state.settings.imageModel || "";
  const offered = listedModels().filter(({ model }) => model.readsImages !== false);
  const options = [h("option", { value: "", text: "Not set" }), ...offered.map(({ model }) => h("option", { value: model.desktopModelId, text: model.displayName ? `${model.displayName} (${model.desktopModelId})` : model.desktopModelId }))];
  if (alias && !offered.some(({ model }) => model.desktopModelId === alias)) options.push(h("option", { value: alias, text: `${alias} (cannot be used)` }));
  $("image-model").replaceChildren(...options);
  $("image-model").value = alias;
}
async function saveImageModel() {
  const alias = $("image-model").value;
  try {
    state.settings = await api.setImageModel(alias);
    notify(alias ? `${alias} describes images for your models that cannot read them.` : "No model describes images: they are left out with a note.");
  } finally { renderImageModel(); }
}

/** Offers the models clients can use whose provider can search, keeping a saved choice that is no longer one of them. */
function renderSearchModel() {
  const alias = state.settings.searchModel || "";
  const offered = listedModels().filter(({ profile }) => profile.canSearch);
  const options = [h("option", { value: "", text: "Not set" }), ...offered.map(({ model }) => h("option", { value: model.desktopModelId, text: model.displayName ? `${model.displayName} (${model.desktopModelId})` : model.desktopModelId }))];
  if (alias && !offered.some(({ model }) => model.desktopModelId === alias)) options.push(h("option", { value: alias, text: `${alias} (cannot be used)` }));
  $("search-model").replaceChildren(...options);
  $("search-model").value = alias;
}
async function saveSearchModel() {
  const alias = $("search-model").value;
  try {
    state.settings = await api.setSearchModel(alias);
    notify(alias ? `${alias} runs the web searches Claude Code asks for.` : "No model is chosen to search the web: models that cannot search answer that no search was done.");
  } finally { renderSearchModel(); }
}

function renderModels() {
  scheduleSetAsideEnd();
  renderImageModel();
  renderSearchModel();
  const host = $("model-groups"); host.replaceChildren();
  if (!state.profiles.length) {
    host.append(h("div", { class: "empty-state" }, h("p", { text: "No providers yet" }), h("span", { class: "sub", text: "Add a provider, then add or fetch its models." }), button("Add provider", () => openProviderModal(), { primary: true })));
    return;
  }
  let shown = 0;
  for (const profile of state.profiles) {
    const models = profile.models.filter((model) => matches(model.displayName, model.desktopModelId, model.upstreamModelId, profile.label));
    if (query && !models.length) continue;
    shown += models.length;
    const enabled = profile.models.filter((model) => model.enabled).length;
    host.append(h("div", { class: `mm-group${profile.enabled ? "" : " off"}`, dataset: { id: profile.id } },
      h("div", { class: "mm-group-head" },
        h("div", {},
          h("div", { class: "mm-group-title", text: `${profile.label} · ${enabled}/${profile.models.length} enabled${profile.enabled ? "" : " · group disabled"}${needsKey(profile) ? " · API key missing" : ""}` }),
          h("div", { class: "mm-group-url", text: profile.upstreamBaseUrl })),
        h("div", { class: "btn-row" },
          button("Discover models", () => openModelModal({ profileId: profile.id, fetch: true }), { action: "discover" }),
          button(profile.enabled ? "Disable group" : "Enable group", guard(() => toggleGroup(profile)), { action: "toggle-group" }),
          button("Edit provider", () => openProviderModal(profile), { action: "edit-provider" }))),
      models.length ? models.map((model) => modelRow(profile, model)) : h("p", { class: "mm-none", text: "No models yet. Choose Discover models, or Add model." })));
  }
  if (query && !shown) host.append(h("p", { class: "mm-none", text: `No model matches "${query}".` }));
}

/** Money as the provider counts it. Amounts under one keep four decimals, so a little credit does not read as nothing. */
const formatMoney = ({ amount, currency }) => amount.toLocaleString("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: amount !== 0 && Math.abs(amount) < 1 ? 4 : 2 });
const BALANCE_LABELS = { account: "Balance", "key-limit": "Key limit left", "key-spent": "Spent by this key" };
async function checkBalance(profile) {
  const check = { checking: true }; balances.set(profile.id, check); renderProviders();
  let outcome;
  try { outcome = { result: await api.checkBalance(profile.id) }; } catch (error) { outcome = { error: error.message || "The balance could not be checked." }; }
  // Saving or deleting the provider meanwhile drops the check.
  if (balances.get(profile.id) === check) { balances.set(profile.id, outcome); renderProviders(); }
}
function balanceRow(profile) {
  const balance = balances.get(profile.id) ?? {}; const result = balance.result;
  const value = balance.checking ? "Checking…" : balance.error ? balance.error : result
    ? `${result.amounts.map(formatMoney).join(", ")}${result.empty ? ", not enough for requests" : ""} · ${clockTime(result.checkedAt)}` : "Not checked";
  const tone = balance.error ? " bad" : result?.empty ? " warn" : result ? "" : " muted";
  return [
    h("div", { class: "pc-balance" },
      h("span", { class: "pc-balance-label", text: result ? BALANCE_LABELS[result.kind] : "Balance" }),
      h("span", { class: `pc-balance-value${tone}`, text: value }),
      button(result || balance.error ? "Check again" : "Check balance", guard(() => checkBalance(profile)), { small: true, action: "balance", disabled: balance.checking === true })),
    result && result.kind !== "account" ? h("div", { class: "pc-hint", text: "OpenRouter shows the account's credits only to a management key, so this is what the key itself may still spend or has spent." }) : null
  ];
}
function providerCard(profile) {
  const listed = profile.models.filter((model) => model.enabled).length; const noAuth = profile.auth === "none"; const keyless = needsKey(profile);
  const keyInput = h("input", { class: "input", type: "password", autocomplete: "new-password", disabled: noAuth, placeholder: noAuth ? "No API key required" : profile.hasKey ? "Configured — leave empty to keep" : "Enter API key", "aria-label": `${profile.label} API key` });
  const urlInput = h("input", { class: "input mono", type: "url", value: profile.upstreamBaseUrl, "aria-label": `${profile.label} base URL` });
  const save = guard(async () => {
    await saveProfileWith(profile, { upstreamBaseUrl: urlInput.value.trim(), secret: keyInput.value });
    notify(`Saved ${profile.label}.`);
  });
  return h("div", { class: `provider-config-card${profile.enabled ? "" : " off"}`, dataset: { id: profile.id } },
    h("h4", {}, h("span", { class: "pc-emblem", text: profile.label.slice(0, 2).toUpperCase() }), h("span", { class: "pc-name", text: profile.label }), tag(FORMAT_NAMES[profile.apiFormat] || profile.apiFormat, "accent")),
    h("div", { class: `pc-meta${keyless ? " warn" : ""}`, text: `${keyless ? `API key missing · ${plural(profile.models.length, "model")} not listed` : `${listed} of ${plural(profile.models.length, "model")} listed`}${profile.enabled ? "" : ", provider disabled"}` }),
    profile.checksBalance ? balanceRow(profile) : null,
    h("label", {}, "API key", h("small", { class: profile.hasKey ? "ok" : "", text: noAuth ? "not required" : profile.hasKey ? "✓ configured" : "○ not set" })),
    keyInput,
    h("label", {}, "Base URL"),
    urlInput,
    h("div", { class: "btn-row" },
      button("Save", save, { small: true, primary: true, action: "save" }),
      button("Edit", () => openProviderModal(profile), { small: true, action: "edit" }),
      button(profile.enabled ? "Disable" : "Enable", guard(() => toggleGroup(profile)), { small: true, action: "toggle" }),
      button("Delete", guard(() => deleteProvider(profile)), { small: true, danger: true, action: "delete" })));
}
function renderProviders() {
  const visible = state.profiles.filter((profile) => matches(profile.label, profile.upstreamBaseUrl, FORMAT_NAMES[profile.apiFormat]));
  $("provider-grid").replaceChildren(...visible.map(providerCard));
  $("provider-empty").classList.toggle("hidden", state.profiles.length > 0);
  $("export-providers").disabled = state.profiles.length === 0;
}

function renderRequests() {
  const visible = state.logs.filter((entry) => matches(entry.model, entry.provider, entry.upstreamModel, entry.error, entry.fallbackFrom, String(entry.status), entry.notRouted ? "not routed" : ""));
  $("log-body").replaceChildren(...visible.map((entry) => requestRow(entry, true)));
  $("log-empty").classList.toggle("hidden", visible.length > 0);
  $("request-count").textContent = query ? `${visible.length} of ${plural(state.logs.length, "request")}` : plural(state.logs.length, "request");
  $("requests-badge").textContent = String(state.logs.length);
  $("inspect-note").classList.toggle("hidden", state.settings.inspectRequests !== true);
}

/** Adds up saved usage rows that share a key, such as a model or a day. */
function sumUsage(rows, keyOf) {
  const totals = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const total = totals.get(key) ?? { day: row.day, provider: row.provider, model: row.model, ...emptyUsage() };
    for (const field of USAGE_COUNTS) total[field] += row[field];
    if (row.cost !== undefined) total.cost = (total.cost ?? 0) + row.cost;
    totals.set(key, total);
  }
  return [...totals.values()];
}
/** Cache writes are billed like input, so they are shown with it. */
const usageCells = (total) => [total.requests, total.errors, total.inputTokens + total.cacheWriteTokens, total.cacheReadTokens, total.outputTokens].map((value) => h("td", { class: "num", text: formatNumber(value) })).concat(h("td", { class: "num", text: formatCost(total.cost) }));

function renderUsage() {
  const first = new Date(); if (usageRange !== "all") first.setDate(first.getDate() - (USAGE_DAYS[usageRange] - 1));
  const rows = usageRange === "all" ? state.usage : state.usage.filter((row) => row.day >= dayKey(first));
  const all = sumUsage(rows, () => "")[0] ?? emptyUsage();
  const models = sumUsage(rows, (row) => `${row.provider}\n${row.model}`).sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.requests - a.requests);
  const days = sumUsage(rows, (row) => row.day).sort((a, b) => b.day.localeCompare(a.day));
  for (const item of $("usage-range").children) item.classList.toggle("btn-primary", item.dataset.range === usageRange);
  $("usage-requests").textContent = formatNumber(all.requests); $("usage-errors").textContent = formatNumber(all.errors);
  $("usage-in").textContent = formatNumber(all.inputTokens + all.cacheWriteTokens); $("usage-cached").textContent = formatNumber(all.cacheReadTokens);
  $("usage-out").textContent = formatNumber(all.outputTokens); $("usage-cost").textContent = formatCost(all.cost);
  $("usage-count").textContent = rows.length ? `${plural(models.length, "model")} · ${plural(days.length, "day")}` : "";
  $("usage-model-body").replaceChildren(...models.map((total) => h("tr", {}, h("td", { class: "mono", text: total.model }), h("td", { text: total.provider }), usageCells(total))));
  $("usage-day-body").replaceChildren(...days.map((total) => h("tr", {},
    h("td", { class: "time", text: new Date(`${total.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }) }), usageCells(total))));
  $("usage-empty").classList.toggle("hidden", rows.length > 0); $("usage-days").classList.toggle("hidden", rows.length === 0);
  $("clear-usage").disabled = state.usage.length === 0;
}
async function refreshUsage() {
  state.usage = await api.listUsage();
  renderUsage();
}

function renderSettings() {
  for (const input of document.querySelectorAll("[data-setting]")) input.checked = state.settings[input.dataset.setting] === true;
  if (document.activeElement !== $("gateway-port")) $("gateway-port").value = String(state.port);
  if (!state.launchAtLoginAvailable) { document.querySelector('[data-setting="launchAtLogin"]').disabled = true; $("login-hint").textContent = "Available in installed builds."; }
  $("storage-dot").className = `dot ${state.keyStorageAvailable ? "on" : "bad"}`;
  $("storage-state").textContent = state.keyStorageAvailable ? "Protected" : "Unavailable";
  $("storage-copy").textContent = state.keyStorageAvailable ? "Saved API keys are protected by your system keychain and sent to their configured provider only when needed." : "API keys cannot be saved until secure system key storage is available.";
  $("storage-warning").classList.toggle("hidden", state.keyStorageAvailable);
}

/** Shows the result of the last update check, and says so once when a newer version is first found. */
function applyUpdate(update) {
  const isNew = update.available && update.latestVersion !== state.update.latestVersion;
  state.update = update;
  $("update-badge").classList.toggle("hidden", !update.available);
  $("open-release").classList.toggle("hidden", !update.available);
  const checked = update.checkedAt ? new Date(update.checkedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "";
  $("update-state").textContent = update.available ? `Version ${update.latestVersion} is available.${update.error ? ` The last check failed: ${update.error}` : ""}`
    : update.error ? `Could not check for a new version. ${update.error}`
    : checked ? `Up to date. Last checked ${checked}.` : "Not checked for a new version yet.";
  if (isNew) notify(`Model Bridge ${update.latestVersion} is available. Open Settings to see it.`);
}
async function checkForUpdate() {
  const control = $("check-update"); control.disabled = true;
  try {
    const update = await api.checkForUpdate();
    applyUpdate(update);
    notify(update.error ? `Could not check for a new version. ${update.error}` : update.available ? `Model Bridge ${update.latestVersion} is available.` : "Model Bridge is up to date.", Boolean(update.error));
  } finally { control.disabled = false; }
}

function renderAll() { renderStatus(); renderDashboard(); renderModels(); renderProviders(); renderRequests(); renderUsage(); renderJobs(); }

// ---------- setup check ----------

async function runSetupCheck() {
  // Cleared at once, so a check that is still running is never mistaken for the last one.
  $("check-groups").dataset.checked = "";
  setupResult = await api.runSetupCheck();
  renderSetupCheck();
  $("check-groups").dataset.checked = "yes";
}
function renderSetupCheck() {
  const [label, tone, sentence] = CHECK_OVERALL[setupResult.overall];
  const count = (level) => setupResult.checks.filter((item) => item.level === level).length;
  const counts = [count("fail") ? `${count("fail")} blocking` : "", count("warn") ? plural(count("warn"), "problem") : ""].filter(Boolean).join(", ");
  $("check-overall").textContent = label; $("check-overall").className = `sc-badge ${tone}`;
  $("check-summary").textContent = counts ? `${sentence} ${counts}.` : sentence;
  const groups = [...new Set(setupResult.checks.map((item) => item.group))];
  $("check-groups").replaceChildren(...groups.map((group) => h("div", { class: "form-section sc-group" }, h("h3", { text: group }), setupResult.checks.filter((item) => item.group === group).map(setupRow))));
}
function setupRow(item) {
  return h("div", { class: "sc-row", dataset: { check: item.id, level: item.level } },
    h("span", { class: `sc-icon ${item.level}`, text: CHECK_ICONS[item.level], title: item.level }),
    h("div", {}, h("div", { class: "sc-title", text: item.title }), item.detail ? h("div", { class: "sc-detail", text: item.detail }) : null),
    item.action ? button(CHECK_ACTIONS[item.action], guard(() => fixSetup(item.action)), { small: true, action: "fix" }) : null);
}
async function saveGatewayPort() {
  try {
    const result = await api.setGatewayPort($("gateway-port").value);
    state.port = result.port;
    if (!result.changed) { notify(`The gateway already uses port ${result.port}.`); return; }
    const code = result.claudeCode === "moved" ? " Claude Code's settings point at it now."
      : result.claudeCode === "not-connected" ? ""
      : ` Claude Code's settings could not be changed: ${result.claudeCode.error} Choose Configure CLI and IDE on the Claude Code page.`;
    const where = result.running ? `The gateway now listens on port ${result.port}.` : `The gateway will listen on port ${result.port} when it starts.`;
    notify(`${where}${code} Export the Claude Desktop configuration and import it again, so Claude Desktop uses the new port.`);
  } finally {
    $("gateway-port").value = String(state.port);
    renderStatus();
  }
}

async function fixSetup(action) {
  if (action !== "start-gateway") { setTab(action); return; }
  await setGateway(true);
  await runSetupCheck();
}
async function copySetupReport() {
  if (!setupResult) await runSetupCheck();
  await navigator.clipboard.writeText(setupResult.report);
  notify("Copied the setup check. It holds no API key.");
}
async function testEveryModel() {
  const models = listedModels();
  if (!models.length) { notify("There is no model to test yet. Add a provider with a model first.", true); return; }
  checkTests = models.map(({ profile, model }) => ({ alias: model.desktopModelId, name: model.displayName || model.desktopModelId, provider: profile.label, profileId: profile.id, result: null }));
  const trigger = $("check-test-all"); trigger.disabled = true;
  try {
    for (const [index, item] of checkTests.entries()) {
      trigger.textContent = `Testing ${index + 1} of ${checkTests.length}…`; renderCheckTests();
      try { item.result = await runTest(item.profileId, item.alias); }
      catch (error) { item.result = { ok: false, text: error.message || "The test could not run." }; }
      testResults.set(item.alias, item.result);
    }
  } finally { trigger.disabled = false; trigger.textContent = "Test every model"; renderCheckTests(); renderModels(); }
  const failures = checkTests.filter((item) => !item.result?.ok).length;
  notify(failures ? `${plural(failures, "model")} did not answer. Each row says why.` : `All ${plural(checkTests.length, "model")} answered.`, failures > 0);
}
function renderCheckTests() {
  $("check-test-wrap").classList.toggle("hidden", checkTests.length === 0);
  $("check-test-body").replaceChildren(...checkTests.map((item) => h("tr", { dataset: item.result ? { alias: item.alias, result: item.result.ok ? "ok" : "failed" } : { alias: item.alias } },
    h("td", {}, h("div", { text: item.name }), item.name !== item.alias ? h("div", { class: "mono sc-alias", text: item.alias }) : null),
    h("td", { text: item.provider }),
    h("td", { class: item.result ? (item.result.ok ? "sc-pass" : "sc-fail") : "sc-wait", text: item.result ? item.result.text : "Waiting…" }))));
}

// ---------- provider window ----------

function parseHeaders(text) {
  const headers = {};
  for (const line of text.split("\n").map((item) => item.trim()).filter(Boolean)) {
    const at = line.indexOf(":");
    if (at < 1) throw new Error(`"${line}" is not a header. Write it as Name: value.`);
    headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return headers;
}
function syncKeyField() {
  const noAuth = $("p-auth").value === "none"; const existing = profileById(editingProviderId);
  $("p-secret").disabled = noAuth;
  $("p-key-state").textContent = noAuth ? "not required" : existing?.hasKey ? "✓ configured" : "";
  $("p-key-state").classList.toggle("ok", Boolean(existing?.hasKey) && !noAuth);
  $("p-secret").placeholder = noAuth ? "No API key required" : existing?.hasKey ? "Configured — leave empty to keep" : "Enter provider API key";
  $("p-key-hint").textContent = noAuth ? "This provider does not need an API key." : "Encrypted with your operating system's secure keychain.";
}
function applyPreset() {
  const preset = state.presets.find((item) => item.id === $("p-preset").value); if (!preset) return;
  $("p-format").value = preset.apiFormat; $("p-auth").value = preset.auth; $("p-url").value = preset.defaultUrl;
  if (!editingProviderId) $("p-label").value = preset.id === "custom" ? "" : preset.label;
  syncKeyField();
}
function openProviderModal(profile = null) {
  editingProviderId = profile?.id ?? null;
  $("provider-modal-title").textContent = profile ? `Edit ${profile.label}` : "Add provider";
  $("p-preset").value = profile && state.presets.some((preset) => preset.id === profile.providerId) ? profile.providerId : "custom";
  $("p-label").value = profile?.label ?? ""; $("p-url").value = profile?.upstreamBaseUrl ?? "";
  $("p-format").value = profile?.apiFormat ?? "openai"; $("p-auth").value = profile?.auth ?? "bearer"; $("p-secret").value = "";
  $("p-headers").value = Object.entries(profile?.headers || {}).map(([name, value]) => `${name}: ${value}`).join("\n");
  $("p-timeout").value = profile?.timeoutSec ?? ""; $("p-retries").value = profile?.maxRetries ?? "";
  $("p-advanced").open = Boolean(profile && (profile.headers || profile.timeoutSec !== undefined || profile.maxRetries !== undefined));
  syncKeyField(); showModal("provider-modal"); $(profile ? "p-label" : "p-preset").focus();
}
async function saveProvider(thenFetch) {
  if (!$("p-timeout").checkValidity() || !$("p-retries").checkValidity()) $("p-advanced").open = true;
  if (!$("provider-form").reportValidity()) return;
  const existing = profileById(editingProviderId);
  const result = await api.saveProfile({
    ...(existing ? { id: existing.id } : {}), label: $("p-label").value.trim(), providerPreset: $("p-preset").value, apiFormat: $("p-format").value,
    auth: $("p-auth").value, upstreamBaseUrl: $("p-url").value.trim(), secret: $("p-secret").value, headers: parseHeaders($("p-headers").value),
    timeoutSec: $("p-timeout").value, maxRetries: $("p-retries").value, models: existing?.models ?? [], enabled: existing?.enabled ?? true
  });
  balances.delete(result.profile.id);
  state.profiles = result.profiles; hideModals(); renderAll();
  notify(`Saved ${result.profile.label}.`);
  if (thenFetch) openModelModal({ profileId: result.profile.id, fetch: true });
}

// ---------- model window ----------

function setModelResult(result) {
  const output = $("m-result"); output.classList.toggle("hidden", !result);
  if (result) { output.textContent = result.text; output.classList.toggle("failed", !result.ok); }
}
function openModelModal({ profileId, alias, fetch } = {}) {
  if (!state.profiles.length) { openProviderModal(); notify("Add a provider first, then add its models."); return; }
  const profile = profileById(profileId) || state.profiles[0];
  const model = alias ? profile.models.find((item) => item.desktopModelId === alias) : null;
  editingModel = model ? { profileId: profile.id, alias } : null;
  // Opened from Discover models: only the provider and its model list, without the single-model fields.
  const discover = Boolean(fetch) && !model; $("model-form").classList.toggle("discover", discover);
  $("model-modal-title").textContent = model ? "Edit model" : discover ? "Add models from a provider" : "Add custom model";
  const select = $("m-provider"); select.replaceChildren(...state.profiles.map((item) => h("option", { value: item.id, text: item.label })));
  select.value = profile.id; select.disabled = Boolean(model);
  $("m-upstream").value = model?.upstreamModelId ?? ""; $("m-name").value = model?.displayName ?? ""; $("m-alias").value = model?.desktopModelId ?? "";
  $("m-behavior").value = model?.behavesAs ?? DEFAULT_BEHAVIOR; $("m-effort").value = model?.maxEffort ?? "";
  $("m-fallbacks").value = (model?.fallbacks ?? []).join(", "); $("m-1m").checked = model?.supports1m === true; $("m-enabled").checked = model ? model.enabled : true;
  $("m-images").checked = model?.readsImages !== false;
  $("m-price-in").value = model?.inputPrice ?? ""; $("m-price-out").value = model?.outputPrice ?? ""; $("m-price-cached").value = model?.cachedInputPrice ?? "";
  $("m-max-output").value = model?.maxOutputTokens ?? ""; $("m-context").value = model?.contextWindow ?? "";
  $("m-fetch").classList.toggle("hidden", Boolean(model)); $("m-picker").classList.add("hidden"); fetched = []; picked.clear(); setModelResult(null);
  showModal("model-modal");
  if (fetch) guard(fetchProviderModels)(); else $("m-upstream").focus();
}
/** Saves the model in the window. Returns its provider and alias, or null when the form is not valid yet. */
async function saveModel() {
  if (!$("model-form").reportValidity()) return null;
  const profile = profileById($("m-provider").value); const previous = editingModel?.alias;
  const upstreamModelId = $("m-upstream").value.trim();
  const model = {
    upstreamModelId, displayName: $("m-name").value.trim(), desktopModelId: $("m-alias").value.trim() || uniqueAlias(aliasFrom(upstreamModelId), [], previous),
    behavesAs: $("m-behavior").value.trim() || DEFAULT_BEHAVIOR, maxEffort: $("m-effort").value, supports1m: $("m-1m").checked, enabled: $("m-enabled").checked,
    fallbacks: $("m-fallbacks").value.split(",").map((alias) => alias.trim()).filter(Boolean),
    inputPrice: $("m-price-in").value, outputPrice: $("m-price-out").value, cachedInputPrice: $("m-price-cached").value,
    maxOutputTokens: $("m-max-output").value, contextWindow: $("m-context").value, readsImages: $("m-images").checked
  };
  if (!previous && profile.models.length >= MAX_MODELS) throw new Error(`A provider holds at most ${MAX_MODELS} models.`);
  await saveProfileWith(profile, { models: previous ? profile.models.map((item) => item.desktopModelId === previous ? model : item) : [...profile.models, model] });
  if (previous && previous !== model.desktopModelId) testResults.delete(previous);
  if ($("sec-code").classList.contains("active")) await refreshClaudeCode();
  editingModel = { profileId: profile.id, alias: model.desktopModelId };
  $("m-alias").value = model.desktopModelId; $("m-provider").disabled = true; $("m-fetch").classList.add("hidden"); $("m-picker").classList.add("hidden"); $("model-modal-title").textContent = "Edit model";
  return { profile, alias: model.desktopModelId, created: !previous, name: model.displayName || model.desktopModelId };
}
/** The models a provider lists, asked with its saved key. */
const modelsListedBy = (profile) => api.discoverModels({ apiFormat: profile.apiFormat, auth: profile.auth, upstreamBaseUrl: profile.upstreamBaseUrl, secret: "", profileId: profile.id });
async function fetchProviderModels() {
  const profile = profileById($("m-provider").value); if (!profile) return;
  const trigger = $("m-fetch"); trigger.disabled = true; trigger.textContent = "Fetching…"; setModelResult(null);
  try {
    const models = await modelsListedBy(profile);
    const existing = new Set(profile.models.map((model) => model.upstreamModelId));
    fetched = models.map((model) => ({ ...model, added: existing.has(model.id) })); picked.clear();
    $("m-pick-search").value = ""; $("m-picker").classList.remove("hidden"); renderPicker();
    setModelResult(fetched.some((item) => !item.added) ? { ok: true, text: `Select models below, then choose Add selected.${fetched.some((item) => !item.added && item.contextWindow) ? " The context window shown is saved with the model." : ""}` } : { ok: true, text: fetched.length ? "Every model the provider lists is already added." : "The provider returned no models." });
  } catch (error) { $("m-picker").classList.add("hidden"); setModelResult({ ok: false, text: error.message || "The provider's model list could not be fetched." }); }
  finally { trigger.disabled = false; trigger.textContent = "Fetch provider models"; }
}
function visiblePicks() { const filter = $("m-pick-search").value.trim().toLowerCase(); return fetched.filter((item) => !filter || item.id.toLowerCase().includes(filter)); }
function renderPicker() {
  const visible = visiblePicks();
  $("m-pick-list").replaceChildren(...visible.map((item) => h("label", { class: `pick-row${item.added ? " added" : ""}` },
    h("input", { type: "checkbox", checked: item.added || picked.has(item.id), disabled: item.added, onchange: (event) => { if (event.target.checked) picked.add(item.id); else picked.delete(item.id); renderPickerCount(); } }),
    h("span", { text: item.id }), item.added ? h("small", { text: "already added" }) : item.contextWindow ? h("small", { text: `${formatNumber(item.contextWindow)}-token window` }) : null)));
  renderPickerCount();
}
function renderPickerCount() {
  $("m-pick-count").textContent = `${visiblePicks().length} of ${plural(fetched.length, "model")} · ${picked.size} selected`;
  $("m-pick-add").disabled = picked.size === 0;
}
async function addPicked() {
  const profile = profileById($("m-provider").value); const room = MAX_MODELS - profile.models.length; const ids = [...picked].slice(0, room); const aliases = [];
  const models = ids.map((id) => { const alias = uniqueAlias(aliasFrom(id), aliases); aliases.push(alias); const contextWindow = fetched.find((item) => item.id === id)?.contextWindow; return { desktopModelId: alias, upstreamModelId: id, behavesAs: DEFAULT_BEHAVIOR, enabled: true, ...(contextWindow ? { contextWindow } : {}) }; });
  await saveProfileWith(profile, { models: [...profile.models, ...models] });
  hideModals(); setTab("models");
  notify(`${ids.length < picked.size ? `Added ${ids.length} of ${picked.size}: a provider holds at most ${MAX_MODELS} models.` : `Added ${plural(ids.length, "model")} to ${profile.label}.`} Export again for Claude Desktop unless gateway discovery is on; restart Desktop or its Code session to refresh.`);
}

// ---------- startup and events ----------

function setQuery(value, source) {
  query = value.trim().toLowerCase();
  for (const id of ["global-search", "model-search", "request-search"]) if ($(id) !== source) $(id).value = value;
  renderModels(); renderProviders(); renderRequests();
}
async function exportConfig() {
  const result = await api.exportConfig();
  if (!result.canceled) notify(`Exported ${plural(result.models, "model")} to ${result.filePath}. Import it in Claude Desktop, then relaunch Desktop and its Code sessions.`);
}
async function exportProviders() {
  const result = await api.exportProviders();
  if (result.canceled) return;
  const left = result.headersLeftOut;
  notify(`Exported ${plural(result.providers, "provider")} and ${plural(result.models, "model")} to ${result.filePath}. API keys are not in the file.${left ? ` ${plural(left, "extra header")} that may hold a key ${left === 1 ? "was" : "were"} left out too.` : ""}`);
}
async function importProviders() {
  const result = await api.importProviders();
  if (result.canceled) return;
  state.profiles = result.profiles; renderAll();
  const aliases = result.skipped.map((item) => item.alias);
  const left = aliases.length ? ` Left out ${plural(aliases.length, "model")} (${aliases.slice(0, 5).join(", ")}${aliases.length > 5 ? ", …" : ""}): the alias is already in use, or the provider is full.` : "";
  if (!result.providers && !result.models) { notify(`Everything in this file is already in your list.${left}`); return; }
  const what = [result.providers ? plural(result.providers, "provider") : "", result.models ? plural(result.models, "model") : ""].filter(Boolean).join(" and ");
  const keys = result.needKey ? ` ${plural(result.needKey, "provider")} ${result.needKey === 1 ? "needs" : "need"} an API key: enter it on ${result.needKey === 1 ? "its card" : "their cards"} in Providers.` : "";
  notify(`Imported ${what}.${keys}${left}`);
}
function renderClaudeCode() {
  const { connected, settingsPath } = state.claudeCode;
  $("claude-code-state").textContent = connected ? "Connected" : "Not connected";
  $("claude-code-state").className = `tag ${connected ? "tag-green" : "tag-muted"}`;
  $("disconnect-claude-code").disabled = !connected;
  $("claude-code-path").textContent = settingsPath ? `Settings file: ${settingsPath}.` : "";
  renderWindows();
  renderStatusLine();
}
/** What Claude Code goes by for a model's context window: the state, its icon, and what it means. */
const WINDOW_STATES = [
  ["written", "ok", "In Claude Code's settings", ""],
  ["ready", "info", "Not in Claude Code's settings yet", "Configure CLI and IDE writes them."],
  ["unknown", "warn", "No context window set", "Claude Code assumes 1 million tokens for these. Fill them in from the providers' model lists, or choose one to enter it yourself."],
  ["small", "info", "Under 100,000 tokens", "Claude Code takes no size this small. It summarizes when Model Bridge answers that the prompt is too long."],
  ["own", "info", "Size set by you", "Claude Code's settings hold a size of your own for these, so Model Bridge leaves it."],
  ["known", "info", "Left to Claude Code", "Claude Code knows these Claude models by name and has a size of its own for them."]
];
function renderWindows() {
  const windows = state.claudeCode.windows || [];
  $("cc-windows").classList.toggle("hidden", !windows.length);
  $("cc-windows-rows").replaceChildren(...WINDOW_STATES.filter(([name]) => windows.some((item) => item.state === name)).map(([name, level, title, detail]) => h("div", { class: "sc-row", dataset: { state: name } },
    h("span", { class: `sc-icon ${level}`, text: CHECK_ICONS[level] }),
    h("div", {}, h("div", { class: "sc-title", text: title }), detail ? h("div", { class: "sc-detail", text: detail }) : null,
      h("div", { class: "window-list" }, windows.filter((item) => item.state === name).map(({ alias, size }) => name === "unknown" ? button(alias, () => openWindowField(alias), { small: true }) : tag(size ? `${alias} ${formatNumber(size)}` : alias, level === "ok" ? "green" : "muted")))),
    name === "unknown" ? button(fillingWindows ? "Fetching…" : "Fill in from providers", guard(fillWindows), { small: true, action: "fill-windows", disabled: fillingWindows }) : null)));
}
/** Gives the models without a context window the one in their provider's list. A provider whose list cannot be fetched does not hold up the others. */
async function fillWindows() {
  const missing = new Set(state.claudeCode.windows.filter((item) => item.state === "unknown").map((item) => item.alias));
  const providers = [...new Set(listedModels().filter(({ model }) => missing.has(model.desktopModelId)).map(({ profile }) => profile))];
  const problems = []; let filled = 0; let notListed = 0;
  fillingWindows = true; renderWindows();
  await Promise.all(providers.map(async (provider) => {
    try {
      const sizes = new Map((await modelsListedBy(provider)).map((model) => [model.id, model.contextWindow]));
      // Read again, since the provider can be changed while its list is fetched. A size entered meanwhile stays.
      const profile = profileById(provider.id); if (!profile) return;
      const empty = profile.models.filter((model) => missing.has(model.desktopModelId) && !model.contextWindow);
      const found = empty.filter((model) => sizes.get(model.upstreamModelId));
      if (found.length) await saveProfileWith(profile, { models: profile.models.map((model) => found.includes(model) ? { ...model, contextWindow: sizes.get(model.upstreamModelId) } : model) });
      filled += found.length; notListed += empty.length - found.length;
    } catch (error) { problems.push(`${provider.label}: ${error.message}`); }
  }));
  fillingWindows = false; await refreshClaudeCode();
  const message = [
    filled ? `Filled in the context window of ${plural(filled, "model")}.` : "",
    notListed ? `The providers' lists give no size for ${plural(notListed, "model")}.` : "", ...problems
  ].filter(Boolean).join(" ");
  if (message) notify(message, problems.length > 0);
}
function openWindowField(alias) {
  const listed = listedModels().find(({ model }) => model.desktopModelId === alias);
  if (!listed) return;
  openModelModal({ profileId: listed.profile.id, alias });
  $("m-context").focus();
}
/** While connected the settings file decides, since another status line can be set there from Claude Code. */
function renderStatusLine() {
  const { connected, statusLine, ownStatusLine, statusLineExample } = state.claudeCode;
  const on = statusLine === true || (!connected && state.settings.claudeCodeStatusLine === true);
  const own = "It is kept aside while this is on, and comes back when you switch this off or disconnect.";
  $("cc-status-line-on").checked = on;
  $("cc-status-line-example").textContent = statusLineExample || "";
  $("cc-status-line-example").parentElement.classList.toggle("hidden", !statusLineExample);
  $("cc-status-line-note").textContent = [
    on && !connected ? "Configure CLI and IDE writes it to Claude Code's settings." : "",
    ownStatusLine !== undefined ? `Claude Code's settings hold a status line of your own. ${own}` : on && state.settings.ownStatusLine !== undefined ? `Claude Code's settings held a status line of your own. ${own}` : ""
  ].filter(Boolean).join(" ");
}
async function saveStatusLine() {
  const input = $("cc-status-line-on"); const on = input.checked;
  // A second change waits for the first, so the file ends up as the switch shows it.
  input.disabled = true;
  try {
    const result = await api.setClaudeCodeStatusLine(on);
    state.settings = result.settings;
    notify(on ? (result.written ? "Added to Claude Code's settings. Open terminal sessions show it right away." : "Saved. Configure CLI and IDE writes it to Claude Code's settings.")
      : result.written ? `Taken out of Claude Code's settings.${result.ownIsBack ? " Your own status line is back." : ""}` : "Saved.");
  } finally { try { await refreshClaudeCode(); } finally { input.disabled = false; } }
}
const JOB_NAMES = { main: "New sessions", subagents: "Subagents", haiku: "Background tasks", sonnet: "sonnet", opus: "opus", fable: "fable" };
/** Fills each job's list with the models clients can use, keeping a saved choice that is no longer one of them. */
function renderJobs() {
  const chosen = state.settings.claudeCodeModels || {};
  const listed = listedModels();
  const usable = new Set(listed.map(({ model }) => model.desktopModelId));
  for (const select of document.querySelectorAll("[data-job]")) {
    const alias = chosen[select.dataset.job] || "";
    const options = [h("option", { value: "", text: "Not set" }), ...listed.map(({ model }) => h("option", { value: model.desktopModelId, text: model.displayName ? `${model.displayName} (${model.desktopModelId})` : model.desktopModelId }))];
    if (alias && !usable.has(alias)) options.push(h("option", { value: alias, text: `${alias} (not enabled)` }));
    select.replaceChildren(...options);
    select.value = alias;
  }
  $("cc-all-subagents").checked = chosen.allSubagents === true;
  $("cc-all-subagents").disabled = !chosen.subagents;
  const missing = Object.keys(JOB_NAMES).filter((job) => chosen[job] && !usable.has(chosen[job]));
  const one = missing.length === 1;
  $("cc-jobs-warning").textContent = missing.length ? `${missing.map((job) => `${chosen[job]} (${JOB_NAMES[job]})`).join(", ")} ${one ? "is" : "are"} not an enabled model. Claude Code's requests for ${one ? "it" : "them"} fail until you enable ${one ? "it" : "them"} or choose another.` : "";
  $("cc-jobs-warning").classList.toggle("hidden", !missing.length);
}
async function saveJobs() {
  const choices = Object.fromEntries([...document.querySelectorAll("[data-job]")].map((select) => [select.dataset.job, select.value]));
  choices.allSubagents = $("cc-all-subagents").checked;
  try {
    const result = await api.setClaudeCodeModels(choices);
    state.settings = result.settings;
    notify(result.written ? "Saved and written to Claude Code's settings. Claude Code uses it from its next session." : "Saved. Configure CLI and IDE writes it to Claude Code's settings.");
  } finally { renderJobs(); }
  // The example shows the model new sessions start on.
  await refreshClaudeCode();
}
async function refreshClaudeCode() {
  state.claudeCode = await api.getClaudeCodeStatus();
  renderClaudeCode();
}
async function configureClaudeCode() {
  const result = await api.configureClaudeCode();
  state.settings = result.settings;
  await refreshClaudeCode();
  notify(`Connected ${plural(result.models, "model")} to Claude Code CLI/IDE. Restart the CLI or IDE session to refresh its model picker.${result.backupPath ? ` Your earlier settings were copied to ${result.backupPath}.` : ""}`);
}
async function disconnectClaudeCode() {
  const result = await api.disconnectClaudeCode();
  state.settings = result.settings;
  await refreshClaudeCode();
  notify(result.changed ? "Disconnected Claude Code CLI/IDE from Model Bridge. Restart the CLI or IDE session." : "Claude Code CLI/IDE was not connected to Model Bridge.");
}
async function refresh() {
  const [app, presets, logs, claudeCode, usage, update] = await Promise.all([api.getState(), api.getPresets(), api.listLog(), api.getClaudeCodeStatus(), api.listUsage(), api.getUpdateStatus()]);
  Object.assign(state, { usage, claudeCode, profiles: app.profiles, presets, logs, settings: app.settings, setAside: app.setAside || [], isRunning: app.isRunning, gatewayError: app.gatewayError || "", keyStorageAvailable: app.keyStorageAvailable, port: app.port, launchAtLoginAvailable: app.launchAtLoginAvailable === true });
  $("p-preset").replaceChildren(...presets.map((preset) => h("option", { value: preset.id, text: preset.label })));
  $("app-version").textContent = `Model Bridge ${app.version}`;
  renderSettings(); renderClaudeCode(); renderAll(); applyUpdate(update);
}

for (const item of document.querySelectorAll(".nav-item")) item.addEventListener("click", () => setTab(item.dataset.tab));
for (const link of document.querySelectorAll("[data-goto]")) link.addEventListener("click", () => setTab(link.dataset.goto));
for (const close of document.querySelectorAll("[data-close]")) close.addEventListener("click", hideModals);
for (const modal of document.querySelectorAll(".modal-backdrop")) modal.addEventListener("mousedown", (event) => { if (event.target === modal) hideModals(); });
for (const id of ["global-search", "model-search", "request-search"]) $(id).addEventListener("input", (event) => setQuery(event.target.value, event.target));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideModals();
  else if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) { event.preventDefault(); $("global-search").focus(); }
});
$("sidebar-toggle").addEventListener("click", () => $("sidebar").classList.toggle("collapsed"));

async function setGateway(running) {
  try {
    if (!running) { await api.stopGateway(); state.isRunning = false; notify("Gateway stopped. Claude Desktop and Claude Code cannot reach your models until it runs again."); }
    else {
      if (!listedModels().length) { notify("Add a provider with at least one listed model first.", true); return; }
      await api.startGateway(); state.isRunning = true; state.gatewayError = ""; notify(`Gateway running with ${plural(listedModels().length, "model")}.`);
    }
  } catch (error) { state.gatewayError = error.message || ""; notify(error.message || "The gateway could not be started.", true); }
  renderStatus();
}
$("toggle-gateway").addEventListener("click", () => setGateway(!state.isRunning));

$("add-model").addEventListener("click", () => openModelModal());
$("add-provider").addEventListener("click", () => openProviderModal());
$("add-provider-chip").addEventListener("click", () => openProviderModal());
$("export-config").addEventListener("click", guard(exportConfig));
$("export-config-chip").addEventListener("click", guard(exportConfig));
$("export-providers").addEventListener("click", guard(exportProviders));
$("import-providers").addEventListener("click", guard(importProviders));
$("open-docs").addEventListener("click", () => api.openDocs());
$("configure-claude-code").addEventListener("click", guard(configureClaudeCode));
$("disconnect-claude-code").addEventListener("click", guard(disconnectClaudeCode));
for (const input of [...document.querySelectorAll("[data-job]"), $("cc-all-subagents")]) input.addEventListener("change", guard(saveJobs));
$("cc-status-line-on").addEventListener("change", guard(saveStatusLine));
$("image-model").addEventListener("change", guard(saveImageModel));
$("search-model").addEventListener("change", guard(saveSearchModel));
$("gateway-port-save").addEventListener("click", guard(saveGatewayPort));
$("gateway-port").addEventListener("keydown", (event) => { if (event.key === "Enter") guard(saveGatewayPort)(); });
$("open-claude-code-docs").addEventListener("click", () => api.openClaudeCodeDocs());
$("check-refresh").addEventListener("click", guard(runSetupCheck));
$("check-copy").addEventListener("click", guard(copySetupReport));
$("check-test-all").addEventListener("click", guard(testEveryModel));
$("clear-log").addEventListener("click", guard(async () => { await api.clearLog(); state.logs = []; renderDashboard(); renderRequests(); }));
for (const item of $("usage-range").children) item.addEventListener("click", () => { usageRange = item.dataset.range; renderUsage(); });
$("clear-usage").addEventListener("click", guard(async () => {
  if (!window.confirm("Clear the saved usage history? This cannot be undone.")) return;
  await api.clearUsage(); await refreshUsage();
  notify("Cleared the usage history.");
}));

$("p-preset").addEventListener("change", applyPreset);
$("p-auth").addEventListener("change", syncKeyField);
$("provider-form").addEventListener("submit", (event) => { event.preventDefault(); guard(saveProvider)(false); });
$("p-save-fetch").addEventListener("click", guard(() => saveProvider(true)));

$("m-provider").addEventListener("change", () => {
  $("m-picker").classList.add("hidden"); fetched = []; picked.clear(); setModelResult(null);
  if ($("model-form").classList.contains("discover")) guard(fetchProviderModels)();
});
$("model-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if ($("model-form").classList.contains("discover")) return;
  guard(async () => {
    const saved = await saveModel(); if (!saved) return;
    hideModals();
    notify(saved.created ? `Added ${saved.name}. Export again for Claude Desktop unless gateway discovery is on; restart Desktop or its Code session to refresh.` : `Saved ${saved.name}.`);
  })();
});
$("m-test").addEventListener("click", guard(async () => {
  const saved = await saveModel(); if (!saved) return;
  const trigger = $("m-test"); trigger.disabled = true; trigger.textContent = "Testing…"; setModelResult(null);
  try { const result = await runTest(saved.profile.id, saved.alias); testResults.set(saved.alias, result); setModelResult(result); renderModels(); }
  finally { trigger.disabled = false; trigger.textContent = "Test connection"; }
}));
$("m-fetch").addEventListener("click", guard(fetchProviderModels));
$("m-pick-search").addEventListener("input", renderPicker);
$("m-pick-all").addEventListener("click", () => { for (const item of visiblePicks()) if (!item.added) picked.add(item.id); renderPicker(); });
$("m-pick-none").addEventListener("click", () => { picked.clear(); renderPicker(); });
$("m-pick-add").addEventListener("click", guard(addPicked));

for (const input of document.querySelectorAll("[data-setting]")) input.addEventListener("change", async () => {
  try { state.settings = await api.updateSettings({ [input.dataset.setting]: input.checked }); }
  catch (error) { input.checked = !input.checked; notify(error.message || "The setting could not be saved.", true); return; }
  // Switching the inspector off deletes the kept contents, so the list is read again without its View buttons.
  if (input.dataset.setting === "inspectRequests") guard(async () => { if (!state.settings.inspectRequests) state.logs = await api.listLog(); renderDashboard(); renderRequests(); })();
});
for (const item of $("inspect-tabs").querySelectorAll("[data-part]")) item.addEventListener("click", () => { inspected.part = item.dataset.part; renderInspector(); });
$("inspect-copy").addEventListener("click", guard(async () => { await navigator.clipboard.writeText($("inspect-text").textContent); notify("Copied."); }));

$("minimize-window").addEventListener("click", () => api.minimize());
$("maximize-window").addEventListener("click", () => api.toggleMaximize());
$("close-window").addEventListener("click", () => api.close());
api.onSetAside((list) => { state.setAside = list; renderModels(); });
api.onLog((entry) => {
  state.logs.unshift(entry); if (state.logs.length > 300) state.logs.length = 300; renderDashboard(); renderRequests();
  if ($("sec-usage").classList.contains("active")) guard(refreshUsage)();
});
$("check-update").addEventListener("click", guard(checkForUpdate));
$("open-release").addEventListener("click", guard(() => api.openReleasePage()));
api.onUpdate(applyUpdate);
api.onStatus((status) => { state.isRunning = status.isRunning; state.gatewayError = status.error || ""; renderStatus(); });
refresh().catch((error) => notify(error.message || "Saved providers could not be loaded.", true));
