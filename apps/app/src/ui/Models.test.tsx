// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { box as home, result } from '../../test/hand-line.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { newScreen, onScreen, second } from '../../test/new-screen.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

const { choose, dialog, names, now, of } = choosers;

const setting = (seq: number, name: string, value: unknown): string =>
  madeValue(seq, 'setting', { name, value });
const lastSent = ({ seam }: OpenPage): unknown => seam.line.last('command.send').params;
const text = ({ page }: OpenPage): string =>
  page.querySelector('dialog:not(.new-menu)')?.textContent ?? '';

const details = (more: Parameters<typeof madeState>[0] = {}, isAwake = true): OpenPage => {
  const row = madeRow('one', { state: madeState(more) });
  const one = openPage([row], { open: idOf('one'), isDetails: true });
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'box.info', madeInfo('Harbour', [madeOffers()])));
    one.seam.line.live('boxes', { box: home, awake: isAwake });
  });
  act(() => {
    one.parts.panel.change({ folds: ['Session'] });
  });
  return one;
};

test('a default model and effort are saved for their agent, and go back to its own', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: true });
    one.seam.line.entries(madeValue(3, 'box.info', madeInfo('Harbour', [madeOffers()])));
  });
  expect(now(dialog(one.page), 'Model')).toBe("The agent's own, Large (default)");
  choose(dialog(one.page), 'Model', 'Middle');
  expect(one.seam.line.last('value.set').params).toMatchObject({
    body: { name: 'model/claude', value: 'middle' },
  });
  expect(names(dialog(one.page), 'Effort')).toEqual(["The agent's own (default)", 'Low']);
  one.box(() => {
    one.seam.line.entries(setting(9, 'effort/claude', 'low'));
  });
  choose(dialog(one.page), 'Effort', "The agent's own (default)");
  expect(one.seam.line.last('value.set').params).toMatchObject({
    body: { name: 'effort/claude', value: null },
    stamp: 9,
  });
});

test('a new session has the default chosen, and sends only what is chosen for it', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  one.says(['setting', { name: 'model/claude', value: 'middle' }]);
  expect(now(one.page, 'Model')).toBe('Default: Middle');
  expect(one.page.textContent).toContain('For most work');
  one.type('Message', 'Go');
  choose(one.page, 'Model', 'Large');
  choose(one.page, 'Effort', 'High');
  one.click('Start');
  expect(one.opens()[0]?.args).toMatchObject({ model: 'default', effort: 'high' });
  expect(of(one.page, 'Model').disabled).toBe(true);
});

test('with nothing chosen no model and no effort is sent, whatever the default comes to', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  one.says(['setting', { name: 'model/claude', value: 'middle' }]);
  one.says(['setting', { name: 'effort/claude', value: 'low' }]);
  expect(now(one.page, 'Model')).toBe('Default: Middle');
  one.type('Message', 'Go');
  one.click('Start');
  expect(one.opens()[0]?.args).toEqual({ agent: 'claude', title: 'Go', message: { text: 'Go' } });
});

test('an effort that the next model lacks is not sent, and one without any offers none', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  one.type('Message', 'Go');
  choose(one.page, 'Effort', 'High');
  choose(one.page, 'Model', 'Small');
  expect(() => of(one.page, 'Effort')).toThrow('nothing to choose');
  expect(one.page.textContent).toContain('Small has no efforts to choose from.');
  one.click('Start');
  expect(one.opens()[0]?.args).toMatchObject({ model: 'small' });
  expect(one.opens()[0]?.args).not.toHaveProperty('effort');
});

test('what one box has is not offered on another, nor sent to it', () => {
  const one = newScreen();
  const small = madeOffers({ own: 'small', models: madeOffers().models.slice(-1) });
  const info = JSON.parse(madeValue(80, 'box.info', madeInfo('Attic', [small]))) as object;
  one.box(() => {
    one.seam.line.live('boxes', { box: second, awake: true });
    one.seam.line.entries(JSON.stringify({ ...info, log: `${second}.run1` }));
  });
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  one.type('Message', 'Go');
  choose(one.page, 'Model', 'Middle');
  act(() => {
    one.parts.fresh.box.set(second);
  });
  expect(names(one.page, 'Model')).toEqual(['Default: Small', 'Small']);
  expect(onScreen(one)).toContain(
    'Attic does not have the model middle, so it starts with the default.',
  );
  one.click('Start');
  expect(one.opens()[0]?.to).toBe(second);
  expect(one.opens()[0]?.args).not.toHaveProperty('model');
});

