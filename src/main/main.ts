import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, safeStorage, shell, Tray, type IpcMainInvokeEvent, type NativeImage } from "electron";
import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { basename, isAbsolute, join } from "node:path";
import { APP_VERSION, DEFAULT_SETTINGS, type AppSettings, type ClaudeCodeModels, type RequestLogEntry, type ResolvedProfile } from "../config";
import { desktopGatewayModelId, discoverProviderModels, listCandidates, probeRoute, startGateway, type GatewayHandle } from "../gateway";
import { deleteProfile, getProfileWithSecret, importProviders, publicProfile, readSettings, readStore, resolveEnabledProfiles, saveProfile, setProfileEnabled, writeClaudeCodeModels, writeClaudeCodeWindows, writeGatewayPort, writeImageModel, writeSearchModel, writeSettings, writeStatusLineChoice } from "./store";
import { secureStorageAvailable, secureStorageUnavailableMessage } from "./secure-storage";
import { PROVIDERS } from "../providers";
import { claudeCodeStatus, connectClaudeCode, disconnectClaudeCode, parseClaudeCodeModels, readClaudeCodeConnection, writeContextWindows, writeStatusLine, type ClaudeCodeTarget, type ModelWindow } from "../claude-code";
import { exampleStatusLine, windowOf } from "../status-line";
import { UsageHistory } from "../usage";
import { RELEASES_PAGE, UpdateChecker } from "../update";
import { buildProviderList, readProviderList } from "../provider-list";
import { InspectorStore, type RequestDetail } from "../inspector";
import { redactChecks, runSetupCheck, setupReport, type ProviderState, type SetupInput } from "../setup-check";
import { chooseImageModel } from "../images";
import { chooseSearchModel, searchKind } from "../web-search";
import { Cooldowns } from "../cooldown";
import { findFreePort, parseGatewayPort, portIsFree } from "../port";
import { balanceSource, checkBalance } from "../balance";

const MAX_LOG_ENTRIES = 300;
const MAX_PROVIDER_LIST_BYTES = 2 * 1024 * 1024;
const CONFIG_DOCS = "https://claude.com/docs/third-party/claude-desktop/in-app-configuration";
const CLAUDE_CODE_DOCS = "https://code.claude.com/docs/en/llm-gateway-protocol";

// Lets a development or screenshot run keep its data apart from the installed app's.
const dataOverride = process.env.MODEL_BRIDGE_USER_DATA;
if (dataOverride) app.setPath("userData", dataOverride);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let gateway: GatewayHandle | null = null;
let activeProfiles: ResolvedProfile[] = [];
let settings: AppSettings = { ...DEFAULT_SETTINGS };
let logs: RequestLogEntry[] = [];
/** The contents of the latest requests while the inspector is on. Never written to disk. */
const inspector = new InspectorStore();
/** Totals per day and model. Unlike the request list above, these are kept between runs. */
const usage = new UsageHistory(join(app.getPath("userData"), "usage.json"));
/** Models set aside after failing. Kept while the app runs, also when the gateway is stopped and started. */
const cooldowns = new Cooldowns(() => mainWindow?.webContents.send("set-aside", cooldowns.list()));
/** Looks for a newer release at start and once a day while the setting is on. A test run points it at its own server. */
const updates = new UpdateChecker({
  currentVersion: APP_VERSION,
  enabled: () => settings.checkForUpdates,
  onChange: (status) => mainWindow?.webContents.send("update:status", status),
  ...(process.env.MODEL_BRIDGE_UPDATE_URL ? { url: process.env.MODEL_BRIDGE_UPDATE_URL } : {})
});
let gatewayError = "";
/** The gateway could not start because another program listens on its port. */
let gatewayPortInUse = false;
let isQuitting = false;
let icon: NativeImage | null = null;
/** Settles when the changes asked for so far are done. */
let lastChange: Promise<unknown> = Promise.resolve();

if (process.platform === "win32") app.setAppUserModelId("com.desktopmodelbridge.app");

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", showWindow);
  app.on("before-quit", () => { isQuitting = true; usage.flush(); });
  app.on("window-all-closed", () => {
    void stopActiveGateway().finally(() => { if (process.platform !== "darwin") app.quit(); });
  });
  void app.whenReady().then(boot);
}

