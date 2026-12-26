import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { invites, session } from '../db/schema';
import { SHAPES } from '../routes/shapes';
import { CREDENTIAL_TABLES, hasDialData } from './postgres';

describe('what backups leave out (ADR 0007)', () => {
  it('is the sessions alone, which are never synced', () => {
    expect([...CREDENTIAL_TABLES]).toEqual([getTableName(session)]);
    expect(Object.values(SHAPES).map(({ table }) => table)).not.toContain(getTableName(session));
  });

  it('is not the invites', () => {
    expect(CREDENTIAL_TABLES).not.toContain(getTableName(invites));
  });
});

it('asks nothing of a connection that a pooler in front of Postgres refuses', async () => {
  // PgBouncer turns away a connection that starts with any setting but a few.
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const started = new Promise<string[]>((resolve) => {
    server.on('connection', (socket) => {
      socket.on('error', () => {});
      socket.once('data', (data) => {
        // The message's length and the protocol's version, then names and values in turn.
        const settings = data.subarray(8).toString().split('\0');
        resolve(settings.filter((name, index) => name && index % 2 === 0));
        const refusal = 'SFATAL\0C08P01\0Munsupported startup parameter\0\0';
        const header = Buffer.from('E....');
        header.writeInt32BE(refusal.length + 4, 1);
        socket.end(Buffer.concat([header, Buffer.from(refusal)]));
      });
    });
  });
  const { port } = server.address() as AddressInfo;
  await expect(hasDialData(`postgres://dial:dial@127.0.0.1:${port}/dial`)).rejects.toThrow(
    /unsupported/,
  );
  const allowed = ['user', 'database', 'client_encoding', 'application_name'];
  expect((await started).filter((name) => !allowed.includes(name))).toEqual([]);
  server.close();
});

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
  await expect(hasDialData(`postgres://dial:dial@127.0.0.1:${port}/dial`)).rejects.toThrow(
    /ECONNRESET/,
  );
  expect(asked).toEqual([expect.stringContaining('SET lock_timeout')]);
  server.close();
  // Ending such a connection takes five seconds.
}, 15_000);
