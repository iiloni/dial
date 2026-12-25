import assert from 'node:assert/strict';
import { test } from 'node:test';
import { developmentServerUrl } from './dev-server.ts';

test('only development builds can use a pinned worktree API URL', () => {
  assert.equal(developmentServerUrl('dev', 'http://devbox:17080/'), 'http://devbox:17080');
  assert.equal(developmentServerUrl('dev', undefined), '');
  assert.equal(developmentServerUrl('stable', 'http://devbox:17080'), '');
  assert.equal(developmentServerUrl('preview', 'http://devbox:17080'), '');
});

test('development server URLs must use HTTP or HTTPS', () => {
  assert.equal(developmentServerUrl('dev', 'https://dial.example/'), 'https://dial.example');
  assert.throws(() => developmentServerUrl('dev', 'file:///tmp/dial'));
  assert.throws(() => developmentServerUrl('dev', 'invalid'));
});
