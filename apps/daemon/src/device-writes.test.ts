import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import type { RpcHandlers } from './create-rpc-router.ts';
import { DaemonError } from './daemon-error.ts';
import { deviceWrites } from './device-writes.ts';

// ADR 0060 § 2: a device's successful write to a session reaches the push schedule; a refused
// one, or a read, does not.

const peer: Peer = { fingerprint: 'ff', publicKey: new Uint8Array(32), device: null };
const ok = (): Promise<Record<string, never>> => Promise.resolve({});

test('the session-acting RPCs tell the schedule once they succeed', async () => {
  const wrote: string[] = [];
  // Only the wrapped methods and one read are called, so the rest of the map is never reached.
  const handlers = {
    'agent.send': () => Promise.resolve({ seq: 3 }),
    'agent.answer': ok,
    'agent.interrupt': ok,
    'sessions.clear': ok,
    'sessions.restart': () => Promise.reject(new DaemonError('not_found', 'gone')),
    'sessions.rename': ok,
  } as unknown as RpcHandlers;
  const wrapped = deviceWrites(handlers, (session) => {
    wrote.push(session);
  });
  expect(await wrapped['agent.send']({ session: 'a', text: 'hi' }, peer)).toEqual({ seq: 3 });
  await wrapped['agent.answer']({ session: 'b', askId: 'x', answer: 'y' }, peer);
  await wrapped['agent.interrupt']({ session: 'c' }, peer);
  await wrapped['sessions.clear']({ session: 'd' }, peer);
  await expect(wrapped['sessions.restart']({ session: 'e' }, peer)).rejects.toThrow('gone');
  await wrapped['sessions.rename']({ session: 'f', title: 't' }, peer);
  expect(wrote).toEqual(['a', 'b', 'c', 'd']);
});
