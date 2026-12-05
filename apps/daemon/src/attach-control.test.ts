import { mkdtemp } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { prPollerHarness } from '../test/pr-poller-harness.ts';
import { prWakesRig } from '../test/pr-wakes-rig.ts';
import type { AttachedControl } from './attach-control.ts';
import { attachControl } from './attach-control.ts';
import { createAskRegistry } from './create-ask-registry.ts';
import { DaemonError } from './daemon-error.ts';

// The control socket as the daemon wires it: the PR tools' verbs reach the PR poller (ADR 0045),
// a background wait the daemon's kept waits (ADR 0058), every other verb the control handler.

let control: AttachedControl | null = null;

afterEach(async () => {
  await control?.close();
  control = null;
});

const unused = (): never => {
  throw new DaemonError('internal', 'unused');
};

const attach = async () => {
  const h = prPollerHarness();
  const { wakes: prWakes, sent } = prWakesRig(h);
  control = attachControl({
    dataDir: await mkdtemp(join(tmpdir(), 'flux-attach-')),
    log: h.log,
    sessions: h.sessions,
    asks: createAskRegistry(),
    attachments: { offer: unused, remove: unused, markSent: unused },
    supervisor: unused,
    emit: () => {},
    pairingUrl: () => 'https://pair',
    revokeDevice: unused,
    ctx: unused,
    prPoller: h.poller,
    prWakes,
  });
  await control.listen();
  return { h, path: control.path, sent };
};

const send = (path: string, request: unknown): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const client = connect(path, () => {
      client.write(`${JSON.stringify(request)}\n`);
    });
    client.on('error', reject);
    client.once('data', (chunk: Buffer) => {
      client.end();
      resolve(JSON.parse(chunk.toString()));
    });
  });

test('a PR status reaches the poller; an unknown session is refused; the rest reach the handler', async () => {
  const { h, path } = await attach();
  const url = 'https://github.com/o/r/pull/7';
  const payload = { repo: 'o/r', number: 7, url, change: 'merged', headSha: 'sha1' };
  h.log.append('s1', { type: 'pr.changed', payload });
  expect(await send(path, { type: 'pr.status', session: 's1', repo: 'o/r', number: 7 })).toEqual({
    ok: true,
    result: { repo: 'o/r', number: 7, outcome: 'told', sighting: null },
  });
  expect(
    await send(path, { type: 'pr.wait', session: 's1', repo: 'o/r', number: 7, until: 'merged' }),
  ).toMatchObject({ ok: true, result: { outcome: 'told' } });
  expect(
    await send(path, { type: 'pr.status', session: 'ghost', repo: 'o/r', number: 7 }),
  ).toMatchObject({ ok: false });
  expect(await send(path, { type: 'pair' })).toEqual({ ok: true, result: { url: 'https://pair' } });
});

test('a background wait is answered at once, and its end is sent to the session', async () => {
  const { h, path, sent } = await attach();
  const url = 'https://github.com/o/r/pull/7';
  const payload = { repo: 'o/r', number: 7, url, change: 'merged', headSha: 'sha1' };
  h.log.append('s1', { type: 'pr.changed', payload });
  const request = { type: 'pr.wait', session: 's1', repo: 'o/r', number: 7, until: 'merged' };
  expect(await send(path, { ...request, background: true, timeoutMs: 120_000 })).toEqual({
    ok: true,
    result: {
      repo: 'o/r',
      number: 7,
      until: 'merged',
      deadline: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
      replaced: false,
    },
  });
  expect(sent).toEqual([
    [
      's1',
      'Background wait on o/r#7 ended: This session was already told o/r#7 merged; a merged PR is not polled again.',
    ],
  ]);
  expect(await send(path, { ...request, session: 'ghost', background: true })).toMatchObject({
    ok: false,
  });
});
