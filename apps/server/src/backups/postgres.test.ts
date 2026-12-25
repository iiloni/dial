import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { invites, session } from '../db/schema';
import { SHAPES } from '../routes/shapes';
import { CREDENTIAL_TABLES } from './postgres';

describe('what backups leave out (ADR 0007)', () => {
  it('is the sessions alone, which are never synced', () => {
    expect([...CREDENTIAL_TABLES]).toEqual([getTableName(session)]);
    expect(Object.values(SHAPES).map(({ table }) => table)).not.toContain(getTableName(session));
  });

  it('is not the invites', () => {
    expect(CREDENTIAL_TABLES).not.toContain(getTableName(invites));
  });
});
