import type { PwaSample, RpcMethods } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';

// The PWA's resource meter samples (ADR 0063 § 15, `pwa.sample`): each one becomes one line in
// the daemon's process log (stderr, which the service writes to its log file) and nothing else.
// Not the event log, so a sample never syncs to a device or counts in the meter's own events
// per second; the box never acts on one. `write` is the process log, injected for tests.

export type MeterHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'pwa.sample'
>;

// A blank signal reads `-`, never 0. The guard admits only numbers and fixed words, so nothing a
// device sends can break the line.
const shown = (value: number | undefined, unit = ''): string =>
  value === undefined ? '-' : `${String(Math.round(value * 10) / 10)}${unit}`;

const line = (sample: PwaSample, device: string): string =>
  [
    `flux daemon: pwa sample device=${device}`,
    `level=${sample.level}`,
    `cause=${sample.cause}`,
    `lag=${shown(sample.lagMs, 'ms')}`,
    `dom=${String(sample.domNodes)}`,
    `events=${shown(sample.eventsPerSecond, '/s')}`,
    `messages=${String(sample.messages)}`,
    `heap=${shown(sample.heapMb, 'MB')}`,
  ].join(' ');

export const createMeterHandlers = (
  write: (text: string) => void = (text) => {
    console.error(text);
  },
): MeterHandlers => ({
  'pwa.sample': (p, peer) => {
    write(line(p, peer.device?.deviceId ?? '-'));
    return Promise.resolve({});
  },
});
