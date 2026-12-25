// Read from package.json (shipped next to dist/) so the version has a single source and cannot drift.
export const APP_VERSION: string = (require("../package.json") as { version: string }).version;

// Older Claude Code builds only accept discovered model IDs that begin with "claude" or "anthropic".
export const CLAUDE_CODE_MODEL_PREFIX = "claude-code/";

/** The sizes a model's context window can be set to, in tokens. */
export const CONTEXT_WINDOW_MIN = 1024;
export const CONTEXT_WINDOW_MAX = 10_000_000;

export type ApiFormat = "anthropic" | "openai" | "responses" | "google";
export type UpstreamAuth = "bearer" | "x-api-key" | "google-api-key" | "none";
export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelRoute {
  /** Gateway alias used by connected clients. Unique across every provider. */
  desktopModelId: string;
  upstreamModelId: string;
  behavesAs: string;
  enabled: boolean;
  /** Label shown in connected model pickers. */
  displayName?: string;
  supports1m?: boolean;
  maxEffort?: EffortLevel;
  /** Desktop aliases tried in order when this route keeps failing. */
  fallbacks?: string[];
  /** USD per million tokens. Used only for the cost estimate in Usage. */
  inputPrice?: number;
  outputPrice?: number;
  /** For input the provider read from its cache. The input price applies when this is not set. */
  cachedInputPrice?: number;
  /** The most output tokens the provider accepts for this model. A request that asks for more is lowered to it. */
  maxOutputTokens?: number;
  /** Tokens the model takes in one request, prompt and answer together. A prompt that leaves no room for an answer is refused before it is sent. */
  contextWindow?: number;
  /** Saved only when the model cannot read images: each image it is sent is then described by the model chosen in the settings, or left out with a note. */
  readsImages?: false;
}

export interface ProviderProfile {
  id: string;
  providerId: string;
  label: string;
  apiFormat: ApiFormat;
  models: ModelRoute[];
  upstreamBaseUrl: string;
  auth: UpstreamAuth;
  enabled: boolean;
  /** Extra request headers sent to the provider. */
  headers?: Record<string, string>;
  /** Seconds to wait for the provider's response headers. */
  timeoutSec?: number;
  /** Retries on network errors, 408, 429 and 5xx before falling back. */
  maxRetries?: number;
}

export interface ResolvedProfile {
  profile: ProviderProfile;
  secret?: string;
}

export interface RequestLogEntry {
  id: string;
  time: string;
  /** The alias that answered, or the ID the client asked for when no enabled model has it. */
  model: string;
  provider: string;
  upstreamModel: string;
  /** Absent when no model answered. */
  format?: ApiFormat;
  /** No enabled model has the ID the client asked for. */
  notRouted?: true;
  stream: boolean;
  status: number;
  durationMs: number;
  /** Input that was not read from the provider's cache. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Estimated USD. Absent when the model has no price or the request failed. */
  cost?: number;
  attempts: number;
  fallbackFrom?: string;
  error?: string;
  /** The request inspector kept this request's contents. They may have been dropped since for newer ones. */
  hasDetail?: true;
  /** The request carried the header Model Bridge adds to Claude Code's settings, so it came from Claude Code CLI or IDE. */
  client?: "claude-code";
  /** ID of the Claude Code session the request belongs to. */
  session?: string;
  /** This request asked the model that describes images to describe one for the model with this alias. */
  describedFor?: string;
  /** Images replaced by a description, because the model that answered cannot read images. */
  imagesDescribed?: number;
  /** Images replaced by a note saying why there is no description. */
  imagesLeftOut?: number;
  /** Aliases of models set aside after failing that were passed over for this request. */
  setAside?: string[];
  /** A web search Claude Code asked of the model with this alias: run by this entry's model, or answered with why none was done. */
  searchedFor?: string;
}

export interface AppSettings {
  autoStartGateway: boolean;
  minimizeToTray: boolean;
  launchAtLogin: boolean;
  disableAutoModeChecks: boolean;
  disableToolSearch: boolean;
  liveDiscovery: boolean;
  /** Ask GitHub for the latest release at start and once a day. */
  checkForUpdates: boolean;
  /** Keep the contents of the latest requests in memory for the Requests page. */
  inspectRequests: boolean;
  /** Try a model that keeps failing after its fallbacks for a while. */
  setAsideFailingModels: boolean;
  /** The port the gateway listens on, on 127.0.0.1. Saved only through `writeGatewayPort`, after `parseGatewayPort` checks it. */
  gatewayPort: number;
  claudeCodeModels: ClaudeCodeModels;
  /** Write Model Bridge's status line to Claude Code's settings when it is connected. */
  claudeCodeStatusLine: boolean;
  /** The user's own `statusLine` that Model Bridge's took the place of in Claude Code's settings. Put back when Model Bridge's is taken out. */
  ownStatusLine?: unknown;
  /** The context window Model Bridge wrote to Claude Code's settings for each model ID, to tell it from a size the user set there. */
  claudeCodeWindows?: Record<string, number>;
  /** Alias of the model that describes images for models that cannot read them. */
  imageModel?: string;
  /** Alias of the model that runs the web searches Claude Code asks for. */
  searchModel?: string;
}

/** Which of the user's models Claude Code uses for each job. Each value is a model's alias; a job left out is Claude Code's own choice. */
export interface ClaudeCodeModels {
  /** The model new sessions start on. */
  main?: string;
  subagents?: string;
  /** Use the subagent model for every subagent, also Explore, Plan and those that ask for a particular model. */
  allSubagents?: boolean;
  /** Background tasks and anything that asks for haiku. */
  haiku?: string;
  sonnet?: string;
  opus?: string;
  fable?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoStartGateway: true,
  minimizeToTray: true,
  launchAtLogin: false,
  disableAutoModeChecks: true,
  disableToolSearch: true,
  liveDiscovery: false,
  checkForUpdates: true,
  inspectRequests: false,
  setAsideFailingModels: true,
  gatewayPort: 4317,
  claudeCodeModels: {},
  claudeCodeStatusLine: false
};

export const DEFAULT_TIMEOUT_SEC = 600;
export const DEFAULT_MAX_RETRIES = 2;
