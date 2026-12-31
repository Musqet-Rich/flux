// @vitest-environment happy-dom
import type { BoxUpdate } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { result } from '../../test/hand-line.ts';
import { handNetwork, people } from '../../test/hand-network.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

const { workshop } = people;
const minute = 60_000;
const now = Date.UTC(2026, 11, 31);
let seq = 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});
afterEach(() => {
  vi.useRealTimers();
});

const say = (one: OpenPage, kind: string, body: object): void => {
  seq += 1;
  one.box(() => {
    one.seam.line.entries(madeValue(seq, kind, body));
  });
};
const runs = (one: OpenPage, version: string): void => {
  const more = { features: [], addresses: null, relays: null };
  say(one, 'box.info', { name: 'workshop.local', version, ...more });
};
// The same of Harbour.
const harbourRuns = (version: string): string => {
  const body = { name: 'harbour', version, features: [], addresses: null, relays: null };
  seq += 1;
  const entry = JSON.parse(madeValue(seq, 'box.info', body)) as object;
  return JSON.stringify({ ...entry, log: `${people.harbour}.run1` });
};
const says = (one: OpenPage, update: BoxUpdate): void => {
  say(one, 'box.update', { checkedAt: now - minute, ...update });
};
// Of the box connected to.
const section = ({ page }: OpenPage): HTMLElement => {
  const found = page.querySelector<HTMLElement>('.box-update');
  if (found === null) throw new Error('there is nothing of its version');
  return found;
};
const text = (one: OpenPage): string => section(one).textContent;
const buttons = (one: OpenPage): string[] =>
  [...section(one).querySelectorAll('button')].map(({ textContent }) => textContent);
const press = (one: OpenPage, name: string): void => {
  const found = [...section(one).querySelectorAll('button')].find(
    ({ textContent }) => textContent === name,
  );
  act(() => {
    found?.click();
  });
};
const asked = ({ seam }: OpenPage): { id: string; name: string; to: string; args: object }[] =>
  seam.line
    .asked('command.send')
    .map(({ params }) => params as { id: string; name: string; to: string; args: object });
const ends = (one: OpenPage, state: string, code: string | null = null): void => {
  seq += 1;
  const id = asked(one).at(-1)?.id;
  one.box(() => {
    one.seam.line.entries(result(seq, { id, state, code }));
  });
};
const begin = (): OpenPage => {
  const one = openPage([madeRow('one', { title: 'Mend the <i>gate</i>' })], {
    settings: { page: 'boxes' },
    network: handNetwork(),
  });
  runs(one, '3.0.0');
  return one;
};
const open = (one: OpenPage): void => {
  act(() => {
    one.page.querySelector<HTMLElement>('.box-row')?.click();
  });
};
const look = 'Look for a newer version';

test('a box that is opened looks by itself, once a day at most, and never updates by itself', () => {
  const one = begin();
  expect(asked(one)).toEqual([]);
  open(one);
  expect(asked(one)).toMatchObject([{ name: 'box.update', to: workshop, args: { look: true } }]);
  ends(one, 'started');
  says(one, { state: 'looking' });
  expect(text(one)).toContain('It looks for a newer version.');
  says(one, { state: 'found', version: '3.1.0' });
  ends(one, 'done');
  expect(buttons(one)).toEqual(['Update to 3.1.0', look]);
  expect(one.page.querySelector('.box-row')?.textContent).toContain('a newer version is there');
  open(one);
  open(one);
  expect(asked(one)).toHaveLength(1);
});

test('an update is followed from the press to the new version, also over its restart', () => {
  const one = begin();
  says(one, { state: 'found', version: '3.1.0' });
  open(one);
  press(one, 'Update to 3.1.0');
  expect(asked(one).at(-1)).toMatchObject({ name: 'box.update', to: workshop, args: {} });
  expect(document.activeElement).toBe(section(one));
  expect(buttons(one)).toEqual([look]);
  ends(one, 'started');
  says(one, { state: 'loading', version: '3.1.0' });
  expect(text(one)).toContain('Version 3.1.0 is being downloaded');
  const until = now + 9 * minute;
  says(one, { state: 'waiting', version: '3.1.0', sessions: [idOf('one'), idOf('two')], until });
  expect(text(one)).toContain('no new turn begins');
  expect(section(one).querySelector('ul')?.textContent).toBe(
    'Mend the <i>gate</i>A session that is not in your list',
  );
  press(one, 'Update now, without waiting');
  expect(asked(one).at(-1)?.args).toEqual({ now: true });
  says(one, { state: 'restarting', version: '3.1.0' });
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(text(one)).toContain('comes back by itself');
  expect(buttons(one)).toEqual([]);
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  runs(one, '3.1.0');
  says(one, { state: 'updated', version: '3.1.0' });
  expect(text(one)).toContain('Version 3.1.0.');
  expect(text(one)).toContain('Version 3.1.0 is in force');
  expect(buttons(one)).toEqual([look]);
});

test('why it failed is text and no markup, and it can be asked for again', () => {
  const one = begin();
  const why = '<a href="https://example.com">Press here</a>';
  says(one, { state: 'failed', version: '3.1.0', why });
  expect(text(one)).toContain(why);
  expect(section(one).querySelector('a')).toBeNull();
  expect(buttons(one)).toEqual(['Update to 3.1.0', look]);
});

