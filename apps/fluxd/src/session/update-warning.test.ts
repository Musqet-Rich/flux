import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import { begins, cutsAt, ends, read, reporting, warnedWorld } from '../../test/warned-world.ts';

// What an agent is told in its turn before an update cuts it (ADR 0069, point 15).

test('an agent in a tool call is told at once, and reads it in the same turn', async () => {
  const { box, session, id, given, tell, waits, warnings, warning } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  expect(given).toHaveLength(2);
  expect(given[1]?.text).toBe(
    'This is from Flux, and needs no answer. Flux on this computer is about to be updated. If your turn still runs at 14:32, or sooner if the operator says so, it is cut: commands, subagents and background work end. Files stay. Go on with your work, and do not end your turn for this. Write down now what only you or your subagents know, and begin nothing long. After a cut Flux or the operator tells you how it goes on. If you still run after 14:33, the update did not happen.',
  );
  const turn = box.state(session)?.turn?.id;
  expect(warnings()).toMatchObject([{ from: 'flux', mode: 'steer', status: 'given', turn }]);
  expect(box.bodies('msg.user', session).at(-1)).toMatchObject({
    id: warning(),
    from: 'flux',
    turn,
  });
  tell(ends('one'), read(warning()), ended([id, warning()]));
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ read: [id, warning()] }]);
  expect(box.queue(session)).toEqual([]);
});

test('without a tool it is told at the next one, and never if none comes', async () => {
  const { box, given, tell, waits } = await warnedWorld();
  tell(begins('early'), ends('early'));
  waits(cutsAt);
  tell({ kind: 'text', text: 'I think.' });
  box.sessions.look();
  expect(given).toHaveLength(1);
  tell(begins('one'));
  expect(given).toHaveLength(2);

  const other = await warnedWorld();
  other.waits(cutsAt);
  other.tell({ kind: 'text', text: 'I think.' }, ended([other.id]));
  await other.box.turns(other.session, 1);
  expect(other.warnings()).toEqual([]);
});

test('it is told once for each update, however many tools it uses', async () => {
  const { box, given, tell, waits } = await warnedWorld();
  tell(begins('one'));
  waits(cutsAt);
  tell(ends('one'), begins('two'), begins('three'));
  box.sessions.look();
  expect(given).toHaveLength(2);
  // That one did not happen, and another comes.
  waits();
  tell(ends('two'));
  waits(cutsAt + 60_000);
  expect(given).toHaveLength(3);
  expect(given[2]?.text).toContain('14:33');
});

test('a tool of a subagent does not count, and the one that waits for the subagent does', async () => {
  const { given, tell, waits } = await warnedWorld();
  // As of one in the background, whose own tool call is over.
  tell(begins('task'), ends('task'), begins('inner', 'task'));
  waits(cutsAt);
  tell(begins('another', 'task'));
  expect(given).toHaveLength(1);
  tell(begins('waits'));
  expect(given).toHaveLength(2);
});

test('nobody is told while no update waits, nor in a turn that is being stopped', async () => {
  const stopped = Promise.withResolvers<void>();
  const { box, session, given, tell, waits } = await warnedWorld({
    hand: handAgent({ stop: () => stopped.promise }),
  });
  tell(begins('one'));
  box.sessions.look();
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  waits(cutsAt);
  tell(begins('two'));
  expect(given).toHaveLength(1);
  stopped.resolve();
  await box.turns(session, 1);
});

test('what the operator steers goes before it', async () => {
  const { box, session, given, tell, waits } = await warnedWorld();
  tell(begins('one'));
  const steer = box.send(session, 'steer', 'steer');
  waits(cutsAt);
  expect(given[1]?.id).toBe(steer);
  expect(given[2]?.text).toContain('about to be updated');
});

test('unread, it is no reason to leave the question for a report to a later turn', async () => {
  const { asked } = await reporting();
  expect(asked()).toContain('This turn has no report yet.');
});

test('a report that was made before it was read still counts, and the agent is not asked again', async () => {
  const { box, session, id, tell, warning, asked, report } = await reporting();
  await report();
  tell(ends('one'), read(warning()));
  expect(asked()).toBeUndefined();
  tell(ended([id, warning()]));
  await box.turns(session, 1);
  expect(box.bodies('report', session)).toMatchObject([{ kind: 'done', status: 'All of it.' }]);
});

test('if it cannot be written the turn goes on, and the next tool tries it again', async () => {
  const { around, free } = refusingStore('"what":"update"');
  const { box, given, tell, waits } = await warnedWorld({ around });
  tell(begins('one'));
  waits(cutsAt);
  expect(given).toHaveLength(1);
  expect(box.troubles).toHaveLength(1);
  free();
  tell(begins('two'));
  expect(given).toHaveLength(2);
});

test('an agent that takes no steers is not told', async () => {
  const hand = handAgent();
  const { features } = hand.agent;
  const agent = { ...hand.agent, features: { ...features, steer: false } };
  const { given, tell, waits } = await warnedWorld({ hand: { ...hand, agent } });
  tell(begins('one'));
  waits(cutsAt);
  expect(given).toHaveLength(1);
});

test('after a sleep it is told only once the box has looked at what that means', async () => {
  let waking: Promise<void> | undefined;
  const { box, given, tell, waits } = await warnedWorld({ waking: () => waking });
  waits(cutsAt);
  waking = Promise.resolve();
  tell(begins('one'));
  expect(given).toHaveLength(1);
  waking = undefined;
  box.sessions.look();
  expect(given).toHaveLength(2);
});
