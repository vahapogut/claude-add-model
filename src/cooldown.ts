// Remembers which of the user's models failed a request even after its retries, so the gateway tries their fallbacks
// first for a while instead of waiting on a provider that is down. Imports nothing from Electron, so the smoke check can run it.

/** A model that failed: set aside until `until` (ms since 1970); after that it gets one attempt until it answers. */
export interface SetAside {
  profileId: string;
  alias: string;
  until: number;
  /** Failures in a row, each after the time before it ran out. */
  failures: number;
  /** Why its latest request failed, as the client was told. */
  error: string;
}

export const SET_ASIDE_FIRST_MS = 60_000;
export const SET_ASIDE_MAX_MS = 15 * 60_000;

export class Cooldowns {
  private readonly records = new Map<string, SetAside>();

  /** onChange runs after each change, so the app can show it; now is replaced in the smoke check. */
  constructor(private readonly onChange?: () => void, private readonly now: () => number = Date.now) {}

  /** While true, the model's fallbacks are tried before it. */
  isSetAside(profileId: string, alias: string): boolean {
    const record = this.records.get(key(profileId, alias));
    return record !== undefined && record.until > this.now();
  }

  /** True until the model answers again: it gets one attempt instead of its retries. */
  failedLast(profileId: string, alias: string): boolean { return this.records.has(key(profileId, alias)); }

  /**
   * Sets the model aside for 1 minute, twice as long as last time when it fails again after the time ran out, up to 15 minutes.
   * Requests that were already running when it was set aside may fail too; they do not make the time longer.
   */
  failed(profileId: string, alias: string, error: string): SetAside {
    const id = key(profileId, alias);
    const before = this.records.get(id);
    const now = this.now();
    const record: SetAside = before && before.until > now ? { ...before, error }
      : { profileId, alias, failures: (before?.failures ?? 0) + 1, until: 0, error };
    if (record.until === 0) record.until = now + Math.min(SET_ASIDE_FIRST_MS * 2 ** (record.failures - 1), SET_ASIDE_MAX_MS);
    this.records.set(id, record);
    this.onChange?.();
    return { ...record };
  }

  /** The model answered: it is tried first, with its retries, again. */
  succeeded(profileId: string, alias: string): void { this.clear(profileId, alias); }

  /** Use again: ends the time early. Returns whether the model had failed. */
  clear(profileId: string, alias: string): boolean {
    const removed = this.records.delete(key(profileId, alias));
    if (removed) this.onChange?.();
    return removed;
  }

  /** A provider that is saved, switched or deleted starts again with none of its models set aside. */
  clearProfile(profileId: string): void {
    let removed = false;
    for (const [id, record] of this.records) if (record.profileId === profileId) { this.records.delete(id); removed = true; }
    if (removed) this.onChange?.();
  }

  clearAll(): void {
    if (!this.records.size) return;
    this.records.clear();
    this.onChange?.();
  }

  /** Models still set aside, soonest to end first. */
  list(): SetAside[] {
    const now = this.now();
    return [...this.records.values()].filter((record) => record.until > now).sort((a, b) => a.until - b.until).map((record) => ({ ...record }));
  }
}

function key(profileId: string, alias: string): string { return `${profileId}\n${alias}`; }