test('a choice was for one session, and the next begins with the default', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  one.type('Message', 'Go');
  choose(one.page, 'Model', 'Middle');
  one.click('Start');
  one.begins(String(one.opens()[0]?.id), 'one');
  act(() => {
    one.parts.navigation.openNew();
  });
  expect(now(one.page, 'Model')).toBe('Default: Large');
});

test('a box that does not say what it has starts with the default', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour')]);
  expect(() => of(one.page, 'Model')).toThrow('nothing to choose');
  expect(one.page.textContent).toContain('Harbour has not said which models it has');
});

test('the details say whose choice it is and what really answered', () => {
  const one = details({ model: 'middle', answered: { turn: 'turn-1', model: 'made-large' } });
  expect(now(one.page, 'Model')).toBe('Middle');
  expect(text(one)).toContain('Chosen for this session. A change applies from the next request.');
  expect(text(one)).toContain('This session follows the default. A change applies from the next');
  expect(text(one)).toContain('The last answer came from Large.');
});

test('the line for what answered last is there before the first answer', () => {
  const one = details({ model: 'middle' });
  const line = one.page.querySelector('.late-note');
  expect(line?.textContent).toBe('The model that answers is named here after each answer.');
  act(() => {
    const state = madeState({ answered: { turn: 'turn-1', model: 'made-large' } });
    one.seam.line.live('session', madeRow('one', { state }));
  });
  expect(one.page.querySelector('.late-note')).toBe(line);
  expect(line?.textContent).toBe('The last answer came from Large.');
});

test('a change is a command to the session, in sight at once, and gone once it is done', () => {
  const one = details();
  choose(one.page, 'Model', 'Middle');
  expect(lastSent(one)).toMatchObject({
    name: 'session.model',
    to: idOf('one'),
    args: { model: 'middle' },
  });
  expect(now(one.page, 'Model')).toBe('Middle');
  expect(text(one)).toContain('Being changed on Harbour.');
  const { id } = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.live('session', madeRow('one', { state: madeState({ model: 'middle' }) }));
    one.seam.line.entries(result(50, { id, state: 'done', code: null }));
  });
  expect(now(one.page, 'Model')).toBe('Middle');
  expect(text(one)).not.toContain('Being changed');
  // On another device.
  one.box(() => {
    one.seam.line.live('session', madeRow('one', { state: madeState({ model: 'small' }) }));
  });
  expect(now(one.page, 'Model')).toBe('Small');
  expect(of(one.page, 'Effort').disabled).toBe(true);
});

test('a box that sleeps changes it when it wakes, and one that refuses says so', () => {
  const one = details({}, false);
  choose(one.page, 'Effort', 'High');
  expect(text(one)).toContain('Harbour applies this when it wakes.');
  const { id } = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.entries(result(50, { id, state: 'refused', code: 'unsupported' }));
  });
  expect(text(one)).toContain('The model or effort was not changed: its box is too old for this.');
  expect(now(one.page, 'Effort')).toBe("Default: the agent's own");
});

test('what became of a change goes with the next one', () => {
  const one = details();
  choose(one.page, 'Model', 'Middle');
  const first = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.entries(result(50, { id: first.id, state: 'refused', code: 'unsupported' }));
  });
  choose(one.page, 'Model', 'Small');
  const next = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.live('session', madeRow('one', { state: madeState({ model: 'small' }) }));
    one.seam.line.entries(result(51, { id: next.id, state: 'done', code: null }));
  });
  expect(now(one.page, 'Model')).toBe('Small');
  expect(text(one)).not.toContain('was not changed');
});

test('of two changes in a row the first is still on its way', () => {
  const one = details();
  choose(one.page, 'Model', 'Middle');
  choose(one.page, 'Effort', 'Low');
  expect([now(one.page, 'Model'), now(one.page, 'Effort')]).toEqual(['Middle', 'Low']);
});

test('of two changes of one thing the later one is in sight', () => {
  const one = details();
  choose(one.page, 'Model', 'Middle');
  choose(one.page, 'Model', 'Small');
  expect(now(one.page, 'Model')).toBe('Small');
});