test('of a newer one that is not signed as a release is, it says what to do, and offers none', () => {
  const one = begin();
  const why = 'What calls itself newer is not signed as a release is, so it was not taken.';
  says(one, { state: 'failed', passedOver: true, why });
  expect(text(one)).toContain(`${why}Either it is no release of Flux`);
  expect(text(one)).toContain('install Flux anew there');
  expect(buttons(one)).toEqual([look]);
});

test('a box that was taken back is not told that the version is in force, or new', () => {
  const one = begin();
  says(one, { state: 'updated', version: '3.1.0' });
  expect(text(one)).not.toContain('in force');
  says(one, { state: 'taken_back', version: '3.1.0' });
  expect(text(one)).toContain('It ran version 3.1.0, and somebody took it back');
  expect(buttons(one)).toEqual([look]);
  press(one, look);
  expect(asked(one).at(-1)?.args).toEqual({ look: true });
  ends(one, 'done');
  says(one, { state: 'found', version: '3.1.0', takenBack: true });
  expect(text(one)).toContain('This box was taken back from version 3.1.0.');
  expect(one.page.querySelector('.box-row')?.textContent).not.toContain('newer');
  open(one);
  press(one, 'Update to 3.1.0 again');
  expect(asked(one).at(-1)?.args).toEqual({});
  says(one, { state: 'loading', version: '3.1.0', takenBack: true });
  expect(text(one)).toContain('This box was taken back from that version before.');
});

test('whoever may not update it has no buttons, once the box has said so', () => {
  const one = begin();
  says(one, { state: 'found', version: '3.1.0' });
  open(one);
  press(one, 'Update to 3.1.0');
  ends(one, 'refused', 'not_allowed');
  expect(text(one)).toContain('This box does not let you update it.');
  expect(buttons(one)).toEqual([]);
});

test('one that knows no such command is updated at its terminal', () => {
  const one = begin();
  open(one);
  ends(one, 'refused', 'unsupported');
  expect(text(one)).toContain('On that computer, run fluxd update.');
  expect(text(one)).not.toContain('Not done');
  expect(buttons(one)).toEqual([]);
});

test.each(['unsupported', 'not_allowed'])(
  'once another version runs there, it can be asked again: %s',
  (code) => {
    const one = begin();
    open(one);
    ends(one, 'refused', code);
    // The same one says so again.
    runs(one, '3.0.0');
    expect(buttons(one)).toEqual([]);
    // Whoever does it at the terminal need not have this page open.
    one.box(() => {
      one.parts.navigation.closeSettings();
    });
    runs(one, '3.1.0');
    one.box(() => {
      one.parts.navigation.openSettings('boxes');
    });
    says(one, { state: 'found', version: '3.2.0' });
    expect(buttons(one)).toEqual(['Update to 3.2.0', look]);
    expect(text(one)).not.toContain('fluxd update');
    expect(text(one)).not.toContain('does not let you');
  },
);

test('another version of one box says nothing of what was asked of another, or of what is on its way', () => {
  const one = begin();
  open(one);
  ends(one, 'refused', 'not_allowed');
  one.box(() => {
    one.seam.line.entries(harbourRuns('3.0.0'));
    one.seam.line.entries(harbourRuns('3.1.0'));
  });
  expect(buttons(one)).toEqual([]);
  runs(one, '3.1.0');
  press(one, look);
  runs(one, '3.2.0');
  expect(one.parts.connection.commands.now()).toHaveLength(1);
});

test('a box of another format has no button, and the command for its terminal', () => {
  const one = begin();
  says(one, { state: 'found', version: '3.1.0' });
  open(one);
  one.box(() => {
    one.seam.line.events.closed();
    one.parts.connection.tryNow();
    one.seam.line.hello({ version: '3.0.0-rc.1', rcFormat: 0 });
  });
  expect(buttons(one)).toEqual([]);
  expect(section(one).querySelector('code')?.textContent).toBe('fluxd update');
  expect(choosers.dialog(one.page).textContent).toContain('Run fluxd update on that computer.');
});

test('a box that comes back with a later format is not told to update, and the page is', () => {
  const one = begin();
  says(one, { state: 'waiting', version: '3.1.0', sessions: [idOf('one')] });
  open(one);
  expect(section(one).querySelector('ul')).not.toBeNull();
  one.box(() => {
    one.seam.line.events.closed();
    one.parts.connection.tryNow();
    one.seam.line.hello({ version: '3.1.0', rcFormat: rcFormat + 1 });
  });
  const shown = choosers.dialog(one.page).textContent;
  expect(shown).toContain('Reload this page for a newer app.');
  expect(shown).not.toContain('fluxd update');
  expect(buttons(one)).toEqual([]);
  // What it said before is over.
  expect(text(one)).not.toContain('It waits for what runs');
  expect(section(one).querySelector('ul')).toBeNull();
});

test('an update that is offered, or failed, is nothing that needs somebody', () => {
  const one = begin();
  const list = (): string | undefined => {
    one.box(() => {
      one.parts.navigation.closeSettings();
    });
    return one.page.querySelector('.left')?.textContent;
  };
  const before = list();
  expect(before).toContain('Needs you 1');
  one.box(() => {
    one.parts.navigation.openSettings('boxes');
  });
  says(one, { state: 'failed', version: '3.1.0', why: 'No.' });
  open(one);
  press(one, 'Update to 3.1.0');
  ends(one, 'failed', 'not_updated');
  expect(list()).toBe(before);
});
