// @full-writes
import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import {
  begins,
  cutsAt,
  died,
  ends,
  opened,
  out,
  read,
  reporting,
  say,
  type WarnedWorld,
  warnedWorld,
} from '../../test/warned-world.ts';
import type { AgentHistory } from '../agent/agent.ts';

// The turn that an agent opens for the warning of an update that came too late for the one before.

const question = { run: 'needs_you', why: 'question' } as const;

// Its turn ended with a question to the operator, and the warning unread. Then it opened one for that.
const asking = async (options: Parameters<typeof warnedWorld>[0] = {}): Promise<WarnedWorld> => {
  const world = await warnedWorld(options);
  const { box, session, id, tell, waits, warning, later } = world;
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), say('Which colour shall I take?'), ended([id]));
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject(question);
  later(1000);
  tell(opened, read(warning()));
  return world;
};

test('the agent is not asked for a report of it, and its manager gets none', async () => {
  const { box, session, id, tell, warning, asked, report } = await reporting({ needs: 'manager' });
  await report();
  tell(ends('one'), ended([id]), opened, read(warning()));
  expect(asked()).toBeUndefined();
  tell(say('Noted.'), ended([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session)).toMatchObject([{ kind: 'done', needs: 'manager' }]);
});

test('a report that the agent makes in it by itself counts', async () => {
  const { box, session, id, tell, warning, report } = await reporting();
  tell(ends('one'), say('Which colour?'), ended([id]), opened, read(warning()));
  await report();
  tell(ended([warning()]));
  await box.turns(session, 2);
  expect(box.bodies('report', session).map(({ kind }) => kind)).toEqual(['stopped', 'done']);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('an open question stays one, and since when', async () => {
  const { box, session, tell, warning } = await asking();
  const before = box.state(session);
  expect(before).toMatchObject({ ...question, doing: 'turn' });
  tell(say('Noted.'), ended([warning()]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ ...question, doing: 'none', since: before?.since });
});

test('if the agent asks something in it, that is a question', async () => {
  const { box, session, id, tell, waits, warning } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), ended([id]), opened, read(warning()), say('Shall I stop my server?'));
  tell(ended([warning()]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject(question);
});

test('once it uses a tool it is at work, and then it stands as before', async () => {
  const { box, session, tell, warning } = await asking();
  tell(begins('two'));
  expect(box.state(session)).toMatchObject({ run: 'working', why: null });
  tell(ends('two'), ended([warning()]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject(question);
});

test('what somebody steers into it makes it a turn like any other', async () => {
  const { box, session, tell, warning } = await asking();
  const steer = box.send(session, 'Red.', 'steer');
  await rounds();
  tell(read(steer));
  expect(box.state(session)).toMatchObject({ run: 'working', why: null });
  tell(say('It is red.'), ended([warning(), steer]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('the same if only its end names that', async () => {
  const { box, session, tell, warning } = await asking();
  const steer = box.send(session, 'Red.', 'steer');
  await rounds();
  tell(say('It is red.'), ended([warning(), steer]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('once it read such a steer in it, it is asked for a report', async () => {
  const { box, session, id, tell, warning, asked } = await reporting();
  tell(ends('one'), ended([id]), opened, read(warning()));
  const steer = box.send(session, 'Red.', 'steer');
  await rounds();
  expect(asked()).toBeUndefined();
  tell(read(steer));
  expect(asked()).toContain('This turn has no report yet.');
});

test('if the service fails in it, nothing is lost and nothing is to go on', async () => {
  const { box, session, tell, warning } = await asking();
  tell(out([warning()]));
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject(question);
  expect(box.queue(session)).toEqual([]);
});

test('cut before it did anything, the session stands as before', async () => {
  const { box, session, given, tell, waits, warning } = await asking();
  waits();
  tell(died);
  await box.turns(session, 2);
  await rounds();
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'cut', read: [warning()] });
  expect(box.state(session)).toMatchObject({ ...question, doing: 'none' });
  expect(given).toHaveLength(2);
});

test('the same by the next fluxd, which finds it open', async () => {
  const { box, session } = await asking();
  await box.sessions.close();
  const hand = handAgent();
  const next = await runningBox(hand.agent, { in: box.folder, isUpdated: true });
  await next.turns(session, 2);
  await rounds();
  expect(next.state(session)).toMatchObject({ ...question, doing: 'none' });
  expect(hand.given).toEqual([]);
});

const nothingSure = { read: new Set<string>(), doubtful: true };
const history = (): Promise<AgentHistory> => Promise.resolve(nothingSure);

test('cut after it went on with its work, it carries on, whatever its history says', async () => {
  const { box, session, given, gave, tell, waits } = await asking({ history: () => nothingSure });
  tell(say('I go on.'), begins('two'), ends('two'));
  waits();
  tell(died);
  await gave(3);
  expect(given[2]?.text).toContain('Now carry on where you stopped.');
  expect(box.state(session)).toMatchObject({ run: 'working' });
});

test('the same by the next fluxd', async () => {
  const { box, session, tell } = await asking();
  tell(say('I go on.'), begins('two'), ends('two'));
  await box.sessions.close();
  const { agent, given, gave } = handAgent();
  const next = await runningBox({ ...agent, history }, { in: box.folder });
  await gave(1);
  expect(given[0]?.text).toContain('Now carry on where you stopped.');
  expect(next.state(session)).toMatchObject({ run: 'working' });
});

test('it does not start the count of "carry on" anew', async () => {
  const work = { kind: 'background', work: [{ id: 'b', description: 'npm run dev' }] } as const;
  const { box, session, id, given, gave, tell, waits, warning } = await warnedWorld();
  tell(work, ended([id]), died);
  waits();
  await gave(2);
  tell(opened, work, begins('one'));
  waits(cutsAt);
  const carryOn = given.slice(1, 2).map((one) => one.id);
  tell(ends('one'), ended(carryOn), opened, read(warning()), ended([warning()]));
  await box.turns(session, 3);
  waits();
  tell(died);
  await box.until(() => box.state(session)?.why === 'cut');
  expect(box.queue(session)).toEqual([]);
});
