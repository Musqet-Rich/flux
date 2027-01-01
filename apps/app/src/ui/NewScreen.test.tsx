// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { box as home } from '../../test/hand-line.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { goodAccount, newScreen, paidAccount, second } from '../../test/new-screen.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const said = ({ page }: NewPage): string => page.querySelector('main')?.textContent ?? '';
const state = ({ page }: NewPage): string | undefined =>
  page.querySelector('.starting output')?.textContent;
const written = (one: NewPage): string[] => [
  one.field('Message').value,
  one.parts.fresh.folder.now(),
];
const begin = (text = 'Mend the login page', folder = ''): NewPage & { id: string } => {
  const one = newScreen();
  one.type('Message', text);
  one.box(() => {
    one.parts.fresh.folder.set(folder);
  });
  one.click('Start');
  return { ...one, id: String(one.opens()[0]?.id) };
};
const goAway = (one: NewPage): void => {
  one.box(() => {
    one.seam.line.events.closed();
  });
};
const comeBack = (one: NewPage): void => {
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.answer(one.seam.line.last('sessions.list'), { sessions: [] });
    one.seam.line.live('boxes', { box: home, awake: true });
  });
};

test('a message, a box and a folder begin a session, and it opens once it is there', () => {
  const one = begin('Mend the login page, and do it before noon today\n', ' /work/shop ');
  expect(one.opens()).toMatchObject([
    {
      to: home,
      args: {
        agent: 'claude',
        title: 'Mend the login page, and do it before noon today',
        message: { text: 'Mend the login page, and do it before noon today' },
        repo: { box: home, folder: '/work/shop' },
      },
    },
  ]);
  expect(state(one)).toBe('Starting on Box box-bo.');
  // It cannot be changed any more, or it would not be what was sent.
  expect(one.field('Message').readOnly).toBe(true);
  expect(one.field('Folder').readOnly).toBe(true);
  expect(one.button('Repo: the folder /work/shop').hasAttribute('disabled')).toBe(true);
  one.begins(one.id, 'new');
  expect(one.parts.navigation.now()).toEqual({ session: idOf('new'), isChat: true });
  expect([one.parts.fresh.draft.now(), one.parts.fresh.folder.now()]).toEqual(['', '']);
});

test('without a folder none is named, and with nothing written nothing begins', () => {
  const one = begin(' \n ');
  expect(one.opens()).toEqual([]);
  one.type('Message', 'Go');
  one.click('Start');
  expect(one.opens()[0]?.args).toEqual({ agent: 'claude', title: 'Go', message: { text: 'Go' } });
});

test('a start whose answer was lost is asked again with the same id, and makes one session', () => {
  const one = begin();
  one.click('Start');
  goAway(one);
  one.click('Start');
  comeBack(one);
  const ids = one.opens().map(({ id }) => id);
  expect(ids).toEqual([one.id, one.id]);
  one.begins(one.id, 'new');
  one.begins(one.id, 'new');
  expect(one.parts.navigation.now().session).toBe(idOf('new'));
});

test.each([
  ['not_possible', '/work/gone', 'There is no folder /work/gone on Box box-bo.'],
  ['not_possible', '', 'The folder for your repos is not there on Box box-bo.'],
  ['unsupported', '', 'Flux on Box box-bo cannot start this session. Update it there.'],
  ['failed', '', 'The disk of Box box-bo is full.'],
  ['odd', '', 'Not started: for a reason this app does not know.'],
])('what was written stays when it is refused as %s', (code, folder, text) => {
  const one = begin('Mend it', folder);
  one.ends(one.id, 'failed', code);
  expect(state(one)).toBe(`${text} Your message is still here.`);
  expect(written(one)).toEqual(['Mend it', folder]);
  expect(one.parts.connection.commands.now()).toEqual([]);
  // It can be mended and sent again, as another one.
  one.click('Start');
  expect(one.opens()).toHaveLength(2);
  expect(one.opens()[1]?.id).not.toBe(one.id);
});

