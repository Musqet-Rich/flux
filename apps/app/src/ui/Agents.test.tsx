// @vitest-environment happy-dom
import type { OfferedAgent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { box as home, made } from '../../test/hand-line.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { newScreen, onScreen } from '../../test/new-screen.ts';

const versions = { oldest: '0.9.0', newest: '1.0.0' };
const good = madeOffers({ tested: { ...versions, is: 'tested' } });
const newer = madeOffers({ version: '1.4.0', tested: { ...versions, is: 'newer' } });
const other: OfferedAgent = {
  id: 'other',
  version: '7.0.0',
  own: 'tiny',
  models: [{ id: 'tiny', name: 'Tiny', efforts: [] }],
};

const said = ({ page }: OpenPage): string => page.querySelector('main')?.textContent ?? '';
const withAgents = (...agents: OfferedAgent[]): NewPage => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', agents)]);
  return one;
};
const links = ({ page }: OpenPage): string[] =>
  [...page.querySelectorAll('a')].map(({ href }) => href);
const start = (one: NewPage): unknown => {
  one.type('Message', 'Go');
  one.click('Start');
  return one.opens()[0]?.args;
};

test('the only agent of a box is told as text, with what it was tested with', () => {
  const one = withAgents(good);
  expect(one.button('More').getAttribute('aria-expanded')).toBe('false');
  one.click('More');
  expect(one.button('More').getAttribute('aria-expanded')).toBe('true');
  expect(said(one)).toContain('Coding toolClaude Code 1.0.0Tested');
  expect(said(one)).toContain('Flux was tested with 0.9.0 to 1.0.0.');
  expect(() => one.field('Coding tool')).toThrow('there is no field Coding tool');
  expect(links(one)).toEqual([]);
});

test('one that is newer than what was tested is told so, and starts all the same', () => {
  const one = withAgents(newer);
  expect(said(one)).toContain('Claude Code 1.4.0Untested');
  expect(said(one)).toContain(
    'It is newer than the versions Flux was tested with: 0.9.0 to 1.0.0.',
  );
  one.click('Report a problem');
  expect(one.page.querySelector('.report pre')?.textContent).toContain(
    'Coding tool: Claude Code, version 1.4.0, untested',
  );
  expect(start(one)).toMatchObject({ agent: 'claude' });
});

test('of several one can be chosen, with its own models, and the session starts with it', () => {
  const one = withAgents(good, other);
  choosers.choose(one.page, 'Model', 'Middle');
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  expect(choosers.names(one.page, 'Model')).toContain('Tiny');
  expect(choosers.names(one.page, 'Model')).not.toContain('Middle');
  expect(said(one)).toContain('Its box does not say if it was tested with Flux.');
  // What was chosen for the other one is no news here.
  expect(said(one)).not.toContain('does not have the model');
  choosers.choose(one.page, 'Model', 'Tiny');
  expect(start(one)).toMatchObject({ agent: 'other', model: 'tiny' });
});

test('one that the box has no more is not started, and that is told', () => {
  const one = withAgents(good, other);
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  one.says(['box.info', madeInfo('Harbour', [good])]);
  expect(onScreen(one)).toContain('Harbour does not have other, so it starts with Claude Code.');
  expect(start(one)).toMatchObject({ agent: 'claude' });
});

test('one not looked at yet is not said to be missing, and is what a session starts with', () => {
  const one = newScreen();
  const unchecked = { own: 'default', models: [] };
  one.says(['box.info', madeInfo('Harbour', [{ id: 'claude', ...unchecked }, other])]);
  expect(choosers.now(one.page, 'Coding tool')).toBe('Claude Code');
  expect(onScreen(one)).not.toContain('does not have');
  expect(onScreen(one)).not.toContain('it starts with other');
  expect(start(one)).toMatchObject({ agent: 'claude' });
  // The only one there is starts too, also before it was looked at.
  const alone = newScreen();
  alone.says(['box.info', madeInfo('Harbour', [{ ...other, models: [] }])]);
  expect(onScreen(alone)).toContain('Harbour does not have Claude Code, so it starts with other.');
  expect(start(alone)).toMatchObject({ agent: 'other' });
});

test('a box that has not said what it has starts the usual one, and that is told', () => {
  const one = withAgents(good, other);
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  one.says(['box.info', madeInfo('Harbour')]);
  expect(onScreen(one)).toContain(
    'Harbour has not said that it has other, so it starts with Claude',
  );
  expect(start(one)).toMatchObject({ agent: 'claude' });
});

test('who pays is said of the one that is chosen, and not of Claude Code for another', () => {
  const one = withAgents(good, other);
  one.says(
    ['account', { id: 'plan', name: 'Work plan', type: 'subscription' }],
    ['setting', { name: `box/${home}/current`, value: 'plan' }],
  );
  expect(said(one)).toContain('Uses the subscription Work plan.');
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  expect(said(one)).not.toContain('Work plan');
  expect(said(one)).toContain('It is not known who pays for other. It uses what was set up in it');
});

const plan: [string, object][] = [
  ['account', { id: 'plan', name: 'Work plan', type: 'subscription' }],
  ['setting', { name: `box/${home}/current`, value: 'plan' }],
];
const pays = ({ page }: OpenPage): string | undefined => page.querySelector('.pays')?.textContent;

