// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { boxValues, watchedValues } from '../../test/box-values.ts';
import { mount } from '../../test/mount.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import { pairedStart } from '../../test/start-world.ts';
import type { Answer, Question } from '../connection/seam.ts';
import { watched } from '../connection/watched.ts';
import { MemberQuestions } from './MemberQuestions.tsx';
import { Start } from './Start.tsx';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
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
  const values = watchedValues();
  const page = mount(
    <MemberQuestions questions={{ ...questions, answer }} values={values} tryNow={tryNow} />,
  );
  return { page, answer, tryNow, questions, values };
};
const toldTo = ({ calls }: ScriptedBox): string[] =>
  calls.all.flatMap(({ got }) =>
    got.all.flatMap((said) => (said.type === 'members' ? said.records : [])),
  );
const labels = (page: HTMLElement): (string | null)[] =>
  [...page.querySelectorAll('button')].map(({ textContent }) => textContent);
const buttonOf = (page: HTMLElement, name: string): HTMLButtonElement | undefined =>
  [...page.querySelectorAll('button')].find((one) => one.textContent === name);
const tapNow = (page: HTMLElement, name: string): void => {
  act(() => {
    buttonOf(page, name)?.click();
  });
};
// By somebody who has read what is there.
const click = (page: HTMLElement, name: string): void => {
  vi.advanceTimersByTime(500);
  tapNow(page, name);
};
const down = (page: HTMLElement, name: string): void => {
  buttonOf(page, name)?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
};

