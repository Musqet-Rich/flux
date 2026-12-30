import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { failingLog } from '../../test/failing-log.ts';
import { mortalBox } from '../../test/mortal-box.ts';
import { openedUnder, openingLead } from '../../test/opening-lead.ts';
import { readIn } from '../../test/read-in.ts';
import { runningBox } from '../../test/running-box.ts';
import type { Script, Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Draft } from '../log/log-store.ts';

const opens = (title: string): Step => ({
  do: 'call',
  tool: 'flux_open',
  input: { title, message: 'Do this.' },
});
const script: Script = byText({ go: [opens('One')] });
const told = 'In that turn you had asked for these sessions already';

const has = (kind: string) => (drafts: readonly Draft[]) =>
  drafts.some((one) => one.kind === kind && !JSON.stringify(one.body).includes('app:'));
const isOrder = has('command');
const isOpening = (drafts: readonly Draft[]): boolean =>
  has('session.created')(drafts) && JSON.stringify(drafts).includes('"One"');

// What was opened by the time that the agent has carried on, and what it was told of it.
const afterDeath = async (
  isIt: (drafts: readonly Draft[]) => boolean,
  when: 'before' | 'after',
): Promise<{ opened: string[]; carryOn: string }> => {
  const lives = [failingLog.deadFrom(isIt, when)];
  const mortal = await mortalBox(scriptedAgent(script), (store) => lives.shift()?.(store) ?? store);
  const lead = openingLead(mortal.box(), 'go');
  await expect.poll(() => mortal.box().troubles.length).toBeGreaterThan(0);
  await mortal.killAndStart();
  const box = mortal.box();
  await box.turns(lead, 2);
  const [, carryOn = ''] = readIn(box, lead).map(([text]) => text);
  return { opened: openedUnder(box, lead), carryOn };
};

test('fluxd dies before the order is on the disk: nothing is opened', async () => {
  const { opened, carryOn } = await afterDeath(isOrder, 'before');
  expect(opened).toEqual([]);
  expect(carryOn).toContain('carry on');
  expect(carryOn).not.toContain(told);
});

// The next fluxd does what waits before it carries on, so the agent hears the id each time.
test.each([
  ['once the order is on the disk', isOrder, 'after'],
  ['just before it is done', isOpening, 'before'],
  ['once it is done', isOpening, 'after'],
] as const)('fluxd dies %s: one is opened, and the agent is told so', async (_, isIt, when) => {
  const { opened, carryOn } = await afterDeath(isIt, when);
  expect(opened).toEqual(['One']);
  expect(carryOn).toContain(`${told}, so do not open them a second time: "One" (open, its id is `);
});

test('an agent that dies in its turn hears what it had opened in that one, and no more', async () => {
  const steps = byText({
    go: [opens('Earlier')],
    more: [opens('One'), opens('Two'), { do: 'crash' }],
  });
  const box = await runningBox(scriptedAgent(steps));
  const lead = openingLead(box, 'go');
  await box.turns(lead, 1);
  box.store.append([{ kind: 'setting', body: { name: 'team-limit', value: 2 } }]);
  box.send(lead, 'more');
  await box.turns(lead, 3);
  const [, , carryOn = ''] = readIn(box, lead).map(([text]) => text);
  expect(carryOn).toMatch(
    /do not open them a second time: "One" \(open, its id is [\w-]+\), "Two" \(refused, so it is not open\)\. A command/u,
  );
  expect(carryOn).not.toContain('Earlier');
  expect(openedUnder(box, lead)).toEqual(['Earlier', 'One']);
});

test('one that was stopped after it had opened a session hears of it when it is to go on', async () => {
  const { promise: until } = Promise.withResolvers<void>();
  const steps = byText({ go: [opens('One'), { do: 'wait', until }] });
  const box = await runningBox(scriptedAgent(steps));
  const lead = openingLead(box, 'go');
  await box.until(() => openedUnder(box, lead).length === 1);
  box.command('session.stop', { turn: await box.running(lead) }, { to: lead });
  await box.turns(lead, 1);
  box.command('session.continue', {}, { to: lead });
  await box.turns(lead, 2);
  const [, carryOn = ''] = readIn(box, lead).map(([text]) => text);
  expect(carryOn).toContain(`${told}, so do not open them a second time: "One" (open, its id is `);
});

test('of very many the first twenty are named', async () => {
  const many = Array.from({ length: 22 }, (_, at) => opens(`No. ${String(at)}`));
  const box = await runningBox(scriptedAgent(byText({ go: [...many, { do: 'crash' }] })));
  const lead = openingLead(box, 'go');
  await box.turns(lead, 2);
  const [, carryOn = ''] = readIn(box, lead).map(([text]) => text);
  expect(carryOn).toContain('"No. 19" (refused, so it is not open), and 2 more.');
});
