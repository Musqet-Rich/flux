import { beforeEach, expect, test } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import type { Person } from '../../test/people.ts';
import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { Box } from '../open-box.ts';
import { openBox } from '../open-box.ts';
import { membersCommand } from './members-command.ts';
import { moment } from './moment.ts';
import { terminalServer } from './terminal-server.ts';

const [a, t, c] = await Promise.all([person(), person(), person()]);
const start = new Date(2026, 11, 20, 9, 30).getTime();
const day = 86_400_000;

let folder = '';
let box: Box;
let time = start;
beforeEach(async () => {
  folder = await tempFolder();
  time = start;
  box = await openBox(folder, () => time);
  const close = await terminalServer({
    folder,
    run: (command, terminal) => {
      const id = command.type === 'members' ? command.id : undefined;
      membersCommand(terminal, box.members, box.id, id);
      return Promise.resolve();
    },
    fault: () => {},
  });
  return () => {
    close();
    box.close();
  };
});

const add = async (one: Person, name?: string): Promise<void> => {
  time += day;
  await box.members.add({ key: one.key, type: 'full', name });
};
const bring = async (from: Person, ...texts: string[]): Promise<void> => {
  time += day;
  await box.members.take([{ from: from.id, texts }]);
};
const shown = async (...id: string[]): Promise<string> => {
  const at = atTerminal(folder, 'members', ...id);
  await at.code;
  return at.screen();
};

test('shows all, the newest first, with what each came through and when', async () => {
  await add(a, 'Attic\u202E');
  await bring(a, added(c, a, { type: 'app', name: 'Phone' }));
  expect(await shown()).toBe(
    [
      `"Phone", app, added through "Attic", first heard of ${moment.write(start + 2 * day)}`,
      `    id ${c.id}`,
      `"Attic", full box, added through this box, first heard of ${moment.write(start + day)}`,
      `    id ${a.id}`,
      `this box, full box, first heard of ${moment.write(start)}`,
      `    id ${box.id}`,
      '',
    ].join('\n'),
  );
});

// The example of 3-security, 2.4.
test('shows who named whom, with the id that settles it, and counts those that are removed', async () => {
  await add(a, 'Attic');
  await add(t, 'Thief');
  await add(c, 'Cellar');
  await box.members.take([
    { from: c.id, texts: [removed(t)] },
    { from: t.id, texts: [removed(a)] },
  ]);
  const text = await shown();
  expect(text).toContain(`id ${a.id}\n    Refused: "Thief" (id ${t.id}) says that it was removed.`);
  expect(text).toMatch(/\n\nRemoved for good: 1\n$/u);
  box.members.remove(t.id);
  const after = await shown();
  expect(after).not.toContain('Refused');
});

test('shows who came only through what is removed', async () => {
  await add(t);
  await bring(t, added(c, t));
  box.members.remove(t.id);
  expect(await shown()).toContain(`id ${c.id}\n    Refused: it was added only through`);
});

test.each([
  '"',
  "''",
  '\u201D',
  '\u201C',
  '\uFF02',
  '\u2033',
  '\u02BA',
  '\u05F4',
  '\u02F6',
  '\u2E42',
  '\u{1F677}',
  '\u2019\u2019',
  "'\u2019",
  '\u2032\u2032',
])('what looks like a quote in a name does not end it: %s', async (quote) => {
  await add(a, `Phone${quote}, app, added through this box`);
  expect(await shown()).toContain(`"Phone', app, added through this box", full box, added through`);
});

test('names no more than three, first this box and those known longest', async () => {
  await add(a, 'Attic');
  await add(c, 'Cellar');
  await add(t, 'Thief');
  const thieves = await Promise.all(Array.from({ length: 100 }, () => person()));
  const name = 'N'.repeat(200);
  await bring(t, ...thieves.map((one) => added(one, t, { name })));
  // All say that they let the cellar in too.
  time += day;
  await box.members.take(thieves.map((one) => ({ from: one.id, texts: [added(c, one)] })));
  // And then all accuse each other, the attic and the cellar. So the attic is not believed either.
  time += day;
  const all = [a, c, ...thieves];
  await box.members.take([
    { from: a.id, texts: [removed(c)] },
    ...thieves.map((one) => ({
      from: one.id,
      texts: all.filter((other) => other !== one).map((other) => removed(other)),
    })),
  ]);
  const text = await shown();
  expect(text).toMatch(
    /^"Cellar", full box, added through this box, "N{200}", "N{200}" and 98 more, first heard/mu,
  );
  expect(text).toContain(`id ${c.id}\n    Refused: "Attic" (id ${a.id}), "${name}" (id `);
  expect(text).toMatch(/\(id [\w-]{22}\) and 98 more say that it was removed/u);
  expect(Math.max(...text.split('\n').map((line) => line.length))).toBeLessThan(1000);
});

test('a single mark stays in a name', async () => {
  await add(a, 'Rich\u2019s 5\u2032 `box`');
  expect(await shown()).toContain('"Rich\u2019s 5\u2032 `box`", full box');
});

test('this box comes first of those who let one in, also if its clock went back', async () => {
  await add(a, 'Attic');
  await add(c);
  time = start - 10 * day;
  const early = await Promise.all(Array.from({ length: 5 }, () => person()));
  await bring(a, ...early.map((one) => added(one, a)));
  await box.members.take(early.map((one) => ({ from: one.id, texts: [added(c, one)] })));
  const text = await shown();
  expect(text.match(/`.* names all/gu)).toEqual([`\`fluxd members ${c.id}\` names all`]);
  expect(text).toMatch(
    new RegExp(`^${c.id}, full box, added through this box, .* and 3 more, `, 'mu'),
  );
});

test('says where names are left out, and shows all of them for one id', async () => {
  await add(a, 'Attic');
  await add(c, 'Cellar');
  const early = await Promise.all([person(), person(), person()]);
  await bring(a, ...early.map((one) => added(one, a, { name: 'Early' })));
  await add(t, 'Real');
  // Each of them is named itself, so that none is believed.
  const accuse = (people: readonly Person[]): Promise<unknown> =>
    box.members.take([
      { from: a.id, texts: [...early, t].map((one) => removed(one)) },
      ...people.map((one) => ({ from: one.id, texts: [removed(c), removed(a)] })),
    ]);
  await accuse(early);
  const three = await shown();
  expect(three.match(/names all/gu)).toEqual(null);
  await accuse([...early, t]);
  const four = await shown();
  // The real one is the fourth: hidden, but not without a word.
  expect(four).not.toContain(`"Real" (id ${t.id})`);
  expect(four).toContain(`\`fluxd members ${c.id}\` names all.`);
  const one = await shown(c.id);
  expect(one).toContain(
    `\n\nAdded through:\n    this box (id ${box.id})\n\nSaid to be removed by:\n`,
  );
  expect(one.match(/^    "\w+" \(id .*\)$/gmu)?.toSorted()).toEqual(
    [`    "Real" (id ${t.id})`, ...early.map(({ id }) => `    "Early" (id ${id})`)].toSorted(),
  );
});

test('shows one that is removed, and refuses one it does not know', async () => {
  await add(a, 'Attic');
  box.members.remove(a.id);
  expect(await shown(a.id)).toContain(`id ${a.id}\n    Removed for good.`);
  const at = atTerminal(folder, 'members', t.id);
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toContain(`there is no member ${t.id}`);
});
