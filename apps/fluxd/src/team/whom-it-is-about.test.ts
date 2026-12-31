import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { teamWorld } from '../../test/team-world.ts';
import type { Change } from '../log/facts.ts';
import { type Whom, whomItIsAbout } from './whom-it-is-about.ts';

const none = new Set<string>();
const noChange: Change = {
  sessions: none,
  kinds: none,
  logs: none,
  mended: [],
  commands: none,
  settings: none,
  isUnclear: false,
};
const [lead, builder] = [`${BOX}-lead`, `${BOX}-builder`];
const set = (...names: string[]): Set<string> => new Set(names);
// Of these sessions: at once, or at the next beat.
const now = (...names: string[]): Whom => ({ sessions: set(...names), canWait: false });
const later = (...names: string[]): Whom => ({ sessions: set(...names), canWait: true });

test.each<[string, Partial<Change>, Whom | 'all']>([
  ['what an agent says', { kinds: set('msg.agent'), sessions: set(builder) }, later()],
  ['a report', { kinds: set('report', 'note'), sessions: set(builder) }, now(builder)],
  ['the end of a turn', { kinds: set('turn.ended'), sessions: set(builder) }, now(builder)],
  ['how it stands', { kinds: set('session.state'), sessions: set(builder) }, later(builder)],
  ['a setting', { kinds: set('setting'), settings: set('send') }, later()],
  ['the Director', { kinds: set('setting'), settings: set('director') }, 'all'],
  ['a kind that nobody thought of', { kinds: set('another'), sessions: set(builder) }, 'all'],
  ['an erased session', { kinds: set('session.deleted'), sessions: set(builder) }, 'all'],
  ['a new owner', { kinds: set('session.owner'), sessions: set(builder) }, 'all'],
  ['what was damaged', { mended: [{ log: 'a', seq: 1 }] }, 'all'],
  ['what is not plain', { kinds: set('command'), isUnclear: true }, 'all'],
])('%s', async (_, change, whom) => {
  const { log } = await teamWorld();
  expect(whomItIsAbout(log, { ...noChange, ...change })).toEqual(whom);
});

const byLead = { by: `session:${lead}`, term: 1 };

test.each<[string, object, Whom | 'all']>([
  ['an order', { to: builder, ...byLead }, later(builder, lead)],
  [
    'a Stop',
    { to: builder, name: 'session.stop', args: { turn: 'x' }, ...byLead },
    now(builder, lead),
  ],
  ['one of the operator', { to: builder }, now(builder)],
  ['one to a box', { to: BOX, name: 'box.update', ...byLead }, later(lead)],
  [
    'one that names a session',
    { to: BOX, name: 'session.take', args: { session: builder, term: 1 } },
    now(builder),
  ],
  ['one of a later version', { to: builder, name: 'session.dance' }, 'all'],
  ['one that is not here', { id: 'another' }, 'all'],
])('what came of %s', async (_, its, whom) => {
  const { log } = await teamWorld();
  const command = { id: 'x', name: 'session.continue', args: {}, by: `app:${APP}`, until: 2000 };
  log.append([{ kind: 'command', body: { ...command, to: builder, ...its } }]);
  const change = { ...noChange, kinds: set('command.result'), commands: set('x') };
  expect(whomItIsAbout(log, change)).toEqual(whom);
});

test('an order itself is looked at once, as its session may go on after a Stop of the operator', async () => {
  const { log } = await teamWorld();
  const args = { message: { text: 'go' }, mode: 'queue' };
  const order = { id: 'x', to: builder, name: 'session.send', args, until: 2000, ...byLead };
  log.append([{ kind: 'command', body: order }]);
  const change = { ...noChange, kinds: set('command'), commands: set('x') };
  expect(whomItIsAbout(log, change)).toEqual(now(builder, lead));
});
