import type { TurnHow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { APP } from '../../test/box-log.ts';
import { type TeamWorld, teamWorld } from '../../test/team-world.ts';
import { turnsBefore } from './turns-before.ts';

// `code`: of its report, and `null` for one of the agent. `used`: the agent did something in it.
interface Before {
  readonly how: TurnHow;
  readonly reason?: string;
  readonly code?: string | null;
  readonly used?: boolean;
  // Of what it had read: a message of its manager, or one of Flux.
  readonly read?: 'order' | 'own';
}

const failed: Before = { how: 'failed', reason: 'other', code: 'failed' };
const third: Before = { ...failed, code: 'failed_again' };
const done: Before = { how: 'finished', code: null };
const service: Before = { how: 'out', reason: 'service' };

const session = async (
  turns: readonly Before[],
): Promise<Pick<TeamWorld, 'log'> & { of: string }> => {
  const { log, add } = await teamWorld();
  const of = add('mine', add('its lead', 'director'));
  const args = { message: { text: 'go' }, mode: 'queue' };
  const order = { id: 'order', to: of, name: 'session.send', args, until: 9000, by: `app:${APP}` };
  const known = { ...order, id: 'known', args: { ...args, onlyToKnow: true } };
  log.append([order, known].map((body) => ({ kind: 'command', body }) as const));
  for (const [at, { how, reason = null, code, used = false, read }] of turns.entries()) {
    const turn = `turn-${String(at)}`;
    const usage = used ? [{ name: 'large', input: 5, output: 5 }] : [];
    const said = { kind: 'stopped', needs: 'none', status: 'x' };
    log.append([
      ...(code === undefined
        ? []
        : [
            {
              kind: 'report' as const,
              session: of,
              term: 1,
              body: { ...said, id: turn, turn, code },
            },
          ]),
      {
        kind: 'turn.ended',
        session: of,
        term: 1,
        body: { turn, how, reason, read: read === undefined ? [] : [read], account: null, usage },
      },
    ]);
  }
  return { log, of };
};

test.each<[string, readonly Before[], string]>([
  ['the first', [], 'some'],
  ['the second', [failed], 'some'],
  ['the third', [failed, failed], 'third'],
  ['the fourth', [failed, failed, { ...failed, code: 'failed_again' }], 'more'],
  ['the sixth', [failed, failed, failed, failed, failed], 'more'],
  ['one after a finished one', [failed, failed, done], 'some'],
  ['the third since a finished one', [failed, failed, failed, done, failed, failed], 'third'],
  [
    'one after a finished one without a report',
    [failed, failed, { how: 'finished', used: true }],
    'some',
  ],
  ['with a Stop between', [failed, { how: 'stopped', code: 'stopped' }, failed], 'third'],
  [
    'with a Stop that came too late between',
    [failed, { how: 'finished', code: 'stopped' }, failed],
    'third',
  ],
  ['with a lost account between', [failed, { how: 'out', reason: 'limit' }, failed], 'third'],
  ['with a cut one between', [failed, { how: 'cut' }, failed], 'third'],
  [
    'with an order that the program answered between',
    [failed, { how: 'finished' }, failed],
    'third',
  ],
  [
    'with a mere compacting between',
    [failed, { how: 'finished', code: 'compacted', used: true }, failed],
    'third',
  ],
  ['after one that had done its work', [failed, { ...failed, code: 'no_report' }], 'some'],
  ['after two for something else', [{ ...failed, reason: 'else' }, failed], 'some'],
  [
    'after another row that was told',
    [failed, failed, failed, { ...failed, reason: 'else' }],
    'more',
  ],
])('three that failed in a row: %s', async (_, turns, expected) => {
  const { log, of } = await session(turns);
  expect(turnsBefore.failed(log, of, { reason: 'other', read: ['own'] })).toBe(expected);
});

test.each<[string, readonly Before[], string[], string]>([
  ['it had an order', [failed, failed, third], ['order'], 'again'],
  ['only Flux had it go on', [failed, failed, third], ['own'], 'more'],
  ['with something only to be known', [failed, failed, third], ['known', 'own'], 'more'],
  [
    'the order was cut, and Flux had it go on',
    [failed, failed, third, { how: 'cut', read: 'order' }],
    ['own'],
    'again',
  ],
  ['that order was told', [failed, failed, { ...third, read: 'order' }], ['own'], 'more'],
])('one more after the third: %s', async (_, turns, read, expected) => {
  const { log, of } = await session(turns);
  expect(turnsBefore.failed(log, of, { reason: 'other', read })).toBe(expected);
  expect(turnsBefore.failed(log, of, { reason: 'other', read: [], unsure: read })).toBe(expected);
});

const untoldOf = async (...turns: Before[]): Promise<string | undefined> => {
  const { log, of } = await session(turns);
  return turnsBefore.untold(log, of);
};

test('the last one failed, and nobody was told', async () => {
  const untold = { how: 'failed', reason: 'other' } as const;
  expect(await untoldOf(untold)).toBe('some');
  expect(await untoldOf(untold, { how: 'finished' })).toBe('some');
  expect(await untoldOf(failed)).toBeUndefined();
  expect(await untoldOf(untold, done)).toBeUndefined();
  // Told by the turn that closed it, and then an order that the program answers.
  expect(await untoldOf(untold, { how: 'finished', code: 'failed' })).toBeUndefined();
  expect(
    await untoldOf(untold, { how: 'finished', code: 'failed' }, { how: 'finished' }),
  ).toBeUndefined();
  expect(await untoldOf(failed, failed, third, { ...untold, read: 'order' })).toBe('again');
  expect(await untoldOf()).toBeUndefined();
});

test.each<[string, readonly Before[], boolean]>([
  ['none before', [], false],
  ['the service', [service], true],
  ['the service, and then a cut one', [service, { how: 'cut' }], true],
  ['the service, and then only a closing one', [service, { how: 'finished' }], true],
  ['the service, and then a Stop', [service, { how: 'stopped' }], false],
  ['the service, and then a finished one', [service, done], false],
  ['the account', [{ how: 'out', reason: 'limit' }], false],
])('whether the one before was lost to the service: %s', async (_, turns, expected) => {
  const { log, of } = await session(turns);
  expect(turnsBefore.wasOut(log, of)).toBe(expected);
});
