import { beforeEach, expect, test, vi } from 'vitest';

import type { AtTerminal } from '../../test/at-terminal.ts';
import { atTerminal } from '../../test/at-terminal.ts';
import type { Person } from '../../test/people.ts';
import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { whenListIsFull } from '../../test/when-list-is-full.ts';
import type { Box } from '../open-box.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { openBox } from '../open-box.ts';
import { moment } from './moment.ts';
import { removeCommand } from './remove-command.ts';
import { terminalServer } from './terminal-server.ts';

// This box, an old box, the one that is lost, and what came later: a machine of the thief through
// the lost one, and a phone through this box.
const [old, lost, late, phone, other] = await Promise.all([
  person(),
  person(),
  person(),
  person(),
  person(),
]);
const start = new Date(2026, 11, 20, 9, 30).getTime();
const day = 86_400_000;
const lostAt = moment.write(start + 2.5 * day);

let folder = '';
let box: Box;
let time = start;
let told: string[];
let ended: Promise<void>;
beforeEach(async () => {
  folder = await tempFolder();
  time = start;
  told = [];
  box = await openBox(folder, () => time);
  for (const [one, name] of [
    [old, 'Old'],
    [lost, 'Lost'],
  ] as const) {
    time += day;
    // eslint-disable-next-line no-await-in-loop -- in this order
    await box.members.add({ key: one.key, type: 'full', name });
  }
  time += day;
  await box.members.take([{ from: lost.id, texts: [added(late, lost, { name: 'Late' })] }]);
  time += day;
  await box.members.add({ key: phone.key, type: 'app', name: 'Phone' });
  time += day;
  const close = await terminalServer({
    folder,
    run: (command, terminal) => {
      ended = removeCommand(terminal, command.type === 'remove' ? command.id : '', {
        self: box.id,
        members: box.members,
        tell: (news) => {
          told.push(...news.for(old.id));
        },
        now: () => time,
      });
      return ended;
    },
    fault: (error) => {
      told.push(String(error));
    },
  });
  return () => {
    close();
    box.close();
  };
});

const remove = (id: string): AtTerminal => atTerminal(folder, 'members', 'remove', id);
const now = (...people: readonly Person[]): string[] =>
  people.map(({ id }) => box.members.standing(id));
const said = (): string[] =>
  told.map((text) => {
    const { kind, id } = JSON.parse(text) as { kind: string; id: string };
    return `${kind} ${id}`;
  });
const since = 'if it is not: ';
const ticks = 'if it is right: ';
const sure = '(yes/no) ';

test('ticks what this box first heard of since the loss, and removes what is ticked', async () => {
  const at = remove(lost.id);
  await at.answer(since, lostAt);
  const list = await at.until(ticks);
  expect(list.match(/^ .*\[.\] "\w+"/gmu)).toEqual([
    '  1 [x] "Phone"',
    '  2 [x] "Late"',
    '  3 [ ] "Old"',
  ]);
  expect(list).not.toContain(box.id);
  // The phone is the operator's own.
  at.type('1');
  expect((await at.until(ticks)).match(/\[.\]/gu)).toEqual(['[ ]', '[x]', '[ ]']);
  at.type('');
  expect(await at.until(sure)).toContain(
    '\nTo be removed:\n    "Lost"\n    "Late"\n\nRemove 2 for good? It cannot be undone.',
  );
  expect(now(lost, late)).toEqual(['served', 'served']);
  at.type('yes');
  expect(await at.code).toBe(0);
  expect(now(old, lost, late, phone)).toEqual(['served', 'removed', 'removed', 'served']);
  expect(said()).toEqual([`remove ${lost.id}`, `remove ${late.id}`]);
});

test('keeps what is not ticked, also if it came only through what is removed', async () => {
  const at = remove(lost.id);
  await at.answer(since, '');
  expect((await at.until(ticks)).match(/\[.\]/gu)).toEqual(['[ ]', '[ ]', '[ ]']);
  at.type('');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(old, lost, late, phone)).toEqual(['served', 'removed', 'served', 'served']);
  expect(said()).toEqual([`remove ${lost.id}`, `add ${late.id}`]);
  expect(at.screen()).toContain('Removed: "Lost"\nKept: "Late"\n');
});

test('ticks and unticks, and changes nothing on what is no number of the list', async () => {
  const at = remove(lost.id);
  await at.answer(since, '');
  await at.answer(ticks, '3, 1');
  expect((await at.until(ticks)).match(/\[.\]/gu)).toEqual(['[x]', '[ ]', '[x]']);
  for (const line of ['1 4', '0', '2 x', '1.0', '-1']) {
    at.type(line);
    // eslint-disable-next-line no-await-in-loop -- one after the other
    const again = await at.until(ticks);
    expect(again).toContain('Only numbers of the list');
    expect(again.match(/\[.\]/gu)).toEqual(['[x]', '[ ]', '[x]']);
  }
});

test('takes only a date that has been', async () => {
  const at = remove(lost.id);
  await at.answer(since, 'last week');
  expect(await at.until(since)).toContain('That is no date and time.');
  at.type(moment.write(time + day));
  expect(await at.until(since)).toContain('That is still to come.');
  at.type(moment.write(start + 3 * day));
  // Heard of in that very minute counts as since.
  expect((await at.until(ticks)).match(/\[.\]/gu)).toEqual(['[x]', '[x]', '[ ]']);
});

test('a no removes nothing', async () => {
  const at = remove(lost.id);
  await at.answer(since, lostAt);
  await at.answer(ticks, '');
  await at.answer(sure, 'no');
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain('Nothing was removed.');
  expect(now(lost, late)).toEqual(['served', 'served']);
  expect(told).toEqual([]);
});

