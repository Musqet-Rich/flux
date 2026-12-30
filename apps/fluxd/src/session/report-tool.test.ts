import { expect, test } from 'vitest';

import { cardWorld, type CardWorld } from '../../test/card-world.ts';
import type { ToolAnswer } from '../agent/agent.ts';

const report = { kind: 'progress', needs: 'none', status: 'Half of it.', next: 'The rest.' };
const toLead = ({ add }: Pick<CardWorld, 'add'>): string => add('its lead', 'director');

const use = async (
  { started }: CardWorld,
  input: unknown,
  isSubagent = false,
): Promise<ToolAnswer | undefined> => started()?.tools?.call('flux_report', input, isSubagent);
const reports = ({ box, session }: CardWorld): object[] => box.bodies('report', session);

test('the last report of a turn counts, and is written once the turn ends', async () => {
  const world = await cardWorld(toLead);
  await world.begin('one');
  expect(await use(world, { ...report, kind: 'question' })).toEqual({
    text: 'Noted. It is written down when the turn ends. A later one in this turn takes its place.',
    failed: false,
  });
  expect((await use(world, { ...report, status: ' Half of it.\n' }))?.text).toContain(
    'in place of the one from before in this turn',
  );
  expect(reports(world)).toEqual([]);
  world.end();
  const turn = world.box.state(world.session)?.turn?.id;
  const id = expect.any(String) as unknown;
  expect(reports(world)).toEqual([{ ...report, id, turn }]);
  // The next turn has one of its own.
  await world.begin('two');
  expect((await use(world, { kind: 'done', needs: 'operator', status: 'Done.' }))?.text).toMatch(
    /^Noted\. /u,
  );
  world.end();
  expect(reports(world)).toHaveLength(2);
  expect(reports(world)[1]).toMatchObject({ kind: 'done', needs: 'operator', next: null });
});

test.each([
  ['no kind', { kind: undefined }, '`kind` has to be one of: progress, done, blocked, question.'],
  ['a kind of its own', { kind: 'stopped' }, '`kind` has to be'],
  ['no needs', { needs: 'you' }, '`needs` has to be one of: none, manager, operator.'],
  ['no status', { status: ' ' }, '`status` has to be text'],
  ['a status that is no text', { status: 7 }, '`status` has to be text'],
  ['a next that is no text', { next: ['a'] }, '`next` has to be text, or left out.'],
  ['4,001 characters', { status: 'x'.repeat(3992) }, 'has 4001 characters, `status` and `next`'],
])('a report with %s is refused, and one from before stands', async (_, wrong, words) => {
  const world = await cardWorld(toLead);
  await world.begin('one');
  await use(world, report);
  const answer = await use(world, { ...report, ...wrong });
  expect(answer).toMatchObject({ failed: true });
  expect(answer?.text).toMatch(/^Nothing was noted\./u);
  expect(answer?.text).toContain(words);
  world.end();
  expect(reports(world)).toMatchObject([report]);
});

test('4,000 characters are kept whole', async () => {
  const world = await cardWorld(toLead);
  await world.begin('one');
  const status = 'x'.repeat(4000 - report.next.length);
  expect(await use(world, { ...report, status })).toMatchObject({ failed: false });
  world.end();
  expect(reports(world)).toMatchObject([{ status, next: report.next }]);
});

test('only the agent of a session that reports to somebody can', async () => {
  const world = await cardWorld(toLead);
  await world.begin('one');
  expect((await use(world, report, true))?.text).toContain('Only the agent of the session itself');
  world.end();
  expect(reports(world)).toMatchObject([{ code: 'no_report' }]);
  // Not in time.
  expect((await use(world, report))?.text).toContain('Not now');
});

test.each<[string, (world: CardWorld) => void]>([
  ['an ordinary session', () => {}],
  [
    'the Director',
    ({ direct, session }) => {
      direct(session);
    },
  ],
])('%s is not shown it, and refused', async (_, make) => {
  const world = await cardWorld();
  make(world);
  await world.begin('one');
  const names = world.started()?.tools?.list.map(({ name }) => name);
  expect(names).toContain('flux_worktree');
  expect(names).not.toContain('flux_report');
  expect(await use(world, report)).toEqual({
    text: 'This session reports to nobody, so nothing was noted. Say it in the chat.',
    failed: true,
  });
  expect(world.started()?.atEnd).toBeUndefined();
  world.end();
  expect(reports(world)).toEqual([]);
});

test.each([
  ['the Director', () => 'director'],
  ['a Lead', toLead],
])('one that reports to %s is shown it', async (_, manager) => {
  const world = await cardWorld(manager);
  await world.begin('one');
  expect(world.started()?.tools?.list.map(({ name }) => name)).toContain('flux_report');
});