async function boot(): Promise<void> {
  settings = await readSettings();
  registerIpc();
  createTray();
  const startedAtLogin = process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin;
  createWindow(!process.argv.includes("--hidden") && !startedAtLogin);
  try { await applyLoginItem(); } catch (error) { console.error("Could not update the sign-in launch setting:", error); }
  app.on("activate", showWindow);
  updates.start();
  // An app that is newer than the connection may have windows to write that the older one did not.
  void inTurn(syncContextWindows);
  if (!settings.autoStartGateway) return;
  try { if (listCandidates(await resolveEnabledProfiles()).length) await startGatewayNow(); }
  catch (error) { gatewayError = messageOf(error); pushStatus(); }
}

function assertTrusted(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("Untrusted application request.");
}

function appIcon(): NativeImage {
  icon ??= nativeImage.createFromPath(join(__dirname, "..", "icon.png"));
  return icon;
}

function createWindow(show: boolean): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1040,
    minHeight: 700,
    backgroundColor: "#050507",
    title: "Model Bridge",
    icon: appIcon(),
    frame: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  void mainWindow.loadFile(join(__dirname, "..", "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => { if (show) mainWindow?.show(); });
  // With the gateway running, closing the window keeps the app in the tray so Claude Desktop stays connected.
  mainWindow.on("close", (event) => {
    if (isQuitting || !settings.minimizeToTray || !gateway || !tray) return;
    event.preventDefault();
    mainWindow?.hide();
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

function showWindow(): void {
  if (!mainWindow) { createWindow(true); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray(): void {
  const image = appIcon();
  if (image.isEmpty()) return;
  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.on("click", showWindow);
  refreshTray();
}

function refreshTray(): void {
  if (!tray) return;
  tray.setToolTip(gateway ? `Model Bridge · gateway on 127.0.0.1:${settings.gatewayPort}` : "Model Bridge · gateway stopped");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Model Bridge", click: showWindow },
    { label: gateway ? "Stop gateway" : "Start gateway", click: () => { void (gateway ? stopActiveGateway() : startGatewayNow()).catch(() => undefined); } },
    { type: "separator" },
    { label: "Quit", click: () => { isQuitting = true; app.quit(); } }
  ]));
}

function pushStatus(): void {
  refreshTray();
  mainWindow?.webContents.send("gateway:status", { isRunning: gateway !== null, error: gatewayError });
}

function pushLog(logged: RequestLogEntry, detail?: RequestDetail): void {
  let entry = logged;
  // The inspector may have been switched off while the request was running.
  if (detail && settings.inspectRequests) { inspector.add(entry.id, detail); entry = { ...entry, hasDetail: true }; }
  logs.unshift(entry);
  if (logs.length > MAX_LOG_ENTRIES) logs.length = MAX_LOG_ENTRIES;
  usage.record(entry);
  mainWindow?.webContents.send("log:entry", entry);
}

async function applyLoginItem(): Promise<void> {
  if (!app.isPackaged) return;
  if (process.platform === "linux") {
    await applyLinuxAutostart(settings.launchAtLogin);
    return;
  }
  if (process.platform === "darwin") app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin });
  else if (process.platform === "win32") app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, args: ["--hidden"] });
}

async function applyLinuxAutostart(enabled: boolean): Promise<void> {
  const configHome = process.env.XDG_CONFIG_HOME?.trim();
  const baseDirectory = configHome && isAbsolute(configHome) ? configHome : join(app.getPath("home"), ".config");
  const autostartDirectory = join(baseDirectory, "autostart");
  const path = join(autostartDirectory, "model-bridge.desktop");
  if (!enabled) {
    await unlink(path).catch((error: unknown) => { if (!isErrno(error, "ENOENT")) throw error; });
    return;
  }

  await mkdir(autostartDirectory, { recursive: true });
  const executable = process.env.APPIMAGE?.trim() || app.getPath("exe");
  const contents = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Model Bridge",
    `Exec=${quoteDesktopExecArgument(executable)} --hidden`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    ""
  ].join("\n");
  const temporaryPath = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temporaryPath, contents, { encoding: "utf8", mode: 0o600 });
    await chmod(temporaryPath, 0o600);
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

function quoteDesktopExecArgument(value: string): string {
  return `"${value.replace(/([\\"`$])/g, "\\$1")}"`;
}

/** The address Claude Desktop and Claude Code send their requests to. */
function gatewayAddress(port = settings.gatewayPort): string { return `http://127.0.0.1:${port}`; }

async function launchGateway(port: number): Promise<GatewayHandle> {
  return startGateway({ port, gatewayToken: await getLocalGatewayState(), profiles: () => activeProfiles, inspect: () => settings.inspectRequests, imageModel: () => settings.imageModel, searchModel: () => settings.searchModel, cooldowns: () => settings.setAsideFailingModels ? cooldowns : undefined, session: (id) => usage.session(id), onLog: pushLog });
}

