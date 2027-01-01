// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { box, made, result } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';
import { openChat as chat } from '../../test/open-chat.ts';

const open = idOf('one');
const files = [{ id: 'file-file-file-file-01', name: 'plan.md', size: 3 }];
const item = (more: object = {}): object => ({
  id: 'm1',
  from: 'operator',
  mode: 'queue',
  status: 'waiting',
  message: { text: 'First' },
  ...more,
});
let seq = 200;

const field = ({ page }: OpenPage): HTMLTextAreaElement => {
  const found = page.querySelector<HTMLTextAreaElement>('[aria-label="Change the message"]');
  if (found === null) throw new Error('nothing is being changed');
  return found;
};
const type = (one: OpenPage, text: string): void => {
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  one.box(() => {
    value?.set?.call(field(one), text);
    field(one).dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const queueText = ({ page }: OpenPage): string => page.querySelector('.queue')?.textContent ?? '';
// The box writes the message anew, and says what waits then.
const becomes = (one: OpenPage, more: object, ids: string[] = ['m1']): void => {
  seq += 1;
  one.box(() => {
    one.seam.line.entries(made({ seq, kind: 'queue', body: item(more) }));
    one.seam.line.live('queue', { session: open, ids });
  });
};
const asked = ({ seam }: OpenPage): { id: string; name: string; args: unknown }[] =>
  seam.line
    .asked('command.send')
    .map(({ params }) => params as { id: string; name: string; args: unknown });
const ends = (one: OpenPage, state: string, code: string | null = null): void => {
  seq += 1;
  one.box(() => {
    one.seam.line.entries(result(seq, { id: asked(one).at(-1)?.id, state, code }));
  });
};
const begin = (more: object = {}, options: Parameters<typeof chat>[0] = {}): OpenPage => {
  const one = chat(options, [], [item(more)]);
  one.click('Edit');
  return one;
};

test('whoever changes a message goes on behind its text', () => {
  const one = chat({}, [], [item()]);
  // A browser begins before the first letter, unlike the DOM of this test.
  one.page.addEventListener('focusin', () => {
    field(one).setSelectionRange(0, 0);
  });
  one.click('Edit');
  expect([field(one).selectionStart, field(one).selectionEnd]).toEqual([5, 5]);
});

test('a waiting message is changed where it stands, and its files stay with it', () => {
  const one = begin({ message: { text: 'First', attachments: files } });
  expect(field(one).value).toBe('First');
  expect(document.activeElement).toBe(field(one));
  type(one, 'Second');
  one.click('Save');
  expect(asked(one)).toMatchObject([
    {
      name: 'queue.edit',
      args: { message: 'm1', edited: { text: 'Second', attachments: files, whole: null } },
    },
  ]);
  expect(field(one).readOnly).toBe(true);
  expect(queueText(one)).toContain('Your change is on its way.');
  becomes(one, { message: { text: 'Second' } });
  ends(one, 'done');
  expect(() => field(one)).toThrow('nothing');
  expect(queueText(one)).toContain('Second');
  // Not to a button, or a second Enter would press it.
  expect(document.activeElement?.tagName).toBe('LI');
});

test('one that the agent was given meanwhile says so, and keeps what was typed', () => {
  const one = begin();
  type(one, 'Second');
  const typed = field(one);
  becomes(one, { status: 'given', message: null }, []);
  expect(queueText(one)).toContain(
    `The agent has this message already, so it can't be changed. What you wrote is kept here.`,
  );
  // The same field, or the caret would jump.
  expect(field(one)).toBe(typed);
  expect(() => one.button('Save')).toThrow('no button');
  one.click('Put it in the message box');
  expect(one.parts.drafts.of(open).now()).toBe('Second');
  expect(one.page.querySelector('.queue')).toBeNull();
});

const reply = { entry: { log: `${box}.run1`, seq: 7 }, from: 'agent', text: 'All is done' };
const stays = 'Send or remove what you are writing first.';
const chosen = (one: OpenPage): unknown => one.parts.drafts.replyOf(open).now();

test('what a message answers is shown while it is changed, and goes with its text to the box', () => {
  const one = begin({ message: { text: 'First', reply } });
  type(one, 'Second');
  expect(queueText(one)).toContain('In reply to the agent: All is done');
  becomes(one, { status: 'given', message: null }, []);
  expect(queueText(one)).toContain('In reply to the agent: All is done');
  one.click('Put it in the message box');
  expect(one.parts.drafts.of(open).now()).toBe('Second');
  expect(chosen(one)).toEqual(reply);
  expect(one.page.querySelector('.queue')).toBeNull();
});

test('it stays where it is, and says so, while something else is written that answers another', () => {
  const one = begin({ message: { text: 'First', reply } });
  type(one, 'Second');
  becomes(one, { status: 'given', message: null }, []);
  one.box(() => {
    one.parts.drafts.of(open).set('Mine');
  });
  expect(queueText(one)).not.toContain(stays);
  one.click('Put it in the message box');
  expect(queueText(one)).toContain(stays);
  expect(field(one).value).toBe('Second');
  expect(one.parts.drafts.of(open).now()).toBe('Mine');
  expect(chosen(one)).toBeUndefined();
  one.box(() => {
    one.parts.drafts.of(open).set('');
  });
  expect(queueText(one)).not.toContain(stays);
  one.click('Put it in the message box');
  expect(one.parts.drafts.of(open).now()).toBe('Second');
  expect(chosen(one)).toEqual(reply);
});

test('a change that came too late is told, once, and the text is still there', () => {
  const one = begin();
  type(one, 'Second');
  one.click('Save');
  ends(one, 'refused', 'not_possible');
  expect(one.page.textContent).toContain(
    'The message was not changed: the agent has it already, or it was removed.',
  );
  expect(field(one).value).toBe('Second');
  // What was said of the last try goes with the next.
  one.click('Save');
  expect(one.page.textContent).not.toContain('was not changed');
  ends(one, 'done');
  expect(one.page.textContent).not.toContain('was not changed');
});

test('one that was changed or removed somewhere else meanwhile says so', () => {
  const one = begin();
  type(one, 'Mine');
  becomes(one, { message: { text: 'Theirs', attachments: files } });
  expect(queueText(one)).toContain('It was changed somewhere else, and now says: “Theirs”');
  one.click('Save');
  expect(asked(one)).toMatchObject([{ args: { edited: { text: 'Mine', attachments: files } } }]);
  ends(one, 'failed', 'interrupted');
  becomes(one, { status: 'removed', message: null }, []);
  expect(queueText(one)).toContain('This message was removed from the queue.');
  expect(field(one).value).toBe('Mine');
  one.click('Discard');
  expect(one.page.querySelector('.queue')).toBeNull();
});

test('nothing at all is no message, and Cancel leaves it as it was', () => {
  const one = begin();
  type(one, '  ');
  one.click('Save');
  expect(asked(one)).toEqual([]);
  expect(queueText(one)).toContain('There is nothing to save. Write something, or cancel');
  one.click('Cancel');
  expect(queueText(one)).toContain('First');
});

test('what is being changed outlives the screen and a break of the line', () => {
  const one = begin();
  type(one, 'Second');
  one.box(() => {
    one.seam.line.events.closed();
  });
  one.click('Save');
  expect(queueText(one)).toContain('Your change waits for a connection.');
  one.box(() => {
    one.parts.navigation.open(idOf('two'));
  });
  expect(one.page.querySelector('.queue')).toBeNull();
  one.box(() => {
    one.parts.navigation.open(open);
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.page([], 20, false, [made({ seq: 50, kind: 'queue', body: item() })]);
  });
  expect(field(one).value).toBe('Second');
});

const long = { message: { text: 'Fir', whole: 'text-text-text-text-01' } };

test('of a long message all is loaded, and all of it is sent back', async () => {
  const one = begin(long);
  one.box(() => {
    const data = btoa('First and last').replaceAll('=', '');
    one.seam.line.answer(one.seam.line.last('detail.get'), { data, size: 14 });
  });
  await vi.waitFor(async () => {
    await one.settled();
    expect(field(one).value).toBe('First and last');
  });
  expect(document.activeElement).toBe(field(one));
  one.click('Save');
  expect(asked(one)).toMatchObject([{ args: { edited: { text: 'First and last', whole: null } } }]);
});

test('a long message that does not load cannot be changed', async () => {
  const one = begin(long);
  expect(queueText(one)).toContain('Loading all of it.');
  expect(field(one).readOnly).toBe(true);
  expect(() => one.button('Save')).toThrow('no button');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'not_found');
  });
  await one.settled();
  await one.settled();
  expect(queueText(one)).toContain('All of it could not be loaded');
  expect(() => one.button('Save')).toThrow('no button');
});

