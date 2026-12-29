import { expect, test, vi } from 'vitest';

import { keepAll, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { Question } from '../connection/seam.ts';

// What the operator is asked, and what their word is worth (3-security, 2.4).

const three = async () => {
  const made = await world(3, false);
  const [first, one, two] = made.boxes as [ScriptedBox, ScriptedBox, ScriptedBox];
  await made.home.take(first.records, first.id);
  return { ...made, first, one, two };
};
const asked = (questions: readonly Question[]): string[] =>
  questions.map(({ is, member }) => `${is} ${member.id}`);
const newest = (texts: readonly string[], { id }: { id: string }): string | undefined =>
  texts.findLast((text) => text.includes(`"id":"${id}"`));

test('a member that is named as removed is asked about once, and not as a new one too', async () => {
  const { home, first, one, two } = await three();
  await home.take([remove(two)], first.id);
  expect(asked(home.questions.now())).toEqual([`named ${two.id}`, `new ${one.id}`]);
});

test('a box that the operator removed is not shown among those that name another', async () => {
  const { home, first, one, two } = await three();
  await home.take([remove(two)], first.id);
  await home.take([remove(two)], one.id);
  const by = [first, one].map(({ id }) => ({ id, type: 'full', name: undefined }));
  expect(home.questions.now()[0]).toMatchObject({ is: 'named', by });
  home.answer({ is: 'remove', member: one.id });
  expect(home.questions.now()[0]).toMatchObject({ is: 'named', by: by.slice(0, 1) });
});

test('whom the operator keeps stays, also if a box says that this app was removed', async () => {
  const { home, first, one, two } = await three();
  const phone = await person();
  await home.take([add(phone, 'app', one)], one.id);
  keepAll(home, [one, two, phone]);
  home.words(first.id);
  home.answer({ is: 'remove', member: one.id });
  await home.take([JSON.stringify({ kind: 'remove', id: home.id })], two.id);
  expect(home.members.now().map(({ id }) => id)).toContain(phone.id);
});

test('a member is kept with the newest name it has', async () => {
  const { home, first, one } = await three();
  const phone = await person();
  const texts = ['Old', 'New'].map((name, time) => add(phone, 'app', one, { name, time }));
  await home.take(texts, first.id);
  keepAll(home, [phone]);
  expect(newest(home.words(first.id), phone)).toContain('"name":"New"');
});

test('a line that is over hears of no more answers', async () => {
  const { home, seam } = await three();
  const stop = vi.fn<() => void>();
  vi.spyOn(home, 'onAnswer').mockReturnValue(stop);
  const line = seam.open(listen());
  expect(stop).not.toHaveBeenCalled();
  line.close();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('in a dispute a box that would get no work comes last, also after one that had its turn', async () => {
  const { home, first, one, two } = await three();
  home.used(one.id);
  home.hadTurn(first.id);
  expect(home.boxes().map(({ id }) => id)).toEqual([one.id, two.id, first.id]);
  await home.take([remove(two)], one.id);
  expect(home.boxes().map(({ id }) => id)).toEqual([first.id, one.id]);
});

test('an app that was removed asks nothing any more', async () => {
  const { home, first, one, two } = await three();
  home.removed(first.id);
  expect(asked(home.questions.now())).toEqual([`new ${one.id}`, `new ${two.id}`]);
  home.removed(one.id);
  home.removed(two.id);
  expect(home.questions.now()).toEqual([]);
});

test('the word of a box on itself counts once the operator has vouched for it', async () => {
  const { home, box } = await world(1, false);
  const own = await person();
  await home.take([add(own, 'full', own)], own.id);
  expect(home.boxes().map(({ id }) => id)).toEqual([box.id]);
  keepAll(home, [own]);
  expect(home.boxes().map(({ id }) => id)).toEqual([box.id, own.id]);
});