test('a new member is kept with one tap, and the next question is there with the focus', () => {
  const { page, answer, tryNow } = show(isNew, isNamed);
  expect(page.textContent).toContain('New member: Kitchen · 1 more to answer');
  expect(page.textContent).toContain('A computer, added through Attic. Keep: it can work');
  expect(page.textContent).toContain(`Its id: ${kitchen.id}`);
  expect(labels(page)).toEqual(['Keep', 'Remove']);
  click(page, 'Keep');
  expect(answer.mock.calls).toEqual([[{ is: 'keep', member: kitchen.id }]]);
  expect(tryNow).toHaveBeenCalledTimes(1);
  expect(page.textContent).toContain('Attic says that you removed Kitchen. Did you?');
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

test('a second tap in the same place does not answer the next question', () => {
  const { page, answer } = show(isNew, { ...isNew, member: attic, through: kitchen });
  click(page, 'Keep');
  vi.advanceTimersByTime(120);
  tapNow(page, 'Keep');
  expect(answer).toHaveBeenCalledTimes(1);
  expect(page.textContent).toContain('New member: Attic');
  // Nothing about it is switched off, or it would lose the focus and be read out again.
  expect(buttonOf(page, 'Keep')?.disabled).toBe(false);
  click(page, 'Keep');
  expect(answer).toHaveBeenLastCalledWith({ is: 'keep', member: attic.id });
});

test('nor does it say yes to "for good?"', () => {
  const { page, answer } = show(isNew);
  click(page, 'Remove');
  tapNow(page, 'Yes, remove it');
  expect(answer).not.toHaveBeenCalled();
  expect(page.textContent).toContain('for good?');
});

test('a tap counts only for the member that was there when the finger went down', () => {
  const { page, answer, questions } = show(isNew);
  vi.advanceTimersByTime(500);
  down(page, 'Keep');
  act(() => {
    questions.set([{ ...isNew, member: attic, through: kitchen }]);
  });
  click(page, 'Keep');
  expect(answer).not.toHaveBeenCalled();
  click(page, 'Keep');
  expect(answer.mock.calls).toEqual([[{ is: 'keep', member: attic.id }]]);
});

test('a member that renames itself all the time can still be answered', () => {
  const { page, answer, questions } = show(isNew);
  for (const name of ['One', 'Two', 'Three']) {
    vi.advanceTimersByTime(400);
    act(() => {
      questions.set([{ ...isNew, member: { ...kitchen, name } }]);
    });
  }
  expect(page.textContent).toContain('New member: Three');
  down(page, 'Keep');
  tapNow(page, 'Keep');
  expect(answer.mock.calls).toEqual([[{ is: 'keep', member: kitchen.id }]]);
});

test('a name that the operator gives meanwhile changes the words, and not who is meant', () => {
  const { page, answer, values } = show(isNamed);
  vi.advanceTimersByTime(500);
  down(page, 'No, I do not trust Attic: remove it');
  act(() => {
    const name = { name: `box/${attic.id}/name`, value: 'Barn' };
    values.set({ state: 'ready', values: boxValues(['setting', name]) });
  });
  expect(page.textContent).toContain(
    'Attic (in Flux: Barn) says that you removed Kitchen. Did you?',
  );
  tapNow(page, 'No, I do not trust Attic (in Flux: Barn): remove it');
  expect(page.textContent).toContain('Remove Attic (in Flux: Barn) for good?');
  expect(page.textContent).toContain(`Its id: ${attic.id}`);
  click(page, 'Yes, remove it');
  expect(answer.mock.calls).toEqual([[{ is: 'remove', member: attic.id }]]);
});

test('another box that names the member makes it another question', () => {
  const { page, answer, questions } = show(isNamed);
  vi.advanceTimersByTime(500);
  act(() => {
    questions.set([{ ...isNamed, by: [{ ...attic, id: 'b'.repeat(22) }] }]);
  });
  tapNow(page, 'No, I do not trust Attic: remove it');
  expect(answer).not.toHaveBeenCalled();
  expect(page.textContent).not.toContain('for good?');
});

test('after a finger that began to scroll, the tap of a screen reader counts', () => {
  const { page, answer, questions } = show(isNew);
  vi.advanceTimersByTime(500);
  down(page, 'Keep');
  buttonOf(page, 'Keep')?.dispatchEvent(new Event('pointercancel', { bubbles: true }));
  act(() => {
    questions.set([{ ...isNew, member: attic, through: kitchen }]);
  });
  click(page, 'Keep');
  expect(answer).toHaveBeenCalledTimes(1);
});

test('after a finger that slid away a key works', () => {
  const { page, answer, questions } = show(isNew);
  vi.advanceTimersByTime(500);
  down(page, 'Keep');
  act(() => {
    questions.set([{ ...isNew, member: attic, through: kitchen }]);
  });
  buttonOf(page, 'Keep')?.dispatchEvent(new Event('keydown', { bubbles: true }));
  click(page, 'Keep');
  expect(answer).toHaveBeenCalledTimes(1);
});

test('one that is named can be removed, or the one that names it, and not simply be kept', () => {
  const { page, answer } = show(isNamed);
  const no = 'No, I do not trust Attic: remove it';
  expect(labels(page)).toEqual(['Yes, I removed Kitchen', no]);
  const said = [...page.querySelectorAll('button')].map(
    (one) =>
      page.querySelector(`[id="${String(one.getAttribute('aria-describedby'))}"]`)?.textContent,
  );
  expect(said).toEqual([`Id: ${kitchen.id}`, `Id: ${attic.id}`]);
  click(page, no);
  expect(page.textContent).toContain('Remove Attic for good?');
  expect(page.textContent).toContain(`Its id: ${attic.id}`);
  click(page, 'Yes, remove it');
  expect(answer.mock.calls).toEqual([[{ is: 'remove', member: attic.id }]]);
});

test('a page over a pretend box asks nothing', () => {
  const values = watchedValues();
  const page = mount(<MemberQuestions questions={undefined} values={values} tryNow={() => {}} />);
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
    expect(page.textContent).toContain(`New member: No name (${gone.id.slice(0, 6)})`);
    expect(page.textContent).toContain(`Its id: ${gone.id}`);
  });
  click(page, 'Remove');
  click(page, 'Yes, remove it');
  await vi.waitFor(() => {
    const told = toldTo(box);
    expect(told.some((text) => text.startsWith(remove(gone).slice(0, -1)))).toBe(true);
    expect(told.some((text) => text.includes(`"id":"${other.id}"`))).toBe(true);
  });
});
