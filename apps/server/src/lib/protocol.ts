import {
  API_PROTOCOL_HEADER,
  type ProtocolError,
  protocolCompatibility,
  SUPPORTED_API_PROTOCOLS,
} from '@dial/shared';
import { createMiddleware } from 'hono/factory';

/**
 * Bootstrap and auth requests must work before a client knows the server's protocol. The version
 * is one of them: an app that is too old has to be able to say which one it needs.
 */
export function isExempt(method: string, path: string) {
  if (path.startsWith('/api/auth/')) return true;
  if (method !== 'GET' && method !== 'HEAD') return false;
  return ['/api/health', '/api/compatibility', '/api/updates'].includes(path);
}

/**
 * Marks an answer as Dial's own. A device drops a change for good only over one of these: a proxy
 * in front of the server can refuse a request too, and says nothing about the change.
 */
export const markAnswer = createMiddleware(async (c, next) => {
  await next();
  c.res.headers.set(API_PROTOCOL_HEADER, String(SUPPORTED_API_PROTOCOLS.max));
});

export const requireCompatibleProtocol = createMiddleware(async (c, next) => {
  if (isExempt(c.req.method, c.req.path)) return next();
  const header = c.req.header(API_PROTOCOL_HEADER) ?? '';
  const version = /^[1-9]\d*$/.test(header) ? Number(header) : NaN;
  if (
    !Number.isSafeInteger(version) ||
    protocolCompatibility(version, SUPPORTED_API_PROTOCOLS) !== null
  ) {
    c.header('Cache-Control', 'no-store');
    return c.json(
      {
        code: 'INCOMPATIBLE_PROTOCOL',
        error: 'This app and server use incompatible API protocols. Update the app or server.',
        protocol: SUPPORTED_API_PROTOCOLS,
      } satisfies ProtocolError,
      426,
    );
  }
  await next();
});
