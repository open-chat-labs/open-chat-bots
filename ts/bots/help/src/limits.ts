// Both kept in memory: the bot is one process, and a restart forgetting them does no harm

/** Allows each key `max` uses in any `windowMs` */
export class RateLimiter {
    #uses = new Map<string, number[]>();

    constructor(
        private readonly max: number,
        private readonly windowMs: number,
    ) {}

    allow(key: string, now = Date.now()): boolean {
        for (const [k, times] of this.#uses) {
            // Uses are in time order, so the last says whether any still count
            if (times[times.length - 1] <= now - this.windowMs) this.#uses.delete(k);
        }
        const recent = (this.#uses.get(key) ?? []).filter((time) => time > now - this.windowMs);
        if (recent.length >= this.max) return false;
        this.#uses.set(key, [...recent, now]);
        return true;
    }
}

/** Remembers each key for `ttlMs`, to tell a repeat from the first */
export class Seen {
    #expiries = new Map<string, number>();

    constructor(private readonly ttlMs: number) {}

    /** Whether this is the first time the key's been seen */
    add(key: string, now = Date.now()): boolean {
        for (const [k, expiry] of this.#expiries) {
            // In the order they were added, so the rest expire later
            if (expiry > now) break;
            this.#expiries.delete(k);
        }
        if (this.#expiries.has(key)) return false;
        this.#expiries.set(key, now + this.ttlMs);
        return true;
    }
}
