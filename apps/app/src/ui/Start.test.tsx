// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { pushAnswers } from '../../test/push-answers.ts';
import { mount } from '../../test/mount.ts';
import { keyOn } from '../../test/paired.ts';
import { pairingAt } from '../../test/pairing-world.ts';
import type { StartWorld } from '../../test/start-world.ts';
import { pairedStart, startAt, startWorld } from '../../test/start-world.ts';
import { trials } from '../../test/trials.ts';
import type { AppStart } from '../start/app-start.ts';
import { Start } from './Start.tsx';

const fieldOf = (page: HTMLElement): HTMLInputElement => {
  const field = page.querySelector('input');
  if (field === null) throw new Error('there is no field');
  return field;
};
const settingsOf = (page: HTMLElement): HTMLElement => {
  const over = page.querySelector<HTMLElement>('dialog:not(.new-menu)');
  if (over === null) throw new Error('the settings are not open');
  return over;
};
// Puts this in the field for a link, and presses Pair.
const put = (page: HTMLElement, text: string): void => {
  fieldOf(page).value = text;
  click(page, 'Pair');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const show = async (start: AppStart, words: string): Promise<HTMLElement> => {
  const page = mount(<Start start={start} />);
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain(words);
  });
  return page;
};
const click = (page: HTMLElement, name: string): void => {
  const button = [...page.querySelectorAll('button')].find((one) => one.textContent === name);
  act(() => {
    button?.click();
  });
};
const digitsOf = async ({ visit, newLink }: StartWorld) => {
  const { start } = visit(newLink());
  const { pairing } = await startAt(start, 'pairing');
  const { digits } = await pairingAt(pairing, 'digits');
  return { start, digits };
};

test('the first screen says what to do, and that a cleared browser can be the reason', async () => {
  const { visit } = await startWorld();
  const page = await show(visit().start, 'fluxd pair');
  expect(page.textContent).toContain('Open the link');
  expect(page.textContent).toContain('the browser has cleared what Flux kept');
  expect(page.querySelector('label')?.textContent).toBe('Pairing link');
  expect(fieldOf(page).autocomplete).toBe('off');
});

test('the digits stand there alone, for eyes and for ears, and no name is near them', async () => {
  const { start, digits } = await digitsOf(await startWorld());
  const page = await show(start, digits);
  const shown = page.querySelector('.digits');
  expect(shown?.querySelector('[aria-hidden]')?.textContent).toBe(digits);
  expect(shown?.querySelector('.unseen')?.textContent).toBe(digits.replaceAll(/\B/gu, ' '));
  // What the device calls itself, which may look like digits.
  expect(page.textContent).not.toContain('Phone');
  expect(page.textContent).toContain('If not, say no');
  // A screen reader hears that they have come.
  expect(shown?.closest('output')).not.toBeNull();
});

test('a pairing that ended says why and how to try again, and the digits are gone', async () => {
  const made = await startWorld();
  const { start, digits } = await digitsOf(made);
  const page = await show(start, digits);
  act(() => {
    made.box.end.end();
  });
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain('was not let in');
  });
  expect(page.textContent).toContain('fluxd pair');
  expect(page.textContent).not.toContain(digits);
  // An app on a home screen has no other way to try again.
  put(page, made.newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
});

test('who is paired already can go on or leave it', async () => {
  const { visit, newLink } = await pairedStart();
  const first = visit(newLink()).start;
  const page = await show(first, 'paired already');
  click(page, 'Leave it as it was');
  await startAt(first, 'ready');
  expect(page.textContent).toContain('Connecting to your boxes.');

  const second = visit(newLink()).start;
  const other = await show(second, 'paired already');
  click(other, 'Pair it anew');
  const { pairing } = await startAt(second, 'pairing');
  expect(pairing.now().is).not.toBe('asking');
});

test('a member whose pairing came to nothing can leave it as it was', async () => {
  const made = await pairedStart();
  const { start } = made.visit(made.newLink());
  const page = await show(start, 'paired already');
  made.relay.isReachable = false;
  click(page, 'Pair it anew');
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain('Not paired');
  });
  click(page, 'Leave it as it was');
  await startAt(start, 'ready');
});

test('a member whose browser can keep no new key can leave it as it was', async () => {
  const made = await pairedStart();
  made.trial.mockResolvedValue(null);
  const { start } = made.visit(made.newLink());
  const page = await show(start, 'paired already');
  click(page, 'Pair it anew');
  await vi.waitFor(() => {
    act(() => {});
    expect(page.querySelector('h2')?.textContent).toContain("Flux can't pair");
  });
  click(page, 'Leave it as it was');
  await startAt(start, 'ready');
});

test('a browser that was paired in another tab meanwhile can leave that as it is', async () => {
  const made = await startWorld();
  const { start, digits } = await digitsOf(made);
  const page = await show(start, digits);
  await made.box.end.got.count(1);
  const other = made.visit(made.newLink()).start;
  const { pairing } = await startAt(other, 'pairing');
  await pairingAt(pairing, 'digits');
  await made.approve();
  await startAt(other, 'ready');
  await made.approve(made.box.calls.all[0]);
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain('paired already');
  });
  click(page, 'Leave it as it was');
  await startAt(start, 'ready');
});

