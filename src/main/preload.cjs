const { contextBridge, ipcRenderer } = require("electron");

const subscribe = (channel) => (listener) => {
  const handler = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

// Electron prefixes a rejected call with "Error invoking remote method …"; the window shows the message as is, so strip it.
const call = async (channel, ...args) => {
  try { return await ipcRenderer.invoke(channel, ...args); }
  catch (error) { throw new Error(String((error && error.message) || error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "")); }
};

contextBridge.exposeInMainWorld("modelBridge", {
  getState: () => call("app:state"),
  getPresets: () => call("app:presets"),
  discoverModels: (options) => call("provider:discover", options),
  testRoute: (profileId, alias) => call("route:test", profileId, alias),
  checkBalance: (profileId) => call("provider:balance", profileId),
  saveProfile: (profile) => call("profile:save", profile),
  toggleProfile: (id, enabled) => call("profile:toggle", id, enabled),
  deleteProfile: (id) => call("profile:delete", id),
  startGateway: () => call("gateway:start"),
  stopGateway: () => call("gateway:stop"),
  setGatewayPort: (port) => call("gateway:set-port", port),
  exportConfig: () => call("config:export"),
  exportProviders: () => call("providers:export"),
  importProviders: () => call("providers:import"),
  configureClaudeCode: () => call("claude-code:configure"),
  getClaudeCodeStatus: () => call("claude-code:status"),
  disconnectClaudeCode: () => call("claude-code:disconnect"),
  setClaudeCodeModels: (models) => call("claude-code:models", models),
  setClaudeCodeStatusLine: (on) => call("claude-code:status-line", on),
  runSetupCheck: () => call("setup:check"),
  setImageModel: (alias) => call("images:model", alias),
  setSearchModel: (alias) => call("search:model", alias),
  useModelAgain: (profileId, alias) => call("set-aside:clear", profileId, alias),
  listLog: () => call("log:list"),
  clearLog: () => call("log:clear"),
  getLogDetail: (id) => call("log:detail", id),
  listUsage: () => call("usage:list"),
  clearUsage: () => call("usage:clear"),
  updateSettings: (patch) => call("settings:update", patch),
  getUpdateStatus: () => call("update:status"),
  checkForUpdate: () => call("update:check"),
  openReleasePage: () => call("update:open-release"),
  openDocs: () => call("app:open-docs"),
  openClaudeCodeDocs: () => call("app:open-claude-code-docs"),
  minimize: () => call("window:minimize"),
  toggleMaximize: () => call("window:toggle-maximize"),
  close: () => call("window:close"),
  onLog: subscribe("log:entry"),
  onStatus: subscribe("gateway:status"),
  onUpdate: subscribe("update:status"),
  onSetAside: subscribe("set-aside")
});
