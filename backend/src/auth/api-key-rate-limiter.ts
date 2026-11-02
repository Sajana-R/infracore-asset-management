import { Injectable } from '@nestjs/common';

/**
 * Per-API-key fixed-window limiter (limit is configurable per key, default 600/min).
 * In-memory => per API instance. For a multi-instance deployment swap the Map for Redis
 * (INCR + EXPIRE); the call site does not change.
 */
@Injectable()
export class ApiKeyRateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();
  private readonly windowMs = 60_000;

  consume(keyId: string, limit: number): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const now = Date.now();
    if (this.windows.size > 10_000) this.prune(now);
    let w = this.windows.get(keyId);
    if (!w || now - w.start >= this.windowMs) {
      w = { start: now, count: 0 };
      this.windows.set(keyId, w);
    }
    w.count += 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((w.start + this.windowMs - now) / 1000));
    return { allowed: w.count <= limit, remaining: Math.max(0, limit - w.count), retryAfterSeconds };
  }

  private prune(now: number): void {
    for (const [k, w] of this.windows) if (now - w.start >= this.windowMs) this.windows.delete(k);
  }
}