test('a browser that cannot keep a key says so in plain words', async () => {
  const made = await startWorld();
  made.trial.mockResolvedValue(null);
  const { start } = made.visit(made.newLink());
  const page = await show(start, "This browser can't store the secure key Flux needs.");
  // A page of its own that a screen reader reads out, and no way on that leads nowhere.
  expect(page.querySelector('[role=alert] h2')?.textContent).toContain("Flux can't pair");
  expect(page.textContent).not.toContain('fluxd pair');
  expect(page.querySelector('button, a')).toBeNull();

  made.shelf.value = 'broken';
  // Also for one that was paired once, and has no link.
  const old = await show(made.visit().start, "This browser can't store the secure key Flux needs.");
  expect(old.querySelector('[role=alert] h2')?.textContent).toContain("Flux can't pair");

  made.trial.mockImplementation(trials.gives);
  const other = await show(made.visit().start, 'Flux cannot start here');
  expect(other.textContent).toContain('cannot be read any more');
  // And how to pair it again.
  expect(other.textContent).toContain('fluxd pair');
  made.shelf.isBroken = true;
  const stuck = await show(made.visit().start, 'does not let Flux keep its key');
  expect(stuck.textContent).toContain('a full disk');
  expect(stuck.textContent).not.toContain('fluxd pair');
});

test('a link that is put in the field pairs as one that is opened, and is nowhere after', async () => {
  const { visit, newLink } = await startWorld();
  const { page: at, start } = visit();
  const page = await show(start, 'Pairing link');
  const link = newLink();
  const field = fieldOf(page);
  put(page, link);
  expect(field.value).toBe('');
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  expect(at.location.href).toBe('https://relay.invalid/');
  expect(at.history.length).toBe(1);
  expect(document.documentElement.outerHTML).not.toContain(link.slice(-22));
});

test('what is no link of this address is refused in words that do not repeat it', async () => {
  const { visit, newLink, relay } = await startWorld();
  const { start } = visit();
  const page = await show(start, 'Pairing link');
  const other = newLink().replace('relay.invalid', 'other.invalid');
  put(page, other);
  expect(page.textContent).toContain('That is not a whole pairing link for this address.');
  expect(page.textContent).not.toContain('other.invalid');
  expect(fieldOf(page).value).toBe('');
  expect(start.now().is).toBe('no_key');
  expect(relay.sockets.all).toEqual([]);
  // A second one in a row is said anew, or a screen reader would be silent.
  const said = page.querySelector('.by-link output')?.firstChild;
  put(page, 'nothing');
  const again = page.querySelector('.by-link output')?.firstChild;
  expect(again?.textContent).toBe(said?.textContent);
  expect(again).not.toBe(said);
  expect(fieldOf(page).getAttribute('aria-invalid')).toBe('true');
});

test('a removed app is paired anew by the field below that, and nothing of before is in use', async () => {
  const made = await pairedStart();
  const { box, shelf, push, wish, connections } = made;
  const before = await keyOn(shelf);
  wish.set('on');
  push.is = 'allowed';
  const old = 'https://push.example.net/old';
  push.signedUp = { key: 'k', endpoint: old, p256dh: 'p', auth: 'a' };
  box.welcome = (end) => end.say({ type: 'removed' });
  const { page: at, start } = made.visit();
  const page = await show(start, 'This device was removed.');
  expect(page.textContent).toContain('put it in the field Pairing link below');
  put(page, made.newLink());
  click(await show(start, 'paired already'), 'Pair it anew');
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  // Until it is let in it keeps what it has.
  expect([await keyOn(shelf), push.signedUp.endpoint]).toEqual([before, old]);
  box.heard = pushAnswers.answer;
  await made.approve();
  await startAt(start, 'ready');
  expect(await keyOn(shelf)).not.toBe(before);
  // The one that was removed, and the one that is there now.
  expect(connections).toHaveLength(3);
  expect(connections[1]?.now().state).toBe('closed');
  const target = await vi.waitFor(() => {
    const asked = box.end.got.all.find((one) => pushAnswers.isTarget(one));
    expect(asked).toBeDefined();
    return JSON.stringify(asked);
  });
  expect(target).toContain('https://push.example.net/1');
  expect(target).not.toContain(old);
  expect(push.signedUp.endpoint).toBe('https://push.example.net/1');
  expect(at.location.href).toBe('https://relay.invalid/');
});

test('the settings lie over that field, so they have one of their own', async () => {
  const { box, newLink, visit } = await pairedStart();
  onTestFinished(() => {
    window.location.hash = '';
  });
  window.location.hash = '#/settings/devices';
  box.welcome = (end) => end.say({ type: 'removed' });
  const { start } = visit();
  const over = settingsOf(await show(start, 'This device was removed.'));
  expect(over.textContent).toContain('put it in the field Pairing link below');
  put(over, newLink());
  await startAt(start, 'pairing');
});