async function startGatewayNow(): Promise<void> {
  if (gateway) return;
  const port = settings.gatewayPort;
  try {
    activeProfiles = await resolveEnabledProfiles();
    gateway = await launchGateway(port);
    gatewayError = "";
    gatewayPortInUse = false;
  } catch (error) {
    gatewayPortInUse = isErrno(error, "EADDRINUSE");
    if (gatewayPortInUse) {
      const free = await findFreePort(port);
      gatewayError = `Port ${port} is already in use by another program. Choose another port in Settings${free ? `, such as ${free}` : ""}.`;
    } else gatewayError = messageOf(error);
    throw new Error(gatewayError);
  } finally { pushStatus(); }
}

/**
 * Moves the gateway to `port`. A running gateway is started on the new port before the old one closes, so a taken port changes nothing.
 * Claude Code's settings follow when they pointed at the old address; Claude Desktop's imported file cannot be changed from here.
 */
async function changeGatewayPort(value: unknown): Promise<{ port: number; changed: boolean; running: boolean; claudeCode: "moved" | "not-connected" | { error: string } }> {
  const port = parseGatewayPort(value);
  const previous = settings.gatewayPort;
  if (port === previous) return { port, changed: false, running: gateway !== null, claudeCode: "not-connected" };
  const taken = async () => { const free = await findFreePort(port); return new Error(`Port ${port} is already in use by another program. Choose another port${free ? `, such as ${free}` : ""}.`); };
  const oldTarget = claudeCodeTarget();
  const wasConnected = (await claudeCodeStatus(oldTarget)).connected;
  // A gateway that could not start is started on the new port; one the user stopped stays stopped.
  const blocked = !gateway && gatewayError !== "";
  let next: GatewayHandle | undefined;
  if (gateway) {
    try { next = await launchGateway(port); }
    catch (error) { throw isErrno(error, "EADDRINUSE") ? await taken() : error; }
  } else if (!(await portIsFree(port))) throw await taken();
  try { settings = await writeGatewayPort(settings, port); }
  catch (error) { await next?.close().catch(() => undefined); throw error; }
  if (next && gateway) { const old = gateway; gateway = next; await old.close().catch(() => undefined); }
  if (blocked) await startGatewayNow().catch(() => undefined);
  let claudeCode: "moved" | "not-connected" | { error: string } = "not-connected";
  if (wasConnected) {
    try { await configureClaudeCode(oldTarget.baseUrl); claudeCode = "moved"; }
    catch (error) { claudeCode = { error: messageOf(error) }; }
  }
  pushStatus();
  return { port, changed: true, running: gateway !== null, claudeCode };
}

async function stopActiveGateway(): Promise<void> {
  if (!gateway) return;
  const handle = gateway;
  gateway = null;
  await handle.close().catch(() => undefined);
  pushStatus();
}

/** Runs a change to the saved providers, the app's settings or Claude Code's after the one before it, so none starts from what another is about to replace. */
function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const done = lastChange.then(change);
  lastChange = done.catch(() => undefined);
  return done;
}

/** The running gateway reads this list on every request, so edits apply without a restart. */
async function syncProfiles(): Promise<void> {
  if (gateway) activeProfiles = await resolveEnabledProfiles();
}

/** Keeps the context windows in Claude Code's settings the same as the models' while it is connected. When that file cannot be written, what was saved in the app stands. */
async function syncContextWindows(): Promise<void> {
  const before = settings.claudeCodeWindows ?? {};
  try {
    const written = await writeContextWindows(claudeCodeTarget(), await modelWindows(), before);
    if (written && JSON.stringify(written) !== JSON.stringify(before)) settings = await writeClaudeCodeWindows(settings, written);
  } catch (error) { console.error("Could not write the context windows to Claude Code's settings:", error); }
}

async function publicProfiles() { return (await readStore()).profiles.map(publicProfile); }

/** Providers whose models a client can use: switched on and, when the provider needs a key, with one saved. */
async function usableProfiles() {
  return (await readStore()).profiles.filter((profile) => profile.enabled && (profile.auth === "none" || Boolean(profile.secretCiphertext)));
}

async function usableModels() { return listCandidates((await usableProfiles()).map((profile) => ({ profile }))); }

async function modelWindows(): Promise<ModelWindow[]> {
  return (await usableModels()).map((model) => { const window = windowOf(model); return { alias: model.route.desktopModelId, ...(window !== undefined ? { window } : {}) }; });
}

