import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('says so when a file it is given does not exist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dial-cli-'));
  const missing = join(dir, 'missing.zip');
  try {
    for (const command of ['import', 'inspect', 'restore']) {
      const { status, stderr } = spawnSync(
        'node_modules/.bin/tsx',
        ['src/backups/cli.ts', command, missing, ...(command === 'restore' ? ['--yes'] : [])],
        { encoding: 'utf8', env: { ...process.env, DIAL_BACKUPS_DIR: dir } },
      );
      expect(stderr, command).toBe(`There is no file at ${missing}.\n`);
      expect(status, command).toBe(1);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);
