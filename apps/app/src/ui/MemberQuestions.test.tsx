// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import { pairedStart } from '../../test/start-world.ts';
import type { Answer, Question } from '../connection/seam.ts';
import { watched } from '../connection/watched.ts';
import { MemberQuestions } from './MemberQuestions.tsx';
import { Start } from './Start.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

const [kitchen, attic] = [
  { id: 'k'.repeat(22), type: 'full', name: 'Kitchen' },
  { id: 'a'.repeat(22), type: 'full', name: 'Attic' },
] as const;
const isNew: Question = { is: 'new', member: kitchen, through: attic, isLeft: false };
const isNamed: Question = { is: 'named', member: kitchen, by: [attic] };

const show = (...first: Question[]) => {
  const questions = watched<readonly Question[]>(first);
  const answer = vi.fn<(answer: Answer) => void>(() => {
    questions.set(questions.now().slice(1));
  });
  const tryNow = vi.fn<() => void>();
  const page = mount(<MemberQuestions questions={{ ...questions, answer }} tryNow={tryNow} />);
  return { page, answer, tryNow, questions };
};
const toldTo = ({ calls }: ScriptedBox): string[] =>
  calls.all.flatMap(({ got }) =>
    got.all.flatMap((said) => (said.type === 'members' ? said.records : [])),
  );
const labels = (page: HTMLElement): (string | null)[] =>
  [...page.querySelectorAll('button')].map(({ textContent }) => textContent);
const click = (page: HTMLElement, name: string): void => {
  const button = [...page.querySelectorAll('button')].find((one) => one.textContent === name);
  act(() => {
    button?.click();
  });
};

test('a new member is kept with one tap, and the next question is there with the focus', () => {
  const { page, answer, tryNow } = show(isNew, isNamed);
  expect(page.textContent).toContain('New member: Kitchen · 1 more to answer');
  expect(page.textContent).toContain('A computer, added through Attic. Keep it only if');
  expect(page.textContent).toContain(`Its id: ${kitchen.id}`);
  expect(labels(page)).toEqual(['Keep', 'Remove']);
  click(page, 'Keep');
  expect(answer.mock.calls).toEqual([[{ is: 'keep', member: kitchen.id }]]);
  expect(tryNow).toHaveBeenCalledTimes(1);
  expect(page.textContent).toContain('Was Kitchen removed?');
  expect(document.activeElement).toBe(page.querySelector('aside'));
});

test('a removal is asked for twice, and can be taken back before', () => {
  const { page, answer } = show(isNew);
  click(page, 'Remove');
  expect(answer).not.toHaveBeenCalled();
  expect(page.textContent).toContain('Remove Kitchen for good?');
  expect(document.activeElement).toBe(page.querySelector('aside'));
  click(page, 'Go back');
  expect(labels(page)).toEqual(['Keep', 'Remove']);
  click(page, 'Remove');
  click(page, 'Yes, remove it');
  expect(answer.mock.calls).toEqual([[{ is: 'remove', member: kitchen.id }]]);
  expect(page.querySelector('aside')?.textContent).toBe('');
});

test('a tap on Remove is not taken over to another question that comes in its place', () => {
  const { page, answer, questions } = show(isNew);
  click(page, 'Remove');
  act(() => {
    questions.set([{ ...isNew, member: attic, through: kitchen }]);
  });
  expect(page.textContent).toContain('New member: Attic');
  expect(labels(page)).toEqual(['Keep', 'Remove']);
  expect(answer).not.toHaveBeenCalled();
});

test('one that is named can be removed, or the one that names it, and not simply be kept', () => {
  const { page, answer } = show(isNamed);
  expect(page.textContent).toContain('Attic says so.');
  expect(labels(page)).toEqual(['Remove Kitchen', 'Remove Attic']);
  click(page, 'Remove Attic');
  expect(page.textContent).toContain('Remove Attic for good?');
  click(page, 'Yes, remove it');
  expect(answer.mock.calls).toEqual([[{ is: 'remove', member: attic.id }]]);
});

test('a page over a pretend box asks nothing', () => {
  const page = mount(<MemberQuestions questions={undefined} tryNow={() => {}} />);
  expect(page.querySelector('aside')?.textContent).toBe('');
});

test('the whole app asks about a member that a box tells of, and tells the box the answer', async () => {
  const { box, start } = await pairedStart();
  const page = mount(<Start start={start} />);
  const [other, gone] = [await person(), await person()];
  box.records.push(add(other, 'full', box, { name: '<b>Barn</b>' }), add(gone, 'app', box));
  const [, end] = await box.calls.count(2);
  await end?.got.count(1);
  expect(page.querySelector('aside')?.textContent).toBe('');
  await end?.list();
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain('New member: <b>Barn</b>');
  });
  click(page, 'Keep');
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain(`New member: ${gone.id}`);
  });
  click(page, 'Remove');
  click(page, 'Yes, remove it');
  await vi.waitFor(() => {
    const told = toldTo(box);
    expect(told.some((text) => text.startsWith(remove(gone).slice(0, -1)))).toBe(true);
    expect(told.some((text) => text.includes(`"id":"${other.id}"`))).toBe(true);
  });
});
