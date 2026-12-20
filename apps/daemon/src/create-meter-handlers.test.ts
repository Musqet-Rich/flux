import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createMeterHandlers } from './create-meter-handlers.ts';

const device = { deviceId: 'dev1', name: 'phone', pairedAt: 't' };
const peer = { fingerprint: 'fp', publicKey: new Uint8Array(), device } as unknown as Peer;

const rig = () => {
  const lines: string[] = [];
  return {
    lines,
    handlers: createMeterHandlers((text) => {
      lines.push(text);
    }),
  };
};

test('each sample is one process-log line with every signal', async () => {
  const { lines, handlers } = rig();
  const sample = {
    level: 'amber',
    cause: 'change',
    lagMs: 123.456,
    domNodes: 4200,
    eventsPerSecond: 2.25,
    messages: 310,
    heapMb: 88.04,
  } as const;
  expect(await handlers['pwa.sample'](sample, peer)).toEqual({});
  expect(lines).toEqual([
    'flux daemon: pwa sample device=dev1 level=amber cause=change lag=123.5ms dom=4200 events=2.3/s messages=310 heap=88MB',
  ]);
});

test('a signal the browser lacks is logged as blank, not zero', async () => {
  const { lines, handlers } = rig();
  const sample = {
    level: 'ok',
    cause: 'interval',
    domNodes: 1,
    eventsPerSecond: 0,
    messages: 0,
  } as const;
  await handlers['pwa.sample'](sample, peer);
  await handlers['pwa.sample'](sample, peer);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain('lag=- ');
  expect(lines[0]).toContain('events=0/s');
  expect(lines[0]).toMatch(/heap=-$/u);
});
