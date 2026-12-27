import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllEnvs());

it('asks nothing by itself as it connects, whose error would stop the server', async () => {
  const asked: string[] = [];
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => {
      // Welcome, and ready for a query.
      socket.write(Buffer.from('R\0\0\0\x08\0\0\0\0Z\0\0\0\x05I', 'latin1'));
      socket.once('data', (data) => {
        asked.push(data.toString());
        socket.resetAndDestroy();
      });
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  vi.stubEnv('DATABASE_URL', `postgres://dial:dial@127.0.0.1:${port}/dial`);
  const { sql } = await import('./client');
  await expect(sql`SELECT 'mine'`).rejects.toThrow(/ECONNRESET/);
  expect(asked).toEqual([expect.stringContaining("SELECT 'mine'")]);
  await sql.end({ timeout: 0 });
  server.close();
}, 15_000);