async function buildDesktopConfig(): Promise<Record<string, unknown>> {
  const routes = (await usableProfiles()).flatMap((profile) => profile.models.filter((model) => model.enabled).map((model) => ({ profileId: profile.id, model })));
  if (!routes.length) throw new Error("Enable at least one model route before exporting.");
  const config: Record<string, unknown> = {
    inferenceProvider: "gateway",
    inferenceCredentialKind: "static",
    inferenceGatewayBaseUrl: gatewayAddress(),
    inferenceGatewayApiKey: await getLocalGatewayState(),
    inferenceGatewayAuthScheme: "bearer",
    modelDiscoveryEnabled: settings.liveDiscovery
  };
  // Claude Desktop validates route IDs before applying behavesAs, so export a stable Claude-shaped ID and route it back to the internal alias.
  if (!settings.liveDiscovery) config.inferenceModels = routes.map(({ profileId, model }) => ({
    name: desktopGatewayModelId(profileId, model),
    labelOverride: model.displayName || model.desktopModelId,
    behavesAs: model.behavesAs,
    ...(model.supports1m ? { supports1m: true } : {}),
    ...(model.maxEffort ? { maxEffort: model.maxEffort } : {})
  }));
  if (settings.disableToolSearch) config.toolSearchEnabled = false;
  if (settings.disableAutoModeChecks) config.inferenceGatewayAutoModeServerChecks = false;
  return config;
}

