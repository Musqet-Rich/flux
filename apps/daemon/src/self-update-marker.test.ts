import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { selfUpdateMarker } from './self-update-marker.ts';

// ADR 0042 §§ 12, 20: only a marker written in the 5 minutes before a start makes it a
// self-update's, and the first start that reads it consumes it.

const at = (iso: string): Date => new Date(iso);

test('a fresh marker counts once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:04:59Z'))).toBe(true);
  expect(existsSync(join(dir, 'self-update'))).toBe(false);
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:05:00Z'))).toBe(false);
});

test('a stale, future or unreadable marker is not a self-update, and is consumed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-marker-'));
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:05:01Z'))).toBe(false);
  selfUpdateMarker.write(dir, at('2026-11-30T10:00:00Z'));
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T09:59:00Z'))).toBe(false);
  writeFileSync(join(dir, 'self-update'), 'yesterday');
  expect(selfUpdateMarker.consume(dir, at('2026-11-30T10:00:00Z'))).toBe(false);
  expect(existsSync(join(dir, 'self-update'))).toBe(false);
});
