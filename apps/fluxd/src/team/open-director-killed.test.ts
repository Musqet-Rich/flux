// @full-writes
import { expect, test } from 'vitest';

import { failingLog } from '../../test/failing-log.ts';
import { mortalBox } from '../../test/mortal-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Draft } from '../log/log-store.ts';

type Store = RunningBox['store'];

const plain = scriptedAgent(() => []);
const opened = ({ store }: RunningBox): unknown[] =>
  store.values('session.created').map(({ session }) => session);
// The one that the setting names, if it names one.
const director = ({ store }: RunningBox): unknown[] =>
  store
    .values('setting')
    .filter(({ body }) => body.name === 'director')
    .map(({ body }) => body.value);
// Each life of the box has the next of these logs, and the last ones a good one.
const lifeAfterLife =
  (lives: ((store: Store) => Store)[]) =>
  (store: Store): Store =>
    lives.shift()?.(store) ?? store;

const isOpening = (drafts: readonly Draft[]): boolean =>
  drafts.some(({ kind }) => kind === 'session.created');

test.each([
  ['before', 0],
  ['after', 1],
] as const)(
  'fluxd dies right %s that write: in the end one is open, and it is the Director',
  async (when, count) => {
    const lives = [failingLog.deadFrom(isOpening, when)];
    const mortal = await mortalBox(plain, lifeAfterLife(lives));
    const message = { text: 'Hello' };
    const asked = { agent: 'claude', title: 'x', message, asDirector: { stamp: null } };
    const id = mortal.box().command('session.open', asked);
    const made = opened(mortal.box());
    expect(made).toHaveLength(count);
    // Never one without the other.
    expect(director(mortal.box())).toEqual(made);
    await mortal.killAndStart();
    expect(opened(mortal.box())).toHaveLength(1);
    expect(director(mortal.box())).toEqual(opened(mortal.box()));
    expect(mortal.box().result(id)?.state).toBe('done');
  },
);