function registerIpc(): void {
  const handleInTurn = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]) => ipcMain.handle(channel, (event, ...args) => inTurn(async () => listener(event, ...args)));

  ipcMain.handle("app:state", async (event) => {
    assertTrusted(event);
    return {
      profiles: await publicProfiles(),
      isRunning: gateway !== null,
      gatewayError,
      port: settings.gatewayPort,
      keyStorageAvailable: secureStorageAvailable(),
      settings,
      setAside: cooldowns.list(),
      version: APP_VERSION,
      launchAtLoginAvailable: app.isPackaged
    };
  });

  ipcMain.handle("app:presets", (event) => {
    assertTrusted(event);
    return PROVIDERS;
  });

  ipcMain.handle("provider:discover", async (event, input: unknown) => {
    assertTrusted(event);
    if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("Provider discovery options are invalid.");
    const data = input as Record<string, unknown>;
    if (data.apiFormat !== "anthropic" && data.apiFormat !== "openai" && data.apiFormat !== "responses" && data.apiFormat !== "google") throw new Error("Select a provider API format first.");
    if (data.auth !== "bearer" && data.auth !== "x-api-key" && data.auth !== "google-api-key" && data.auth !== "none") throw new Error("Select a supported authentication method.");
    if (typeof data.upstreamBaseUrl !== "string" || !data.upstreamBaseUrl.trim()) throw new Error("Enter the provider API URL first.");
    let secret = typeof data.secret === "string" ? data.secret.trim() : "";
    if (!secret && data.auth !== "none" && typeof data.profileId === "string") secret = (await getProfileWithSecret(data.profileId)).secret ?? "";
    if (data.auth !== "none" && !secret) throw new Error("Enter or save the provider API key before discovering models.");
    return discoverProviderModels({ apiFormat: data.apiFormat, auth: data.auth, upstreamBaseUrl: data.upstreamBaseUrl, ...(secret ? { secret } : {}) });
  });

  ipcMain.handle("provider:balance", async (event, profileId: unknown) => {
    assertTrusted(event);
    if (typeof profileId !== "string") throw new Error("Choose a provider first.");
    const { profile, secret } = await getProfileWithSecret(profileId);
    const source = balanceSource(profile.providerId, profile.upstreamBaseUrl);
    if (!source) throw new Error("Model Bridge cannot check this provider's balance.");
    return checkBalance({ source, upstreamBaseUrl: profile.upstreamBaseUrl, secret: secret ?? "" });
  });

  ipcMain.handle("route:test", async (event, profileId: string, alias: string) => {
    assertTrusted(event);
    const resolved = await getProfileWithSecret(profileId);
    const route = resolved.profile.models.find((model) => model.desktopModelId === alias);
    if (!route) throw new Error("Save the profile before testing this route.");
    return probeRoute({ resolved, route });
  });

  handleInTurn("profile:save", async (event, payload: unknown) => {
    assertTrusted(event);
    const profile = await saveProfile(payload);
    // A provider that was changed gets tried first again.
    cooldowns.clearProfile(profile.id);
    await syncProfiles();
    await syncContextWindows();
    return { profile, profiles: await publicProfiles() };
  });

  handleInTurn("profile:toggle", async (event, id: string, enabled: boolean) => {
    assertTrusted(event);
    await setProfileEnabled(id, enabled === true);
    cooldowns.clearProfile(id);
    await syncProfiles();
    await syncContextWindows();
    return publicProfiles();
  });

  handleInTurn("profile:delete", async (event, id: string) => {
    assertTrusted(event);
    await deleteProfile(id);
    cooldowns.clearProfile(id);
    await syncProfiles();
    await syncContextWindows();
    return publicProfiles();
  });

  ipcMain.handle("gateway:start", async (event) => {
    assertTrusted(event);
    await startGatewayNow();
    return true;
  });

  ipcMain.handle("gateway:stop", async (event) => {
    assertTrusted(event);
    await stopActiveGateway();
    return true;
  });

  handleInTurn("gateway:set-port", async (event, port: unknown) => {
    assertTrusted(event);
    return changeGatewayPort(port);
  });

  ipcMain.handle("config:export", async (event) => {
    assertTrusted(event);
    const config = await buildDesktopConfig();
    const owner = mainWindow;
    if (!owner) throw new Error("The application window is not available.");
    const result = await dialog.showSaveDialog(owner, {
      title: "Export Claude Desktop configuration",
      defaultPath: "claude-desktop-model-bridge.json",
      filters: [{ name: "JSON configuration", extensions: ["json"] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await writeFile(result.filePath, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    if (process.platform !== "win32") await chmod(result.filePath, 0o600);
    const models = Array.isArray(config.inferenceModels) ? config.inferenceModels.length : listCandidates(await resolveEnabledProfiles()).length;
    return { canceled: false, filePath: result.filePath, models };
  });

  ipcMain.handle("providers:export", async (event) => {
    assertTrusted(event);
    const { file, headersLeftOut } = buildProviderList((await readStore()).profiles, new Date());
    if (!file.providers.length) throw new Error("Add a provider before exporting the list.");
    const owner = mainWindow;
    if (!owner) throw new Error("The application window is not available.");
    const result = await dialog.showSaveDialog(owner, {
      title: "Export provider list",
      defaultPath: `model-bridge-providers-${file.exportedAt.slice(0, 10)}.json`,
      filters: [{ name: "Model Bridge provider list", extensions: ["json"] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await writeFile(result.filePath, `${JSON.stringify(file, null, 2)}\n`, "utf8");
    return { canceled: false, filePath: result.filePath, providers: file.providers.length, models: file.providers.reduce((sum, provider) => sum + provider.models.length, 0), headersLeftOut };
  });

  ipcMain.handle("providers:import", async (event) => {
    assertTrusted(event);
    const owner = mainWindow;
    if (!owner) throw new Error("The application window is not available.");
    const picked = await dialog.showOpenDialog(owner, { title: "Import provider list", properties: ["openFile"], filters: [{ name: "Model Bridge provider list", extensions: ["json"] }] });
    const filePath = picked.filePaths[0];
    if (picked.canceled || !filePath) return { canceled: true };
    if ((await stat(filePath)).size > MAX_PROVIDER_LIST_BYTES) throw new Error("This file is too large to be a provider list.");
    const incoming = readProviderList(await readFile(filePath, "utf8"));
    // The file may come from someone else, so the addresses it adds are shown before anything is saved.
    const { plan, saved } = await importProviders(incoming, async (planned) => {
      const models = [...planned.added, ...planned.extended].reduce((sum, item) => sum + item.models, 0);
      const what = [planned.added.length ? plural(planned.added.length, "provider") : "", models ? plural(models, "model") : ""].filter(Boolean).join(" and ");
      const lines = [
        ...planned.added.map((item) => `${item.label} — ${item.upstreamBaseUrl} (${plural(item.models, "model")}${item.needsKey ? ", needs an API key" : ""})`),
        ...planned.extended.map((item) => `${item.label}: ${plural(item.models, "model")} added to the provider you already have`)
      ];
      const shown = lines.length > 12 ? [...lines.slice(0, 12), `…and ${lines.length - 12} more`] : lines;
      const choice = await dialog.showMessageBox(owner, {
        type: "question", title: "Import provider list", buttons: ["Import", "Cancel"], defaultId: 0, cancelId: 1, noLink: true,
        message: `Add ${what} to Model Bridge?`,
        detail: `${basename(filePath)}\n\n${shown.join("\n")}\n\n${planned.skipped.length ? `${plural(planned.skipped.length, "model")} will be left out: the alias is already in use, or the provider is full.\n\n` : ""}Requests for these models, and any API key you enter for them, are sent to the addresses above. Import only a file you trust. Nothing you already have is changed.`
      });
      return choice.response === 0;
    });
    const nothingNew = !plan.added.length && !plan.extended.length;
    if (!saved && !nothingNew) return { canceled: true };
    if (saved) { await syncProfiles(); await inTurn(syncContextWindows); }
    return {
      canceled: false, providers: plan.added.length, models: [...plan.added, ...plan.extended].reduce((sum, item) => sum + item.models, 0),
      needKey: plan.added.filter((item) => item.needsKey).length, skipped: plan.skipped, profiles: await publicProfiles()
    };
  });

  handleInTurn("claude-code:configure", async (event) => {
    assertTrusted(event);
    return configureClaudeCode();
  });

  ipcMain.handle("claude-code:status", async (event) => {
    assertTrusted(event);
    const target = claudeCodeTarget();
    return { ...await claudeCodeStatus(target, await modelWindows(), settings.claudeCodeWindows), settingsPath: target.settingsPath, statusLineExample: await statusLineExample() };
  });

  handleInTurn("claude-code:disconnect", async (event) => {
    assertTrusted(event);
    const target = claudeCodeTarget();
    const result = await disconnectClaudeCode({ ...target, aliases: await modelBridgeAliases(settings.claudeCodeModels), ownStatusLine: settings.ownStatusLine, written: settings.claudeCodeWindows ?? {} });
    // It is back in the file, or the user has set another one since.
    if (result.changed && settings.ownStatusLine !== undefined) settings = await writeStatusLineChoice(settings, settings.claudeCodeStatusLine, undefined);
    if (result.changed && settings.claudeCodeWindows) settings = await writeClaudeCodeWindows(settings, {});
    return { ...result, settings, settingsPath: target.settingsPath };
  });

  handleInTurn("claude-code:status-line", async (event, on: unknown) => {
    assertTrusted(event);
    if (typeof on !== "boolean") throw new Error("The status line choice is invalid.");
    return switchStatusLine(on);
  });

  // A choice that is already saved may name a model renamed since, so it is accepted again unchanged.
  handleInTurn("claude-code:models", async (event, choices: unknown) => {
    assertTrusted(event);
    const previous = settings.claudeCodeModels;
    const models = parseClaudeCodeModels(choices, await modelBridgeAliases(previous));
    settings = await writeClaudeCodeModels(settings, models);
    const target = claudeCodeTarget();
    const { connected } = await claudeCodeStatus(target);
    // The file already holds the gateway token, so writing it again saves no copy.
    if (connected) await connectClaudeCode({ ...target, token: await getLocalGatewayState(), models, aliases: await modelBridgeAliases(previous, models) });
    return { settings, written: connected };
  });

  handleInTurn("images:model", async (event, alias: unknown) => {
    assertTrusted(event);
    const routes = (await readStore()).profiles.flatMap((profile) => profile.models);
    settings = await writeImageModel(settings, chooseImageModel(alias, routes));
    return settings;
  });

  handleInTurn("search:model", async (event, alias: unknown) => {
    assertTrusted(event);
    settings = await writeSearchModel(settings, chooseSearchModel(alias, (await readStore()).profiles));
    return settings;
  });

  // Use again: the model is tried first, with its retries, at once.
  ipcMain.handle("set-aside:clear", (event, profileId: unknown, alias: unknown) => {
    assertTrusted(event);
    if (typeof profileId !== "string" || typeof alias !== "string") throw new Error("The model to use again is invalid.");
    cooldowns.clear(profileId, alias);
    return cooldowns.list();
  });

  ipcMain.handle("setup:check", async (event) => { assertTrusted(event); return checkSetup(); });

  ipcMain.handle("log:list", (event) => { assertTrusted(event); return logs; });
  ipcMain.handle("log:clear", (event) => { assertTrusted(event); logs = []; inspector.clear(); return true; });
  ipcMain.handle("log:detail", (event, id: unknown) => { assertTrusted(event); return typeof id === "string" ? inspector.get(id) ?? null : null; });
  ipcMain.handle("usage:list", (event) => { assertTrusted(event); return usage.rows(); });
  ipcMain.handle("usage:clear", (event) => { assertTrusted(event); usage.clear(); return true; });

  handleInTurn("settings:update", async (event, patch: unknown) => {
    assertTrusted(event);
    const checkedBefore = settings.checkForUpdates;
    settings = await writeSettings(settings, patch);
    await applyLoginItem();
    if (!checkedBefore && settings.checkForUpdates) void updates.check();
    // Switching the inspector off deletes every request's contents kept so far.
    if (!settings.inspectRequests) { inspector.clear(); logs = logs.map(({ hasDetail: _, ...entry }) => entry); }
    if (!settings.setAsideFailingModels) cooldowns.clearAll();
    return settings;
  });

  ipcMain.handle("update:status", (event) => { assertTrusted(event); return updates.current(); });
  ipcMain.handle("update:check", (event) => { assertTrusted(event); return updates.check(); });
  ipcMain.handle("update:open-release", async (event) => {
    assertTrusted(event);
    await shell.openExternal(updates.current().releaseUrl ?? RELEASES_PAGE);
  });

  ipcMain.handle("app:open-docs", async (event) => {
    assertTrusted(event);
    await shell.openExternal(CONFIG_DOCS);
  });

  ipcMain.handle("app:open-claude-code-docs", async (event) => {
    assertTrusted(event);
    await shell.openExternal(CLAUDE_CODE_DOCS);
  });

  ipcMain.handle("window:minimize", (event) => { assertTrusted(event); mainWindow?.minimize(); });
  ipcMain.handle("window:toggle-maximize", (event) => { assertTrusted(event); if (mainWindow?.isMaximized()) mainWindow.unmaximize(); else mainWindow?.maximize(); });
  ipcMain.handle("window:close", (event) => { assertTrusted(event); mainWindow?.close(); });
}

/** `previousBaseUrl`: the gateway's address before its port changed, so a file that points there is not copied. */
async function configureClaudeCode(previousBaseUrl?: string): Promise<{ settingsPath: string; models: number; settings: AppSettings; backupPath?: string }> {
  const routes = (await usableProfiles()).flatMap((profile) => profile.models.filter((model) => model.enabled));
  if (!routes.length) throw new Error("Enable at least one model route before connecting Claude Code.");

  const target = claudeCodeTarget();
  const models = settings.claudeCodeModels;
  const before = await claudeCodeStatus({ ...target, baseUrl: previousBaseUrl ?? target.baseUrl });
  // In a file that is already connected, a status line other than Model Bridge's was set since, so it stays.
  const statusLine = settings.claudeCodeStatusLine && !before.connected;
  if (statusLine && !before.statusLine) settings = await writeStatusLineChoice(settings, true, before.ownStatusLine);
  const { written, ...result } = await connectClaudeCode({ ...target, token: await getLocalGatewayState(), models, aliases: await modelBridgeAliases(models), statusLine, windows: await modelWindows(), written: settings.claudeCodeWindows ?? {}, ...(previousBaseUrl ? { previousBaseUrl } : {}) });
  if (written) settings = await writeClaudeCodeWindows(settings, written);
  return { settingsPath: target.settingsPath, models: routes.length, settings, ...result };
}

/** Puts Model Bridge's status line in Claude Code's settings or takes it out. While Claude Code is not connected the choice is only saved, and connecting writes it. */
async function switchStatusLine(on: boolean): Promise<{ settings: AppSettings; written: boolean; ownIsBack: boolean }> {
  const target = claudeCodeTarget();
  const { connected, statusLine, ownStatusLine } = await claudeCodeStatus(target);
  if (on) {
    const write = connected && !statusLine;
    // The user's own one is saved before the file changes, so it is never lost.
    settings = await writeStatusLineChoice(settings, true, write ? ownStatusLine : settings.ownStatusLine);
    if (write) await writeStatusLine(target, true);
    return { settings, written: connected, ownIsBack: false };
  }
  const kept = settings.ownStatusLine;
  if (statusLine) await writeStatusLine(target, false, kept);
  settings = await writeStatusLineChoice(settings, false, undefined);
  return { settings, written: statusLine === true, ownIsBack: statusLine === true && kept !== undefined };
}

/** The status line with made-up numbers for the model new sessions start on, or else for the first one clients can use. */
async function statusLineExample(): Promise<string | undefined> {
  const models = await usableModels();
  const example = models.find(({ route }) => route.desktopModelId === settings.claudeCodeModels.main) ?? models[0];
  return example && exampleStatusLine(example);
}

/** Values Model Bridge may have written for a Claude Code job: every saved alias and every chosen one. */
async function modelBridgeAliases(...choices: ClaudeCodeModels[]): Promise<string[]> {
  const saved = (await readStore()).profiles.flatMap((profile) => profile.models.map((model) => model.desktopModelId));
  const chosen = choices.flatMap((models) => Object.values(models).filter((value): value is string => typeof value === "string"));
  return [...new Set([...saved, ...chosen])];
}

function claudeCodeTarget(): ClaudeCodeTarget {
  const configDir = process.env.CLAUDE_CONFIG_DIR?.trim();
  const root = configDir && isAbsolute(configDir) ? configDir : join(app.getPath("home"), ".claude");
  return { settingsPath: join(root, "settings.json"), baseUrl: gatewayAddress() };
}

/** Says what is ready and what is not. Provider keys, the gateway key and the home folder are taken out of every line. */
async function checkSetup() {
  const secrets: string[] = [];
  const providers: ProviderState[] = [];
  for (const stored of (await readStore()).profiles) {
    let key: ProviderState["key"] = "not-needed";
    if (stored.auth !== "none" && !stored.secretCiphertext) key = "missing";
    else if (stored.auth !== "none") {
      try { const { secret } = await getProfileWithSecret(stored.id); if (secret) secrets.push(secret); key = "saved"; }
      catch { key = "unreadable"; }
    }
    providers.push({ id: stored.id, label: stored.label, enabled: stored.enabled, key, models: stored.models, apiFormat: stored.apiFormat, canSearch: searchKind(stored) !== undefined });
  }
  const token = await savedGatewayToken().catch(() => undefined);
  if (token) secrets.push(token);
  const target = claudeCodeTarget();
  const input: SetupInput = {
    port: settings.gatewayPort,
    gateway: { running: gateway !== null, error: gatewayError, portInUse: gatewayPortInUse, health: await probeHealth() },
    keyStorage: { available: secureStorageAvailable(), message: secureStorageUnavailableMessage() },
    providers,
    claudeCodeModels: settings.claudeCodeModels,
    claudeCodeSettingsPath: target.settingsPath,
    claudeCode: await readClaudeCodeConnection(target, token),
    imageModel: settings.imageModel,
    searchModel: settings.searchModel,
    setAside: cooldowns.list(),
    logs
  };
  const result = runSetupCheck(input);
  const redacted = { overall: result.overall, checks: redactChecks(result.checks, { secrets, home: app.getPath("home") }) };
  return { ...redacted, report: setupReport(redacted, { version: APP_VERSION, platform: `${process.platform} ${process.arch}`, time: new Date() }) };
}

/** Asks whatever listens on the gateway's port for its health, as a client would. */
async function probeHealth(): Promise<SetupInput["gateway"]["health"]> {
  try {
    const response = await fetch(`${gatewayAddress()}/health`, { signal: AbortSignal.timeout(2000) });
    const body: unknown = await response.json().catch(() => undefined);
    if (response.ok && typeof body === "object" && body !== null && "status" in body && body.status === "ok") {
      return { ok: true, models: "models" in body && typeof body.models === "number" ? body.models : 0 };
    }
    return { ok: false, error: `it answered with HTTP ${response.status}.` };
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") return { ok: false, error: "no answer within 2 seconds." };
    const code = error instanceof Error && error.cause instanceof Error && "code" in error.cause ? String(error.cause.code) : "";
    return { ok: false, error: code === "ECONNREFUSED" ? "nothing listens on the port." : messageOf(error) };
  }
}

/** The saved gateway key, or undefined when none has been made yet. */
async function savedGatewayToken(): Promise<string | undefined> {
  if (!secureStorageAvailable()) throw new Error(secureStorageUnavailableMessage());
  try {
    const parsed: unknown = JSON.parse(await readFile(join(app.getPath("userData"), "gateway-state.json"), "utf8"));
    if (typeof parsed === "object" && parsed !== null && "encryptedToken" in parsed && typeof parsed.encryptedToken === "string") {
      return safeStorage.decryptString(Buffer.from(parsed.encryptedToken, "base64"));
    }
  } catch (error) {
    if (!isErrno(error, "ENOENT")) throw error;
  }
  return undefined;
}

async function getLocalGatewayState(): Promise<string> {
  const saved = await savedGatewayToken();
  if (saved) return saved;
  const path = join(app.getPath("userData"), "gateway-state.json");
  const token = randomBytes(32).toString("base64url");
  const encryptedToken = safeStorage.encryptString(token).toString("base64");
  await writeFile(path, `${JSON.stringify({ encryptedToken })}\n`, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") await chmod(path, 0o600);
  return token;
}

function plural(count: number, word: string): string { return `${count} ${word}${count === 1 ? "" : "s"}`; }
function messageOf(error: unknown): string { return error instanceof Error ? error.message : "The local gateway could not be started."; }
function isErrno(error: unknown, code: string): boolean { return typeof error === "object" && error !== null && "code" in error && (error as NodeJS.ErrnoException).code === code; }
