// Tells the user when a newer release exists. It only reports one: nothing is downloaded or installed.
// Imports nothing from Electron, so the smoke check can run it.

/** Where every release is listed. An update link never leads anywhere else. */
export const RELEASES_PAGE = "https://github.com/vahapogut/claude-add-model/releases";
const LATEST_RELEASE_API = "https://api.github.com/repos/vahapogut/claude-add-model/releases/latest";
const DAY_MS = 24 * 60 * 60 * 1000;

export interface UpdateStatus {
  currentVersion: string;
  /** True when the latest release is newer than this build. */
  available: boolean;
  latestVersion?: string;
  /** Page of the latest release, always under RELEASES_PAGE. */
  releaseUrl?: string;
  /** When the last check finished. */
  checkedAt?: string;
  /** Why the last check failed. Absent after a check that worked. */
  error?: string;
}

export interface UpdateCheckOptions {
  currentVersion: string;
  /** Where to ask. Tests point this at a local server. */
  url?: string;
  timeoutMs?: number;
}

export interface UpdateCheckerOptions extends UpdateCheckOptions {
  /** Whether automatic checks are on. Read before every automatic check. */
  enabled: () => boolean;
  onChange?: (status: UpdateStatus) => void;
  intervalMs?: number;
}

type Version = { numbers: [number, number, number]; pre: string[] };

function parseVersion(text: string): Version {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim());
  if (!match) throw new Error(`"${text}" is not a version.`);
  return { numbers: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4]?.split(".") ?? [] };
}

/** Negative when `a` is older than `b`, zero for the same release. Follows semantic versioning; a leading "v" and build metadata are ignored. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a), right = parseVersion(b);
  for (const i of [0, 1, 2] as const) if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] - right.numbers[i];
  // A pre-release comes before the release it leads to.
  if (!left.pre.length || !right.pre.length) return right.pre.length - left.pre.length;
  for (let i = 0; i < Math.min(left.pre.length, right.pre.length); i++) {
    const x = left.pre[i] ?? "", y = right.pre[i] ?? "";
    if (x === y) continue;
    const xIsNumber = /^\d+$/.test(x), yIsNumber = /^\d+$/.test(y);
    if (xIsNumber && yIsNumber) return Number(x) - Number(y);
    if (xIsNumber !== yIsNumber) return xIsNumber ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return left.pre.length - right.pre.length;
}

/** Only the project's own release pages are ever opened. Any other link in the answer is replaced by the list of releases. */
function releasePage(value: unknown): string {
  try {
    const href = typeof value === "string" ? new URL(value).href : "";
    if (href.startsWith(`${RELEASES_PAGE}/`)) return href;
  } catch { /* not a URL */ }
  return RELEASES_PAGE;
}

const timedOut = (error: unknown): boolean => typeof error === "object" && error !== null && (error as { name?: unknown }).name === "TimeoutError";

async function latestRelease(url: string, timeoutMs: number): Promise<{ version: string; url: string }> {
  // The request names the app and nothing else: no version, no identifier.
  const response = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "Model-Bridge" }, signal: AbortSignal.timeout(timeoutMs) })
    .catch((error: unknown) => { throw new Error(timedOut(error) ? "GitHub did not answer in time." : "GitHub could not be reached."); });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404) throw new Error("No release has been published yet.");
    if (response.status === 403 || response.status === 429) throw new Error("GitHub is limiting requests from this network. Try again later.");
    throw new Error(`GitHub answered with status ${response.status}.`);
  }
  try {
    const body = await response.json() as { tag_name?: unknown; html_url?: unknown } | null;
    const version = typeof body?.tag_name === "string" ? body.tag_name.trim().replace(/^v/, "") : "";
    parseVersion(version);
    return { version, url: releasePage(body?.html_url) };
  } catch (error) {
    throw new Error(timedOut(error) ? "GitHub did not answer in time." : "GitHub's answer could not be read.");
  }
}

/** Asks for the latest release. Never rejects: a failure comes back as `error`. */
export async function checkForUpdate(options: UpdateCheckOptions): Promise<UpdateStatus> {
  const { currentVersion } = options;
  try {
    const release = await latestRelease(options.url ?? LATEST_RELEASE_API, options.timeoutMs ?? 10_000);
    return { currentVersion, available: compareVersions(release.version, currentVersion) > 0, latestVersion: release.version, releaseUrl: release.url, checkedAt: new Date().toISOString() };
  } catch (error) {
    return { currentVersion, available: false, checkedAt: new Date().toISOString(), error: error instanceof Error ? error.message : "The check failed." };
  }
}

/** Checks at start and then once a day while automatic checks are on, and remembers the last result. */
export class UpdateChecker {
  private status: UpdateStatus;
  private pending: Promise<UpdateStatus> | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly options: UpdateCheckerOptions) {
    this.status = { currentVersion: options.currentVersion, available: false };
  }

  current(): UpdateStatus { return { ...this.status }; }

  /** Checks now and then once per interval, each time only if automatic checks are on. */
  start(): void {
    this.stop();
    const tick = (): void => { if (this.options.enabled()) void this.check(); };
    tick();
    this.timer = setInterval(tick, this.options.intervalMs ?? DAY_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Asks for the latest release, also when automatic checks are off. Calls made while one is running share its request. */
  check(): Promise<UpdateStatus> {
    this.pending ??= checkForUpdate(this.options).then((result) => {
      // One failed check does not take back a newer version that was already found.
      this.status = result.error !== undefined && this.status.available ? { ...this.status, ...result, available: true } : result;
      this.options.onChange?.(this.current());
      return this.current();
    }).finally(() => { this.pending = undefined; });
    return this.pending;
  }
}
