// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { detailsPage } from '../../test/details-page.ts';
import type { DetailsPage } from '../../test/details-page.ts';
import { result } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';

const its = { repo: { remote: 'github.com/team/web' }, folder: '/work/web-1', branch: 'fix' };
const gone = { ...its, folder: null };
const free = { why: null, ignored: [], count: 0 };
const ask = 'Remove worktree…';
const isRemoved = 'The worktree was removed.';

beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const open = (...[options]: [Parameters<typeof detailsPage>[1]?]): DetailsPage => {
  const one = detailsPage(its, options);
  one.click('SessionLarge, on Harbour');
  return one;
};
const asked = ({ page }: DetailsPage): HTMLElement | null =>
  page.querySelector<HTMLElement>('dialog.asked');
const words = (one: DetailsPage): string => asked(one)?.textContent ?? '';
const texts = ({ page }: DetailsPage, what: string): string[] =>
  [...page.querySelectorAll(`dialog.asked ${what}`)].map(({ textContent }) => textContent);
const buttons = (one: DetailsPage): string[] => texts(one, 'button');
const looks = async (one: DetailsPage, answer: object): Promise<void> => {
  const { line } = one.seam;
  one.box(() => {
    line.answer(line.last('worktree.look'), answer);
  });
  await one.settled();
};
const refuses = async (one: DetailsPage, code: string): Promise<void> => {
  const { line } = one.seam;
  one.box(() => {
    line.refuse(line.last('worktree.look'), code);
  });
  await one.settled();
};
const says = (one: DetailsPage, state: string, code: string | null = null): void => {
  const { id } = one.sent();
  one.box(() => {
    one.seam.line.entries(result(50, { id, state, code }));
  });
};
const sent = ({ seam }: DetailsPage): number => seam.line.asked('command.send').length;
// As if the window had been in sight for a while.
const presses = (one: DetailsPage): void => {
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  one.click('Remove');
};
const removes = async (one: DetailsPage): Promise<void> => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
  one.click(ask);
  await looks(one, free);
  presses(one);
};

test('its box is asked first, and nothing is offered until it has answered', async () => {
  const one = open();
  one.click(ask);
  expect(one.seam.line.last('worktree.look').params).toEqual({ session: idOf('one') });
  expect(words(one)).toContain('Its box is looking at it.');
  expect(buttons(one)).toEqual(['Close']);
  await looks(one, { ...free, why: 'Two commits are nowhere else.' });
  expect(words(one)).toContain('It has to stay. Two commits are nowhere else.');
  expect(buttons(one)).toEqual(['Close']);
  one.click('Close');
  expect(asked(one)).toBeNull();
  expect(sent(one)).toBe(0);
});

test('one that may go names the ignored files that go too, as many as its box names', async () => {
  const one = open();
  one.click(ask);
  const ignored = Array.from({ length: 20 }, (_, at) => `part-${String(at)}.log`);
  await looks(one, { why: null, ignored, count: 24 });
  expect(texts(one, 'li')).toEqual([...ignored, 'and 4 more']);
  expect(words(one)).toContain('Its branch fix stays in the repo');
  expect(buttons(one)).toEqual(['Keep it', 'Remove']);
  one.click('Keep it');
  expect(sent(one)).toBe(0);
});

test('files are named before folders, so that none is lost behind them', async () => {
  const one = open();
  one.click(ask);
  const ignored = ['dist/', 'node_modules/', 'web/.env', 'web/node_modules/', 'z.log'];
  await looks(one, { why: null, ignored, count: 5 });
  expect(texts(one, 'li')).toEqual([
    'web/.env',
    'z.log',
    'dist/',
    'node_modules/',
    'web/node_modules/',
  ]);
});

test('Escape in the window closes that alone, and in the details closes them', () => {
  const one = open();
  const escape = (what: string): void => {
    one.box(() => {
      const event = new Event('cancel', { cancelable: true });
      one.page.querySelector(what)?.dispatchEvent(event);
      one.page.querySelector(what)?.dispatchEvent(new Event('close'));
    });
  };
  one.click(ask);
  escape('dialog.asked');
  expect(asked(one)).toBeNull();
  expect(one.details()).not.toBeNull();
  escape('dialog.details');
  expect(one.details()).toBeNull();
});

test('without ignored files it speaks of none', async () => {
  const one = open();
  one.click(ask);
  await looks(one, free);
  expect(words(one)).not.toContain('git ignores');
});

test('a tap that was meant for what was there before removes nothing', async () => {
  const one = open();
  one.click(ask);
  await looks(one, free);
  one.click('Remove');
  expect(sent(one)).toBe(0);
  expect(asked(one)).not.toBeNull();
});