test('a refusal does not take the operator out of the message box', () => {
  const one = begin();
  type(one, 'Second');
  one.click('Save');
  const message = one.page.querySelector<HTMLTextAreaElement>('[aria-label="Message"]');
  one.box(() => {
    message?.focus();
  });
  ends(one, 'refused', 'not_possible');
  expect(field(one).readOnly).toBe(false);
  expect(document.activeElement).toBe(message);
});

test('what is being changed stays on screen when the chat cannot be brought up to date', () => {
  const one = begin();
  type(one, 'Second');
  one.box(() => {
    one.seam.line.events.closed();
  });
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.refuse(one.seam.line.last('session.page'), 'busy');
  });
  expect(field(one).value).toBe('Second');
});

test('a change is shown in its own session only', () => {
  const one = begin();
  type(one, 'Second');
  one.box(() => {
    one.parts.navigation.open(idOf('two'));
  });
  one.box(() => {
    one.seam.line.page([], 20, false, []);
  });
  expect(one.page.querySelector('.queue')).toBeNull();
});

test('a change of only its files is told as well, and that they do not go into the message box', () => {
  const one = begin({ message: { text: 'First', attachments: files } });
  type(one, 'Mine');
  becomes(one, { message: { text: 'First' } });
  expect(queueText(one)).toContain('It was changed somewhere else');
  becomes(one, { status: 'given', message: null }, []);
  expect(queueText(one)).toContain('What you wrote is kept here. Without its files.');
});