test.each([
  { last: since, before: [] },
  { last: ticks, before: [since] },
  { last: sure, before: [since, ticks] },
])('neither does a terminal that goes away at "$last"', async ({ last, before }) => {
  const at = remove(lost.id);
  // eslint-disable-next-line no-await-in-loop -- one after the other
  for (const question of before) await at.answer(question, '');
  await at.until(last);
  at.leave();
  expect(await at.code).toBe(1);
  await ended;
  expect(now(lost, late)).toEqual(['served', 'served']);
  expect(told).toEqual([]);
});

test('refuses this box itself, and one that it does not know', async () => {
  const self = remove(box.id);
  expect(await self.code).toBe(1);
  expect(self.complaints[0]).toContain('this box cannot remove itself');
  const stranger = remove(other.id);
  expect(await stranger.code).toBe(1);
  expect(stranger.complaints[0]).toContain(`there is no member ${other.id}`);
  expect(now(other)).toEqual(['stranger']);
});

test('one that came while it was asked is neither removed nor kept, and it says so', async () => {
  const at = remove(lost.id);
  await at.answer(since, lostAt);
  await at.until(ticks);
  await box.members.take([{ from: lost.id, texts: [added(other, lost)] }]);
  at.type('');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(other)).toEqual(['unanswered']);
  expect(at.screen()).toContain('Others have come meanwhile.');
});

test('one that is removed already can be asked about again, to keep what came through it', async () => {
  box.members.remove(lost.id);
  expect(now(late)).toEqual(['unanswered']);
  const at = remove(lost.id);
  await at.answer(since, '');
  await at.answer(ticks, '');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(lost, late)).toEqual(['removed', 'served']);
});

test('what waits for an answer since another removal is not kept in passing', async () => {
  box.members.remove(lost.id);
  const at = remove(old.id);
  await at.answer(since, '');
  await at.answer(ticks, '');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(old, late)).toEqual(['removed', 'unanswered']);
});

test('settles a dispute', async () => {
  await box.members.take([
    { from: old.id, texts: [removed(lost)] },
    { from: lost.id, texts: [removed(old)] },
  ]);
  expect(now(old, lost)).toEqual(['dispute', 'dispute']);
  const at = remove(lost.id);
  await at.answer(since, '');
  await at.answer(ticks, '');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(old, lost)).toEqual(['served', 'removed']);
});

test('on a full disk it counts and the others hear of it, and it says what to do', async () => {
  const at = remove(lost.id);
  await at.answer(since, '');
  await at.answer(ticks, '3');
  await at.answer(ticks, '');
  await at.until(sure);
  await whenListIsFull(async () => {
    at.type('yes');
    expect(await at.code).toBe(1);
  });
  expect(now(old, lost, late)).toEqual(['removed', 'removed', 'unanswered']);
  expect(at.complaints[0]).toContain('could not be stored');
  expect(at.screen()).toMatch(
    new RegExp(`again:\\n\\n(?: .*\\n)*  fluxd members remove ${lost.id}\\n`, 'u'),
  );
  expect(at.screen()).not.toContain('Kept');
  expect(said()).toContain(`remove ${lost.id}`);
  // There is room again.
  const again = remove(lost.id);
  await again.answer(since, '');
  await again.answer(ticks, '');
  await again.answer(sure, 'yes');
  expect(await again.code).toBe(0);
  expect(now(late)).toEqual(['served']);
});

const removeOnly = async (id: string): Promise<AtTerminal> => {
  const at = remove(id);
  await at.answer(since, '');
  await at.answer(ticks, '');
  await at.answer(sure, 'yes');
  await at.code;
  return at;
};

test('one that came through somebody else too needs no new record', async () => {
  await box.members.take([{ from: old.id, texts: [added(late, old)] }]);
  await removeOnly(lost.id);
  expect(now(late)).toEqual(['served']);
  expect(said()).toEqual([`remove ${lost.id}`]);
});

test('says so if only the removal could not be stored', async () => {
  await whenListIsFull(async () => {
    const at = await removeOnly(phone.id);
    expect(at.complaints[0]).toContain('could not be stored');
  });
  expect(now(phone)).toEqual(['removed']);
});

test('says so if only what is kept could not be stored', async () => {
  vi.spyOn(box.members, 'keep').mockImplementationOnce(() => {
    throw new NotStoredError(true, undefined);
  });
  const at = await removeOnly(lost.id);
  expect(at.screen()).toContain(`run this again:\n\n  fluxd members remove ${lost.id}\n`);
  expect(now(lost, late)).toEqual(['removed', 'unanswered']);
});

test('at a limited box it says that it counts here only', async () => {
  expect((await removeOnly(lost.id)).screen()).not.toContain('limited');
  vi.spyOn(box.members, 'isFull').mockReturnValue(false);
  expect((await removeOnly(phone.id)).screen()).toContain('This is a limited box');
});

test('no number of members and no length of their names keeps a thief in', async () => {
  const thieves = await Promise.all(Array.from({ length: 1000 }, () => person()));
  const name = '\u{1F642}'.repeat(100);
  const texts = thieves.map((one) => added(one, lost, { name }));
  // Each also says that the old box was removed, so that its own lines grow too.
  await box.members.take([
    { from: lost.id, texts },
    ...thieves.map((one) => ({ from: one.id, texts: [removed(old)] })),
  ]);
  const at = remove(lost.id);
  await at.answer(since, lostAt);
  await at.answer(ticks, '');
  await at.answer(sure, 'yes');
  expect(await at.code).toBe(0);
  expect(now(old, lost)).toEqual(['served', 'removed']);
  expect(new Set(now(...thieves))).toEqual(new Set(['removed']));
});
