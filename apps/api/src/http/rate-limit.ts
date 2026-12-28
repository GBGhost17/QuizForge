import { performance } from 'node:perf_hooks';
import type { RequestHandler } from 'express';

const windowMs = 60_000;
const maxKeys = 5_000;
const apiPrefix = '/api/v1';
const authPrefix = `${apiPrefix}/auth`;
const healthPath = `${apiPrefix}/health`;
const mediaPath = `${apiPrefix}/media`;
const answerImageUploadPath = `${mediaPath}/answer-attachments`;
const mediaAssetPath = /^\/api\/v1\/media\/(?:answer-attachments\/)?[^/]+$/;

class RateWindow {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly capacity: number,
  ) {}

  retryAfter(key: string, now: number): number | undefined {
    // Entries are ordered by expiry because all windows use the same duration.
    for (const [oldest, entry] of this.entries) {
      if (entry.expiresAt > now) break;
      this.entries.delete(oldest);
    }

    const entry = this.entries.get(key);
    if (entry) {
      if (entry.count >= this.limit) return Math.ceil((entry.expiresAt - now) / 1_000);
      entry.count++;
    } else {
      if (this.entries.size >= this.capacity) {
        const oldest = this.entries.keys().next();
        if (!oldest.done) this.entries.delete(oldest.value);
      }
      this.entries.set(key, { count: 1, expiresAt: now + windowMs });
    }
    return undefined;
  }
}

export function createRateLimiter(
  now = () => performance.now(),
  capacity = maxKeys,
): RequestHandler {
  const auth = new RateWindow(20, capacity);
  const general = new RateWindow(120, capacity);
  const mediaRead = new RateWindow(600, capacity);
  const mediaWrite = new RateWindow(30, capacity);

  return (req, res, next) => {
    const path = req.path.toLowerCase().replace(/\/$/, '');
    if (
      (path !== apiPrefix && !path.startsWith(`${apiPrefix}/`)) ||
      path === healthPath ||
      path === `${healthPath}/ready`
    ) {
      next();
      return;
    }

    let bucket = general;
    if (path === authPrefix || path.startsWith(`${authPrefix}/`)) bucket = auth;
    else if (req.method === 'POST' && (path === mediaPath || path === answerImageUploadPath)) {
      bucket = mediaWrite;
    } else if ((req.method === 'GET' || req.method === 'HEAD') && mediaAssetPath.test(path)) {
      bucket = mediaRead;
    }
    const retryAfter = bucket.retryAfter(req.ip ?? req.socket.remoteAddress ?? 'unknown', now());
    if (retryAfter === undefined) {
      next();
      return;
    }

    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({ statusCode: 429, message: 'Too Many Requests' });
  };
}