// Saves what was typed, and waits a moment before anything else is pressed.
const saves = (one: OpenPage): void => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  one.click('Save');
  vi.setSystemTime(2000);
};

test('a double click on Save does not withdraw the change', () => {
  const one = begin();
  type(one, 'Second');
  saves(one);
  vi.setSystemTime(1300);
  one.click('Withdraw');
  expect(asked(one).map(({ name }) => name)).toEqual(['queue.edit']);
  vi.setSystemTime(1700);
  one.click('Withdraw');
  expect(asked(one).at(-1)).toMatchObject({ name: 'cancel' });
});

test('a change on its way to a sleeping box can be withdrawn, and what was typed is still there', () => {
  const one = begin();
  type(one, 'Second');
  saves(one);
  const [edit] = asked(one);
  one.click('Withdraw');
  expect(asked(one).at(-1)).toMatchObject({ name: 'cancel', args: { command: edit?.id } });
  // Also once a box has that wish.
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('command.send'), {});
  });
  expect(queueText(one)).toContain('Your change is being withdrawn.');
  expect(field(one).readOnly).toBe(true);
  expect(() => one.button('Withdraw')).toThrow('no button');
  seq += 1;
  one.box(() => {
    one.seam.line.entries(result(seq, { id: edit?.id, state: 'refused', code: 'cancelled' }));
  });
  expect([field(one).readOnly, field(one).value]).toEqual([false, 'Second']);
  expect(one.page.textContent).not.toContain('was not changed');
  one.click('Cancel');
  expect(queueText(one)).toContain('First');
});

test('a change that could not be withdrawn is still on its way, and one can try again', () => {
  const one = begin();
  type(one, 'Second');
  saves(one);
  const [edit] = asked(one);
  one.click('Withdraw');
  ends(one, 'failed', 'interrupted');
  expect(one.page.textContent).toContain('It was not withdrawn: Flux stopped part-way.');
  expect(queueText(one)).toContain('Your change is on its way.');
  one.click('Withdraw');
  expect(asked(one).filter(({ name }) => name === 'cancel')).toHaveLength(2);
  // It was made before that came.
  seq += 1;
  one.box(() => {
    one.seam.line.entries(result(seq, { id: edit?.id, state: 'done' }));
  });
  expect(() => field(one)).toThrow('nothing');
});

test('a change that was refused by then can be changed, whatever becomes of the wish to withdraw it', () => {
  const one = begin();
  type(one, 'Second');
  saves(one);
  const [edit] = asked(one);
  one.click('Withdraw');
  seq += 1;
  one.box(() => {
    one.seam.line.entries(result(seq, { id: edit?.id, state: 'refused', code: 'not_possible' }));
  });
  expect(field(one).readOnly).toBe(false);
  ends(one, 'failed', 'interrupted');
  expect(field(one).readOnly).toBe(false);
  expect(one.button('Save')).toBeDefined();
});