test('for a box that is away it waits, and can be taken back', () => {
  const one = begin();
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: false });
  });
  expect(state(one)).toBe('Box box-bo is away. It starts when it is back.');
  one.click("Don't start it");
  expect(state(one)).toBe('Taking it back.');
  expect(one.seam.line.last('command.send').params).toMatchObject({
    name: 'cancel',
    args: { command: one.id },
  });
  one.ends(one.id, 'failed', 'cancelled');
  expect(state(one)).toBe('');
  expect(written(one)).toEqual(['Mend the login page', '']);
});

test('while its box is awake there is nothing to take back, and without a line it says so', () => {
  const one = begin();
  expect(() => one.button("Don't start it")).toThrow('there is no button');
  goAway(one);
  expect(state(one)).toContain('Keep this page open');
  one.button("Don't start it");
});

test('with no answer in time it says so, and what is written then is not lost to a late one', () => {
  const one = begin();
  one.box(() => {
    vi.advanceTimersByTime(15 * 24 * 3600 * 1000);
  });
  expect(state(one)).toContain('has not answered in time. Look in the list');
  one.type('Message', 'Something else');
  one.begins(one.id, 'new');
  one.box(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(one.parts.fresh.starting.now()).toEqual({ is: 'nothing' });
  expect(one.parts.fresh.draft.now()).toBe('Something else');
});

test('a folder that no box could take is said before anything is sent', () => {
  const one = begin('Go', '~/work');
  expect(said(one)).toContain('Write the whole path of the folder, from the first / on.');
  expect(one.field('Folder').getAttribute('aria-invalid')).toBe('true');
  expect(one.opens()).toEqual([]);
  one.inFolder(`/${'x'.repeat(4096)}`);
  one.click('Start');
  expect(said(one)).toContain('The path is too long.');
  expect(one.opens()).toEqual([]);
});

test('that the picked account costs per use is there before each start', () => {
  const one = newScreen();
  expect(said(one)).toContain('If that costs per use, it asks you first.');
  one.says(
    ['account', paidAccount],
    ['setting', { name: `box/${home}/current`, value: paidAccount.id }],
  );
  const costs = 'Uses the API account Team key. It costs per use.';
  expect(one.page.querySelector('.costs')?.textContent).toBe(costs);
  expect(said(one)).not.toContain('it asks you first');
  one.type('Message', 'Go');
  one.click('Start');
  one.begins(String(one.opens()[0]?.id), 'new');
  one.box(one.parts.navigation.openNew);
  expect(one.page.querySelector('.costs')?.textContent).toBe(costs);
});

test('nothing begins before the box has said what it knows of its sign-in', () => {
  const one = newScreen({ leaves: 'values.list' });
  one.type('Message', 'Go');
  // A press would come to nothing, so the button says that it cannot be used.
  expect(one.button('Start').getAttribute('aria-disabled')).toBe('true');
  expect(one.button('Start').previousElementSibling?.textContent).toBe('Waiting for your box');
  one.click('Start');
  expect(said(one)).toContain('Waiting for your box to say who pays.');
  expect(one.opens()).toEqual([]);
  expect(one.field('Message').readOnly).toBe(false);
  one.box(() => {
    const boxes = [{ box: home, awake: true }];
    one.seam.line.answer(one.seam.line.last('values.list'), { entries: [], boxes });
  });
  expect(said(one)).toContain('it asks you first');
  expect(written(one)).toEqual(['Go', '']);
  expect(one.button('Start').getAttribute('aria-disabled')).toBe('false');
  expect(one.button('Start').previousElementSibling?.textContent).toBe('');
  one.click('Start');
  expect(one.opens()).toHaveLength(1);
});

// What a screen reader says of it after its name.
const about = (one: NewPage, name: string): string => {
  const ids = one.button(name).getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.querySelector(`#${CSS.escape(id)}`)?.textContent).join(' ');
};
const isOff = (one: NewPage): string | null => one.button('Start').getAttribute('aria-disabled');