test('it is asked for once, and is not called removed before its box has said so', async () => {
  const one = open();
  await removes(one);
  expect(one.sent()).toMatchObject({ name: 'worktree.remove', to: idOf('one'), args: {} });
  expect(asked(one)).toBeNull();
  expect(one.text()).toContain('Being removed.');
  expect(one.button(ask).getAttribute('aria-disabled')).toBe('true');
  one.click(ask);
  expect(asked(one)).toBeNull();
  expect(sent(one)).toBe(1);
  says(one, 'done');
  expect(one.text()).not.toContain(isRemoved);
  one.goesOn(gone);
  expect(one.text()).toContain(isRemoved);
  expect(one.text()).toContain('WorktreeNone now. The next message makes one.');
  expect(one.text()).not.toContain(ask);
});

test('the focus is not lost with the button', async () => {
  const one = open();
  one.button(ask).focus();
  await removes(one);
  one.button(ask).focus();
  one.goesOn(gone);
  expect(document.activeElement).not.toBe(document.body);
});

test('if something stood in the way, its box is asked what', async () => {
  const one = open();
  await removes(one);
  says(one, 'refused', 'not_possible');
  expect(one.text()).toContain('The worktree was not removed: something stood in the way.');
  await looks(one, { ...free, why: 'The agent is at work.' });
  expect(one.text()).toContain('The worktree was not removed. The agent is at work.');
  expect(one.seam.line.asked('worktree.look')).toHaveLength(2);
});

test('if its box sees nothing in the way now, the chat is named for the reason', async () => {
  const one = open();
  await removes(one);
  says(one, 'failed', 'not_possible');
  await looks(one, free);
  expect(one.text()).toContain('Its box sees nothing in the way now, so you can try again.');
  expect(one.text()).toContain('a note in the chat says why');
  expect(one.text()).not.toContain('is gone');
});

test('what one box said is not shown for the next one that has the session', async () => {
  const one = open();
  one.click(ask);
  await looks(one, { why: null, ignored: ['of-the-first.env'], count: 1 });
  one.goesOn(its, { owner: 'box-box-box-box-box-02', term: 2 });
  expect(words(one)).toContain('Its box is looking at it.');
  expect(words(one)).not.toContain('of-the-first.env');
  expect(buttons(one)).toEqual(['Close']);
  await looks(one, { why: null, ignored: ['of-the-second.env'], count: 1 });
  expect(texts(one, 'li')).toEqual(['of-the-second.env']);
});

test('a failure gives its reason, and a new try takes its place', async () => {
  const one = open();
  await removes(one);
  says(one, 'refused', 'unsupported');
  expect(one.text()).toContain('The worktree was not removed: its box is too old for this.');
  await removes(one);
  expect(sent(one)).toBe(2);
  expect(one.text()).not.toContain('was not removed');
  expect(one.text()).toContain('Being removed.');
});

test.each([
  ['away', 'Its box is asleep or cannot be reached.'],
  ['unsupported', 'Flux on its box is too old to remove a worktree.'],
  ['not_found', 'This session is not on its box any more.'],
  ['failed', 'Its box could not look at it'],
])('a box that answers %s offers nothing and says why', async (code, why) => {
  const one = open();
  one.click(ask);
  await refuses(one, code);
  expect(words(one)).toContain(why);
  expect(buttons(one)).toEqual(['Close']);
});

test('if the line is lost while it runs, it says what it waits for', async () => {
  const one = open();
  await removes(one);
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(one.text()).toContain('it is removed if there is one within');
  expect(one.text()).not.toContain(isRemoved);
});

test('if its box falls asleep, it is removed only if that wakes in time', async () => {
  const one = open();
  one.click(ask);
  await looks(one, free);
  one.box(() => {
    one.seam.line.live('boxes', { box: one.seam.line.reached, awake: false });
  });
  presses(one);
  expect(one.text()).toContain('It is removed if its box wakes within');
});

test('if another device was first, the window goes and it says so', async () => {
  const one = open();
  one.click(ask);
  await looks(one, free);
  one.goesOn(gone);
  expect(asked(one)).toBeNull();
  expect(one.text()).toContain(isRemoved);
  expect(sent(one)).toBe(0);
});

test('if the session is deleted meanwhile, the window goes with it', async () => {
  const one = open();
  one.click(ask);
  await looks(one, free);
  one.goesOn(its, { deleted: one.parts.clock.now() });
  expect(asked(one)).toBeNull();
  expect(sent(one)).toBe(0);
});

test('only a worktree of its own has the button', () => {
  const one = detailsPage({ folder: '/work' });
  one.click('SessionLarge, on Harbour');
  expect(one.text()).not.toContain(ask);
  one.goesOn(gone);
  expect(one.text()).not.toContain(ask);
  expect(one.text()).not.toContain(isRemoved);
});
