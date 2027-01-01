// @vitest-environment happy-dom
import { expect, onTestFinished, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { box, made } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { openChat as chat } from '../../test/open-chat.ts';
import baseStyles from '../styles/base.css?raw';
import fileStyles from '../styles/files.css?raw';

const open = idOf('one');
const log = `${box}.run1`;
const reply = { entry: { log, seq: 1 }, from: 'agent', text: 'All is done\nand more' };
const answer: [string, object] = ['msg.agent', { turn: 't1', text: 'All is done' }];
const said = (more: object = {}): [string, object] => [
  'msg.user',
  { id: 'm1', from: 'operator', turn: 't1', text: 'Thanks', reply, ...more },
];

const field = ({ page }: OpenPage): HTMLTextAreaElement => {
  const found = page.querySelector<HTMLTextAreaElement>('.comp textarea');
  if (found === null) throw new Error('there is no message box');
  return found;
};
const type = (one: OpenPage, text: string): void => {
  one.box(() => {
    one.parts.drafts.of(open).set(text);
  });
};
const choose = (one: OpenPage, to: object = reply): void => {
  one.box(() => {
    one.parts.actions.reply(open, { ...reply, ...to });
  });
};
// What is said of the field to whoever cannot see it.
const told = (one: OpenPage): string =>
  (field(one).getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => one.page.querySelector(`[id="${id}"]`)?.textContent ?? '')
    .join(' ');
const chipIn = ({ page }: OpenPage, where: string): HTMLElement | null =>
  page.querySelector<HTMLElement>(`${where} .reply`);
const waits = ({ page }: OpenPage): string => page.querySelector('.waits')?.textContent ?? '';
const linesOf = (chip: HTMLElement | null): Element[] => [...(chip?.children ?? [])];
const press = (one: OpenPage, where: string): void => {
  one.box(() => {
    chipIn(one, where)?.click();
  });
};

test('the message box says what the next message answers, and it can be taken away', () => {
  const one = chat({}, [answer]);
  expect(chipIn(one, '.comp')).toBeNull();
  choose(one);
  expect(chipIn(one, '.comp')?.textContent).toBe('In reply to the agent: All is done');
  expect(told(one)).toContain('In reply to the agent: All is done');
  one.click('Remove the quote');
  expect(chipIn(one, '.comp')).toBeNull();
  expect(told(one)).not.toContain('In reply');
  expect(document.activeElement).toBe(field(one));
});

test('each session has its own, and it is there again after another was looked at', () => {
  const one = chat({}, [answer]);
  choose(one);
  const go = (name: string): void => {
    one.box(() => {
      one.parts.navigation.open(idOf(name));
    });
  };
  go('two');
  expect(chipIn(one, '.comp')).toBeNull();
  go('one');
  expect(chipIn(one, '.comp')).not.toBeNull();
});

test('before a command is sent, the box says that it goes alone', () => {
  const one = chat({}, [answer]);
  const alone = 'This is a command, so it goes alone.';
  choose(one);
  type(one, 'Run /compact');
  expect(told(one)).not.toContain(alone);
  type(one, '/compact');
  expect(told(one)).toContain(alone);
  one.click('Send');
  expect(one.seam.line.last('command.send').params).not.toHaveProperty('args.message.reply');
  expect(chipIn(one, '.comp')).not.toBeNull();
  expect(told(one)).not.toContain(alone);
});

test('a message on its way says what it answers, and brings it back if it was not sent', () => {
  const one = chat({}, [answer]);
  choose(one);
  type(one, 'Thanks');
  one.click('Send');
  expect(chipIn(one, '.comp')).toBeNull();
  expect(chipIn(one, '.waits')?.textContent).toBe('In reply to the agent: All is done');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('command.send'), 'unsupported');
  });
  one.click('Edit and send again');
  expect(field(one).value).toBe('Thanks');
  expect(chipIn(one, '.comp')?.textContent).toBe('In reply to the agent: All is done');
});

const features = (one: OpenPage, all: string[], seq: number): void => {
  const info = { name: 'Workshop', version: '3.0.0', features: all, addresses: null, relays: null };
  one.box(() => {
    one.seam.line.entries(madeValue(seq, 'box.info', info));
  });
};