test('a box that has none says so while More is closed, and names nobody who pays', () => {
  const one = withAgents();
  one.says(...plan);
  expect(one.button('More').getAttribute('aria-expanded')).toBe('false');
  expect(pays(one)).toBe(
    'Harbour has no coding tool that Flux can run, so a session waits until it does.',
  );
  expect(said(one)).not.toContain('Work plan');
  expect(said(one)).not.toContain('has not said which models it has');
  // Another one is there, so it starts with that and says so.
  one.says(['box.info', madeInfo('Harbour', [other])]);
  expect(onScreen(one)).toContain('Harbour does not have Claude Code, so it starts with other.');
  expect(pays(one)).toContain('It is not known who pays for other.');
  one.says(['box.info', madeInfo('Harbour', [good])]);
  expect(pays(one)).toBe('Uses the subscription Work plan.');
});

test('a box that has none is not said to start with another than the one picked', () => {
  const one = withAgents(good, other);
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  one.says(['box.info', madeInfo('Harbour', [good])]);
  expect(onScreen(one)).toContain('so it starts with Claude Code');
  one.says(['box.info', madeInfo('Harbour', [])]);
  expect(said(one)).not.toContain('it starts with');
  expect(pays(one)).toContain('Harbour has no coding tool that Flux can run');
});

test('a box that has none, or has not said it, is told as such', () => {
  expect(said(withAgents())).toContain('Harbour has none that Flux can run.');
  const silent = newScreen();
  silent.says(['box.info', madeInfo('Harbour')]);
  silent.says(...plan);
  expect(said(silent)).toContain('Harbour has not said yet which ones it has.');
  // It may well have one, so who pays is said.
  expect(pays(silent)).toBe('Uses the subscription Work plan.');
});

const broken = madeOffers({
  version: null,
  models: [],
  trouble: 'Claude Code 2.0.1 does not do all that Flux needs.',
});

test('one that cannot be used is told before the start, with what is wrong and what helps', () => {
  const one = withAgents(broken);
  one.says(...plan);
  expect(one.button('More').getAttribute('aria-expanded')).toBe('false');
  expect(pays(one)).toBe(
    'Claude Code on Harbour cannot be used. Claude Code 2.0.1 does not do all that Flux needs. Mend it there, or update it if it is too old. A session waits until then.',
  );
  expect(said(one)).toContain('Claude CodeCannot be used');
  expect(said(one)).not.toContain('Work plan');
  expect(said(one)).not.toContain('has not said which models it has');
  one.says(['box.info', madeInfo('Harbour', [good])]);
  expect(pays(one)).toBe('Uses the subscription Work plan.');
  expect(said(one)).not.toContain('Cannot be used');
});

test('of another one that works nothing is said to be wrong', () => {
  const one = withAgents(broken, other);
  choosers.choose(one.page, 'Coding tool', 'other 7.0.0');
  expect(pays(one)).not.toContain('cannot be used');
});

const secret = 'zebra';

// A page on which every name, text and address is private.
const privatePage = (page: string): OpenPage => {
  const one = openPage(
    [
      madeRow('one', {
        title: `${secret} title`,
        state: madeState({
          repo: { remote: `example.com/${secret}/web` },
          branch: `${secret}-branch`,
          folder: `/home/${secret}/web`,
        }),
      }),
    ],
    { open: idOf('one'), settings: { page } },
  );
  const agent = { ...newer, version: `1.4.0-${secret}`, own: secret };
  const model = { id: secret, name: secret, about: secret, runs: secret, efforts: [secret] };
  const info = {
    ...madeInfo(`${secret} box`, [{ ...agent, models: [model] }]),
    version: `3.0.0-${secret}`,
    system: secret,
    addresses: [`ws://${secret}.example.com:8798`],
    relays: [`https://${secret}.example.com`],
  };
  one.box(() => {
    const chat = { id: 'm1', from: 'operator', turn: 't1', text: `${secret} chat` };
    one.seam.line.page([made({ seq: 1, kind: 'msg.user', body: chat })], 1);
    one.seam.line.live('boxes', { box: home, awake: true });
    one.seam.line.entries(
      madeValue(101, 'box.info', info),
      madeValue(102, 'account', { id: `${secret} id`, name: secret, type: 'api' }),
      madeValue(103, 'setting', { name: `box/${home}/name`, value: `${secret} desk` }),
      madeValue(104, 'setting', { name: 'instructions', value: `${secret} words` }),
    );
  });
  return one;
};

test.each(['help', 'boxes'])('the report on the page %s has nothing private in it', (page) => {
  const one = privatePage(page);
  expect(one.page.textContent).toContain(`${secret} chat`);
  one.click('Report a problem');
  const [href = ''] = links(one);
  const report = one.page.querySelector('.report pre')?.textContent;
  // What is shown is all of what the link has.
  const { title, body } = Object.fromEntries(new URL(href).searchParams);
  expect(report).toBe(`${title}\n\n${body}`);
  expect(report).toContain('Coding tool: Claude Code, version not known, untested');
  expect(decodeURIComponent(href)).not.toContain(secret);
  expect(decodeURIComponent(href)).not.toContain(home);
});

test('the report is shown before it can be opened, and is about the box that is chosen', () => {
  const one = openPage([], { settings: { page: 'help' } });
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: true });
    one.seam.line.entries(
      madeValue(101, 'box.info', { ...madeInfo('Harbour', [good]), system: 'linux' }),
    );
  });
  const button = one.button('Report a problem');
  const shown = one.page.querySelector<HTMLElement>(
    `[id="${button.getAttribute('aria-controls')}"]`,
  );
  expect(shown?.hidden).toBe(true);
  one.click('Report a problem');
  expect(shown?.hidden).toBe(false);
  expect(shown?.textContent).toContain('System of the box: Linux');
});