test('a change of one session is not shown in another', () => {
  const rows = ['one', 'two'].map((name) => madeRow(name, { state: madeState() }));
  const one = openPage(rows, { open: idOf('one'), isDetails: true });
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'box.info', madeInfo('Harbour', [madeOffers()])));
  });
  act(() => {
    one.parts.panel.change({ folds: ['Session'] });
  });
  choose(one.page, 'Model', 'Middle');
  act(() => {
    one.parts.navigation.open(idOf('two'));
    one.parts.navigation.openDetails();
  });
  expect(now(one.page, 'Model')).toBe('Default: Large');
  expect(text(one)).not.toContain('Being changed');
});

test('a default that no box has is still there to see', () => {
  const one = openPage([], { settings: { page: 'defaults' } });
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: true });
    one.seam.line.entries(madeValue(3, 'box.info', madeInfo('Harbour', [madeOffers()])));
    one.seam.line.entries(setting(9, 'model/claude', 'huge'));
  });
  expect(now(dialog(one.page), 'Model')).toBe('huge');
  expect(text(one)).toContain('Not on Harbour');
});

test('without a connection a change waits with the page, and says so', () => {
  const one = details();
  one.box(() => {
    one.seam.line.events.closed();
  });
  choose(one.page, 'Model', 'Small');
  expect(text(one)).toContain('Keep this page open: it is sent once there is one.');
});

test('the details open from the chat and close to it', () => {
  const one = openPage([madeRow('one')], { open: idOf('one') });
  one.click('Details');
  expect(document.activeElement?.textContent).toBe('one');
  one.click('Close details');
  expect(one.page.querySelector('dialog:not(.new-menu)')).toBeNull();
  expect(one.parts.navigation.now().session).toBe(idOf('one'));
});

test('a box with an agent that has no models counts as one that has not said them', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers({ models: [] })])]);
  expect(() => of(one.page, 'Model')).toThrow('nothing to choose');
  expect(one.page.textContent).toContain('Harbour has not said which models it has');
});

test('a change that began and got no answer in time says so, and is not taken for the choice', () => {
  vi.useFakeTimers({ now: 0 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const one = details();
  choose(one.page, 'Model', 'Middle');
  const { id } = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.entries(result(50, { id, state: 'started', code: null }));
  });
  expect(now(one.page, 'Model')).toBe('Middle');
  act(() => {
    // Past its time, without all the looks at the clock on the way there.
    vi.setSystemTime(8 * 24 * 3600 * 1000);
    vi.advanceTimersByTime(30_000);
  });
  expect(text(one)).toContain('The model or effort was not changed: no answer in time.');
  expect(now(one.page, 'Model')).toBe('Default: Large');
});

test('the details say that no agent tells its effort', () => {
  expect(text(details())).toContain('No agent says which effort it really ran with.');
});

test('what becomes of a change is in an element that has it read out', () => {
  const one = details();
  const said = dialog(one.page).querySelector('output');
  expect(said?.textContent).toBe('');
  choose(one.page, 'Model', 'Middle');
  expect(said?.textContent).toBe('Being changed on Harbour.');
});

test('between the end of a change and the new row of its session the choice stays', () => {
  const one = details();
  const done = (seq: number): void => {
    const { id } = lastSent(one) as { id: string };
    one.box(() => {
      one.seam.line.entries(result(seq, { id, state: 'done', code: null }));
    });
  };
  choose(one.page, 'Model', 'Middle');
  done(50);
  expect(now(one.page, 'Model')).toBe('Middle');
  expect(text(one)).not.toContain('Being changed');
  choose(one.page, 'Effort', 'Low');
  done(51);
  expect(now(one.page, 'Model')).toBe('Middle');
  expect(now(one.page, 'Effort')).toBe('Low');
  // From here on the row says it, whatever it says.
  one.box(() => {
    one.seam.line.live('session', madeRow('one', { state: madeState({ model: 'small' }) }));
  });
  expect(now(one.page, 'Model')).toBe('Small');
});

test('a change that was refused is not taken for the choice once another is made', () => {
  const one = details();
  choose(one.page, 'Model', 'Middle');
  const { id } = lastSent(one) as { id: string };
  one.box(() => {
    one.seam.line.entries(result(50, { id, state: 'refused', code: 'unsupported' }));
  });
  choose(one.page, 'Effort', 'Low');
  expect(now(one.page, 'Model')).toBe('Default: Large');
});
