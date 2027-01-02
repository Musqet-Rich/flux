import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { awayTimes, awayWorld } from '../../test/away-world.ts';
import { handAgent } from '../../test/hand-agent.ts';
import {
  answers,
  begins,
  cutsAt,
  died,
  ends,
  failed,
  opened,
  out,
  read,
  reporting,
  used,
  type WarnedWorld,
  warnedWorld,
  worked,
} from '../../test/warned-world.ts';
import { sessionRows } from '../answers/session-rows.ts';

// What people see of a session whose agent opened a turn for the warning of an update.

const rowOf = ({ box, session }: WarnedWorld): SessionRow | undefined =>
  sessionRows(box.store, session)[0];
const question = { run: 'needs_you', why: 'question' } as const;
const toOperator = { kind: 'question', needs: 'operator', status: 'Which colour?' } as const;
const asked = { reportNeeds: 'operator', reportKind: 'question', reportStatus: 'Which colour?' };

test.each([
  ['only says something', []],
  ['goes on with its work', [begins('two'), ends('two')]],
])('the row keeps the words of an open question: it %s', async (_, work) => {
  const world = await warnedWorld();
  const { box, session, id, tell, waits, warning } = world;
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), ...answers('Which colour shall I take?'), worked([id]));
  await box.turns(session, 1);
  const asks = 'Which colour shall I take?';
  expect(rowOf(world)).toMatchObject({ asks, state: question });
  // With another model, which is written at once in any other turn.
  tell(opened, read(warning()), { kind: 'answering', model: 'small' });
  expect(rowOf(world)).toMatchObject({ asks, state: question });
  tell(...work, ...answers('Noted.'), worked([warning()]));
  await box.turns(session, 2);
  expect(rowOf(world)).toMatchObject({ asks, state: question });
});

test('the same if it is cut once it said something', async () => {
  const world = await warnedWorld();
  const { box, session, id, tell, waits, warning } = world;
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), ...answers('Which colour shall I take?'), worked([id]));
  await box.turns(session, 1);
  waits();
  tell(opened, read(warning()), ...answers('Noted.'), died);
  await box.turns(session, 2);
  expect(rowOf(world)).toMatchObject({ asks: 'Which colour shall I take?', state: question });
});

test('the row keeps what a question by report says, and a turn after that takes its place', async () => {
  const world = await reporting(toOperator);
  const { box, session, id, tell, warning, report } = world;
  await report();
  tell(ends('one'), worked([id]));
  await box.turns(session, 1);
  expect(rowOf(world)).toMatchObject(asked);
  tell(opened, read(warning()));
  expect(rowOf(world)).toMatchObject(asked);
  tell(...answers('Noted.'), worked([warning()]));
  await box.turns(session, 2);
  expect(rowOf(world)).toMatchObject({ ...asked, state: question });
});

test('if that turn fails, the question stays, and its manager hears nothing new', async () => {
  const world = await reporting({ ...toOperator, needs: 'manager' });
  const { box, session, id, tell, warning, report } = world;
  await report();
  tell(ends('one'), worked([id]), opened, read(warning()), failed([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([{ kind: 'question' }]);
  expect(rowOf(world)).toMatchObject({ ...asked, reportNeeds: 'manager', state: question });
});

test.each([
  ['at once', []],
  ['after some work', [begins('two'), ends('two')]],
])('a question that it only writes in that turn reaches its manager: %s', async (_, work) => {
  const world = await reporting();
  const { box, session, id, tell, warning, report } = world;
  await report();
  tell(ends('one'), worked([id]), opened, read(warning()), ...work);
  const status = 'Shall I delete the old folder?';
  tell(...answers(status), worked([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([
    { kind: 'done', status: 'All of it.' },
    { code: 'no_report', needs: 'manager', status },
  ]);
  const row = { asks: status, reportKind: 'stopped', reportNeeds: 'manager', reportStatus: status };
  expect(rowOf(world)).toMatchObject({ ...row, state: question });
});

test('one that it wrote before is not reported again if it asks nothing in that turn', async () => {
  const world = await reporting();
  const { box, session, id, tell, warning } = world;
  const status = 'Shall I delete the old folder?';
  tell(ends('one'), ...answers(status), worked([id]), opened, read(warning()));
  tell(...answers('Noted.'), worked([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([{ code: 'no_report', status }]);
  expect(rowOf(world)).toMatchObject({ asks: status, reportStatus: status, state: question });
});

test('a Stop that comes just as that turn ends is told', async () => {
  const world = await reporting();
  const { box, session, id, tell, warning, report } = world;
  await report();
  tell(ends('one'), worked([id]), opened, read(warning()));
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  tell(...answers('Noted.'), worked([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([{ kind: 'done' }, { code: 'stopped' }]);
});

// Its manager knows that its turn failed. Then it opened one for the warning.
const afterFailure = async (): ReturnType<typeof reporting> => {
  const world = await reporting();
  const { box, session, id, tell, warning } = world;
  tell(ends('one'), failed([id]));
  await box.turns(session, 1);
  expect(box.bodies('report', session)).toMatchObject([{ code: 'failed' }]);
  tell(opened, read(warning()));
  return world;
};

test('after a turn that failed, work that it does in it is asked for and told', async () => {
  const { box, session, tell, warning, asked: askedFor } = await afterFailure();
  expect(askedFor()).toBeUndefined();
  tell(begins('two'), ends('two'), ...answers('All is painted now.'));
  expect(askedFor()).toContain('This turn has no report yet.');
  tell(worked([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([
    { code: 'failed' },
    { code: 'no_report', status: 'All is painted now.' },
  ]);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('if it fails at work again, that is told as well', async () => {
  const { box, session, tell, warning } = await afterFailure();
  tell(begins('two'), ends('two'), failed([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([{ code: 'failed' }, { code: 'failed' }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
});

test('if it only notes the warning after a failure, it stays failed', async () => {
  const { box, session, tell, warning } = await afterFailure();
  tell(...answers('Noted.'), worked([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
});

test('while the service is long out, an answer in that turn does not say that it is at work', async () => {
  const { box, session, id, given, gave, tell, waits, later, warning } = await warnedWorld();
  tell(out([id]));
  await box.turns(session, 1);
  later(3 * 60 * 60_000);
  await gave(2);
  tell(opened, begins('one'));
  waits(cutsAt);
  tell(ends('one'), out(given.slice(1, 2).map((one) => one.id)));
  await box.turns(session, 2);
  const stuck = { run: 'needs_you', why: 'service' };
  expect(box.state(session)).toMatchObject(stuck);
  tell(opened, read(warning()), ...answers('Noted.'));
  expect(box.state(session)).toMatchObject(stuck);
});

test('what it cost is kept if it is cut', async () => {
  const hand = handAgent({ takeUsage: () => Promise.resolve([used]) });
  const wait: { until?: number } = {};
  const { box, sleep } = await awayWorld(hand.agent, { cutsAt: () => wait.until });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, read(id), begins('one'));
  wait.until = cutsAt;
  box.sessions.look();
  const warnings = hand.given.slice(1).map((one) => one.id);
  hand.tell(ends('one'), worked([id]), opened, ...warnings.map((one) => read(one)));
  sleep(2 * awayTimes.day);
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({
    how: 'cut',
    read: warnings,
    usage: [{ input: 10, output: 5 }],
  });
});
