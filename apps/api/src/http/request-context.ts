import { ConsoleLogger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { Request, RequestHandler } from 'express';

declare global {
  // Express exposes its shared request interface through this global namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

const requestIdPattern = /^[A-Za-z0-9._-]{8,128}$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class AccessLogger extends ConsoleLogger {
  protected override formatMessage(_level: string, message: unknown): string {
    return `${JSON.stringify(message)}\n`;
  }
}

const logger = new AccessLogger({ colors: false });

function routePath(req: Request): string {
  const route: unknown = req.route;
  // Only log the server-defined template, never client-supplied path segments.
  return route && typeof route === 'object' && 'path' in route && typeof route.path === 'string'
    ? route.path
    : '[unmatched]';
}

export const requestContext: RequestHandler = (req, res, next) => {
  const inboundId = req.get('x-request-id');
  const requestId = inboundId && requestIdPattern.test(inboundId) ? inboundId : randomUUID();
  const start = performance.now();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.once('finish', () => {
    const user = req.user;
    // The OAuth strategy returns an auth response, while JWT returns a profile.
    const profile = user && 'user' in user ? user.user : user;
    const id = profile && typeof profile === 'object' && 'id' in profile ? profile.id : undefined;
    logger.log({
      event: 'http.access',
      timestamp: new Date().toISOString(),
      requestId,
      method: req.method,
      path: routePath(req),
      statusCode: res.statusCode,
      durationMs: Math.round(performance.now() - start),
      ...(typeof id === 'string' && uuidPattern.test(id) ? { userId: id } : {}),
    });
  });
  next();
};
