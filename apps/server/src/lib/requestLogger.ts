import type { MiddlewareHandler } from 'hono';

/**
 * Logs each request and its response, as Hono's logger does, with the method, path and query
 * only: no header or body reaches the log.
 */
export const requestLogger: MiddlewareHandler = async (c, next) => {
  const { pathname, search } = new URL(c.req.url);
  const start = performance.now();
  console.log(`<-- ${c.req.method} ${pathname}${search}`);
  await next();
  const elapsed = Math.round(performance.now() - start);
  console.log(`--> ${c.req.method} ${pathname}${search} ${c.res.status} ${elapsed}ms`);
};