test('Start stays usable while the line is away, and says why if the box then does not say who pays', () => {
  const one = newScreen({ leaves: 'values.list' });
  const lastAsked = (): Parameters<typeof one.seam.line.answer>[0] =>
    one.seam.line.last('values.list');
  const says = (): void => {
    one.box(() => {
      one.seam.line.answer(lastAsked(), { entries: [], boxes: [{ box: home, awake: true }] });
    });
  };
  says();
  one.type('Message', 'Go');
  goAway(one);
  expect(isOff(one)).toBe('false');
  comeBack(one);
  expect(isOff(one)).toBe('false');
  one.box(() => {
    one.seam.line.refuse(lastAsked(), 'failed');
  });
  expect(isOff(one)).toBe('true');
  expect(about(one, 'Start')).toBe('Waiting for your box to say who pays.');
  expect(one.field('Message').readOnly).toBe(false);
  // It is asked again by itself.
  one.box(() => {
    vi.advanceTimersByTime(30_000);
  });
  says();
  expect(isOff(one)).toBe('false');
  expect(written(one)).toEqual(['Go', '']);
});

test('the boxes are there by name, one that is away cannot be chosen, and the first awake is meant', () => {
  const one = newScreen();
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: false });
    one.seam.line.live('boxes', { box: second, awake: true });
  });
  expect(choosers.lines(one.page, 'Box')).toEqual([
    ['Box box-bo (away)', false],
    ['Box box-bo', true],
  ]);
  expect(choosers.now(one.page, 'Box')).toBe('Box box-bo');
  one.type('Message', 'Go');
  one.click('Start');
  expect(one.opens()[0]?.to).toBe(second);
});

test('whoever has opened another session is not taken from it', () => {
  const one = begin();
  one.box(() => {
    one.seam.line.live('session', madeRow('other'));
    one.parts.navigation.open(idOf('other'));
  });
  one.begins(one.id, 'new');
  expect(one.parts.navigation.now().session).toBe(idOf('other'));
  expect(one.parts.fresh.draft.now()).toBe('');
});

test('on a phone the button in the list leads there with the focus, and back again', () => {
  const one = newScreen({ isPhone: true });
  one.click('New session');
  expect(one.parts.navigation.now()).toEqual({ session: undefined, isChat: true });
  expect(document.activeElement).toBe(one.field('Message'));
  one.click('Back');
  expect(document.activeElement).toBe(one.button('New session'));
});

const costly = (one: NewPage): void => {
  one.says(
    ['account', goodAccount],
    ['account', paidAccount],
    ['setting', { name: `box/${home}/current`, value: goodAccount.id }],
    ['setting', { name: `box/${second}/current`, value: paidAccount.id }],
  );
};
const awake = (one: NewPage, box: string, isAwake: boolean): void => {
  one.box(() => {
    one.seam.line.live('boxes', { box, awake: isAwake });
  });
};

test('what is written stays with the box it was written for, and with who pays there', () => {
  const one = newScreen();
  costly(one);
  one.type('Message', 'Go');
  awake(one, home, false);
  awake(one, second, true);
  expect(one.parts.fresh.box.now()).toBe(home);
  expect(said(one)).toContain('Uses the subscription Work plan.');
  one.click('Start');
  expect(one.opens()[0]?.to).toBe(home);
});

test('the one that is chosen is the one that gets it, and says who pays', () => {
  const one = newScreen();
  costly(one);
  awake(one, second, true);
  one.box(() => {
    one.parts.fresh.box.set(second);
  });
  expect(said(one)).toContain('It costs per use.');
  one.type('Message', 'Go');
  one.click('Start');
  expect(one.opens()[0]?.to).toBe(second);
});

test('a chosen box that the next one does not know is not replaced', () => {
  const one = newScreen({ leaves: 'values.list' });
  const answers = (box: string): void => {
    one.box(() => {
      const boxes = [{ box, awake: true }];
      one.seam.line.answer(one.seam.line.last('values.list'), { entries: [], boxes });
    });
  };
  answers(home);
  one.type('Message', 'Go');
  goAway(one);
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  answers(second);
  expect(one.parts.fresh.box.now()).toBe(home);
});

test('the focus goes along when the session opens', () => {
  const one = begin();
  one.button('Start').focus();
  one.begins(one.id, 'new');
  expect(document.activeElement?.matches('[data-focus="chat"]')).toBe(true);
});