test('a box that is too old for quotes is said to be, before and after the message is refused', () => {
  const one = chat({}, [answer]);
  const old = 'Flux on this box is too old for quotes. Remove the quote to send this.';
  features(one, ['reply'], 300);
  choose(one);
  type(one, 'Thanks');
  expect(told(one)).not.toContain(old);
  features(one, [], 301);
  expect(told(one)).toContain(old);
  // A command goes without it.
  type(one, '/compact');
  expect(told(one)).not.toContain(old);
  type(one, 'Thanks');
  one.click('Send');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('command.send'), 'unsupported');
  });
  expect(one.page.querySelector('.waits')?.textContent).toContain(
    'Not sent: its box is too old for quotes.',
  );
  one.click('Edit and send again');
  expect(told(one)).toContain(old);
});

test('a message that was not sent stays where it is while another is answered', () => {
  const one = chat({}, [answer]);
  const stays = 'Send or remove what you are writing first.';
  choose(one);
  type(one, 'about one');
  one.click('Send');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('command.send'), 'failed');
  });
  choose(one, { entry: { log, seq: 2 }, text: 'Second' });
  type(one, 'about two');
  one.click('Edit and send again');
  expect(field(one).value).toBe('about two');
  expect(chipIn(one, '.comp')?.textContent).toContain('Second');
  expect(waits(one)).toContain('about one');
  expect(waits(one)).toContain(stays);
  one.click('Send');
  expect(one.page.textContent).not.toContain(stays);
});

test('whom it answers and its words have one line each, and the whole in their titles', () => {
  const styles = document.createElement('style');
  styles.textContent = `${baseStyles}${fileStyles}`;
  document.head.append(styles);
  onTestFinished(() => {
    styles.remove();
  });
  const one = chat({}, [answer, said()]);
  const lines = linesOf(chipIn(one, '.me')).map((line) => {
    const { textOverflow, whiteSpace, maxWidth } = getComputedStyle(line);
    return [line.getAttribute('title'), textOverflow, whiteSpace, maxWidth];
  });
  expect(lines).toEqual([
    ['In reply to the agent:', 'ellipsis', 'nowrap', '100%'],
    ['All is done', 'ellipsis', 'nowrap', '100%'],
  ]);
});

test('a message that waits leads to the one that it answers', () => {
  const item = { id: 'm1', from: 'operator', mode: 'queue', status: 'waiting' };
  const one = chat({}, [answer], [{ ...item, message: { text: 'Thanks', reply } }]);
  press(one, '.queue');
  expect(one.page.querySelector('.found-item')?.textContent).toContain('All is done');
  expect(document.activeElement?.className).toContain('found-item');
});

test('one that is not loaded is loaded, and one that is not there any more is said to be', () => {
  const one = chat({}, [], [], false);
  const [kind, body] = said();
  one.box(() => {
    one.seam.line.page([made({ seq: 60, kind, body })], 99, true);
  });
  press(one, '.me');
  expect(one.seam.line.last('session.page').params).toMatchObject({ until: reply.entry });
  chipIn(one, '.me')?.focus();
  one.box(() => {
    one.seam.line.page([made({ seq: 30 })], 99);
  });
  const chip = chipIn(one, '.me');
  expect(chip?.textContent).toContain('That message is not in this chat any more.');
  expect(chip?.getAttribute('aria-disabled')).toBe('true');
  // Whoever pressed it with the keyboard is where they were.
  expect(document.activeElement).toBe(chip);
  one.click('OK');
  press(one, '.me');
  expect(one.parts.sought.now()).toBeUndefined();
});

test('what its box did not find leads nowhere', () => {
  const one = chat({}, [said({ reply: { ...reply, from: null, text: null } })]);
  const chip = chipIn(one, '.me');
  expect(chip?.tagName).toBe('P');
  expect(chip?.textContent?.trim()).toBe('In reply to a message that Flux does not have any more');
});

test('a session that is answered has its name, in the box and on a message that waits', () => {
  const from = `session:${idOf('two')}`;
  const item = { id: 'm1', from: 'operator', mode: 'queue', status: 'waiting' };
  const waiting = { ...item, message: { text: 'Thanks', reply: { ...reply, from } } };
  const one = chat({}, [], [waiting]);
  expect(chipIn(one, '.queue')?.textContent).toContain('“two”');
  const other = chat({}, []);
  choose(other, { from });
  expect(chipIn(other, '.comp')?.textContent).toContain('“two”');
});
