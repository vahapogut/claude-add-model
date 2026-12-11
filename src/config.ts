// Read from package.json (shipped next to dist/) so the version has a single source and cannot drift.
export const APP_VERSION: string = (require("../package.json") as { version: string }).version;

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
  model: string;
  provider: string;
  upstreamModel: string;
  format: ApiFormat;
  stream: boolean;
  status: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  attempts: number;
  fallbackFrom?: string;
  error?: string;
}

export interface AppSettings {
  autoStartGateway: boolean;
  minimizeToTray: boolean;
  launchAtLogin: boolean;
  disableAutoModeChecks: boolean;
  disableToolSearch: boolean;
  liveDiscovery: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoStartGateway: true,
  minimizeToTray: true,
  launchAtLogin: false,
  disableAutoModeChecks: true,
  disableToolSearch: true,
  liveDiscovery: false
};

export const DEFAULT_TIMEOUT_SEC = 600;
export const DEFAULT_MAX_RETRIES = 2;
