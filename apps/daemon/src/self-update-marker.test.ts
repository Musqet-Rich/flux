import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { selfUpdateMarker } from './self-update-marker.ts';

// ADR 0042 §§ 12, 20: only a marker written in the 5 minutes before a start makes it a
// self-update's, and the first start that reads it consumes it. ADR 0048: it also names the
// versions and each session the restart stopped.

const at = (iso: string): Date => new Date(iso);

// What a marker with no record says: a self-update, with nobody to tell.
const bare = { from: null, to: null, sessions: [] };

test('a fresh marker counts once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:04:59Z'))).toEqual(bare);
  expect(existsSync(join(dir, 'self-update'))).toBe(false);
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:05:00Z'))).toBeNull();
});

test('a stale, future or unreadable marker is not a self-update, and is consumed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:05:01Z'))).toBeNull();
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T09:59:00Z'))).toBeNull();
  writeFileSync(join(dir, 'self-update'), 'yesterday');
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:00:00Z'))).toBeNull();
  writeFileSync(join(dir, 'self-update'), '{not json');
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:00:00Z'))).toBeNull();
  writeFileSync(join(dir, 'self-update'), '{}');
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:00:00Z'))).toBeNull();
  expect(existsSync(join(dir, 'self-update'))).toBe(false);
});

test('a record is written whole and read back, and a stale one tells nobody', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  const record = {
    from: '1.5.0',
    to: '1.6.0',
    sessions: [
      {
        session: 'a',
        tasks: [{ description: 'dev server' }],
        idle: false,
        running: true,
      },
      {
        session: 'b',
        tasks: [{ description: 'review', agentType: 'Explore' }],
        asking: true as const,
        idle: false,
        running: false,
      },
      { session: 'c', tasks: [], idle: true, running: false },
    ],
  };
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'), record);
  expect(existsSync(join(dir, 'self-update.tmp'))).toBe(false);
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:01:00Z'))).toEqual(record);
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'), record);
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:06:00Z'))).toBeNull();
});

test('what in a record is not one is left out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  const body = {
    at: '2026-11-30T10:00:00Z',
    from: 1,
    sessions: [7, { session: 'a', tasks: [3, { description: 'x', agentType: 2 }] }, { tasks: [] }],
  };
  writeFileSync(join(dir, 'self-update'), JSON.stringify(body));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:01:00Z'))).toEqual({
    from: null,
    to: null,
    sessions: [{ session: 'a', tasks: [{ description: 'x' }], idle: false, running: false }],
  });
  writeFileSync(join(dir, 'self-update'), JSON.stringify({ at: '2026-11-30T10:00:00Z' }));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:01:00Z'))).toEqual(bare);
});

test('a stop leaves what it stopped in a file of its own, read once, never taken for an update', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  const sessions = [
    { session: 'a', tasks: [{ description: 'npm test' }], idle: false, running: true },
  ];
  selfUpdateMarker.writeStop(dir, at('2026-11-30T10:00:00Z'), sessions);
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:01:00Z'))).toBeNull();
  expect(selfUpdateMarker.consumeStop(dir)).toEqual(sessions);
  expect(selfUpdateMarker.consumeStop(dir)).toEqual([]);
  writeFileSync(join(dir, 'last-stop'), '{not json');
  expect(selfUpdateMarker.consumeStop(dir)).toEqual([]);
});
