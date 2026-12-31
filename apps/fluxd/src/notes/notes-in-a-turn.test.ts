import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { cardWorld } from '../../test/card-world.ts';
import { notesOf } from './notes-of.ts';

test('what it still notes in the turn in which its role ended is written as well', async () => {
  const { box, session, direct, begin, end } = await cardWorld();
  direct(session);
  await begin('go on');
  direct(null);
  box.sessions.look();
  writeFileSync(`${box.folder}/notes/${session}.md`, 'late');
  end();
  await box.sessions.close();
  expect(notesOf(box.store, session)).toBe('late');
});

test('and it is written also if its next message comes before the hour is over', async () => {
  const { box, session, direct, begin, end, say } = await cardWorld();
  const note = (text: string): void => {
    writeFileSync(`${box.folder}/notes/${session}.md`, text);
  };
  direct(session);
  await begin('go on');
  note('first');
  direct(null);
  box.sessions.look();
  expect(notesOf(box.store, session)).toBe('first');
  note('for my successor');
  end();
  expect(await say('thanks')).toContain('You have no role in a team any more');
  await box.sessions.close();
  expect(notesOf(box.store, session)).toBe('for my successor');
});

test('what an agent noted in a turn that fluxd cuts by ending is written', async () => {
  const { box, session, direct, begin } = await cardWorld();
  direct(session);
  await begin('go on');
  writeFileSync(`${box.folder}/notes/${session}.md`, 'half way');
  await box.sessions.close();
  expect(notesOf(box.store, session)).toBe('half way');
});
