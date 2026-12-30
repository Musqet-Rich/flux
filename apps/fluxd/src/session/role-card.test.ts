import { expect, test } from 'vitest';

import { fluxTools } from './flux-tools.ts';
import { reportTool } from './report-tool.ts';
import { type CardAsked, roleCard } from './role-card.ts';

const notes = '/data/notes/s1.md';
const card = (role: CardAsked['role'], manager?: string): string =>
  roleCard.cardOf({ role, manager, notes, tools: [], canLead: false }) ?? '';

test('an ordinary session has none', () => {
  const asked = { role: 'ordinary', manager: undefined, notes, tools: [], canLead: false } as const;
  expect(roleCard.cardOf(asked)).toBeNull();
});

test.each([
  ['director', undefined, 'You are the Director. You take your orders from the operator'],
  ['lead', 'The boss', 'You are a Lead. You report to the Director, "The boss". Builders may'],
  ['lead', undefined, 'You report to the Director. There is none at the moment, so the operator'],
  ['builder', 'The door', 'you do the work yourself. You report to the Lead "The door". Nobody'],
  ['builder', undefined, 'You report to a Lead. Yours is not there at the moment, so the operator'],
] as const)('a %s with the manager %s is told where it stands', (role, manager, words) => {
  const text = card(role, manager);
  expect(text).toMatch(
    /^This is from Flux\. .* in place of any role that Flux gave you before\.\n\n/u,
  );
  expect(text).toContain(words);
  expect(text).toContain('If several messages come at once, each has its own.');
});

test('only managers keep notes, hear of their tools and leave alone what the operator stopped', () => {
  for (const text of [card('director'), card('lead', 'x')]) {
    expect(text).toContain(`Keep notes in the file \`${notes}\``);
    expect(text).toContain('You have no tools for your team yet.');
    expect(text).toContain('Never have it started or opened again on your own judgement.');
  }
  expect(card('builder', 'x')).not.toMatch(/notes|tools|judgement/u);
});

test('those that report are told of their report, and only the Director of a short account', () => {
  const account = 'End every turn with a short account';
  expect(card('director')).toContain(account);
  for (const role of ['lead', 'builder'] as const) {
    const text = roleCard.cardOf({ role, manager: 'x', notes, ...fluxTools.onCard(role) });
    expect(text).toContain('\n- End every turn with `flux_report`.');
    expect(text).not.toContain(account);
  }
  // It leads nobody with that.
  expect(fluxTools.onCard('lead', [reportTool]).canLead).toBe(false);
  expect(fluxTools.onCard('director').tools.join(' ')).not.toContain('flux_report');
});

test('an order still works after a stop, one level up as well', () => {
  const order = 'If you were stopped, also by the operator, and then get an order from';
  expect(card('lead', 'x')).toContain(`${order} the Director, follow it`);
  expect(card('builder', 'x')).toContain(`${order} your Lead or the Director, follow it`);
});

// Instead of `most` for the hook, so that what is to come has room as well.
test('each stays short, with the longest title and a long path', () => {
  const [manager, path] = ['x'.repeat(500), `/${'long/'.repeat(100)}s1.md`];
  for (const role of ['director', 'lead', 'builder'] as const) {
    const asked = { role, manager, notes: path, ...fluxTools.onCard(role) };
    expect(roleCard.cardOf(asked)?.length).toBeLessThan(3000);
  }
});

test('the sentence of a tool stands with the tool, and one to lead with takes out that there are none', () => {
  const report = { onCard: { lead: 'Report with `a_third`.' } };
  const tools = [
    report,
    {
      leads: true,
      onCard: { director: 'Open Leads with `made_up`.', lead: 'Open Builders with `made_up`.' },
    },
    {},
    { onCard: { lead: 'Read them with `another`.' } },
  ];
  const text = (role: 'director' | 'lead' | 'builder'): string | null =>
    roleCard.cardOf({ role, manager: 'x', notes, ...fluxTools.onCard(role, tools) });
  expect(text('lead')).toContain(
    '\n- Report with `a_third`.\n- Open Builders with `made_up`.\n- Read them with `another`.\n- If the operator stopped',
  );
  expect(text('director')).toContain('\n- Open Leads with `made_up`.\n');
  expect(`${text('director')} ${text('lead')}`).not.toContain('You have no tools');
  // A Lead that can only report has none for its team yet.
  const own = { role: 'lead', manager: 'x', notes, ...fluxTools.onCard('lead', [report]) } as const;
  expect(roleCard.cardOf(own)).toContain('`a_third`.\n- You have no tools for your team yet.');
  // One that needs no word there says none.
  expect(text('builder')).toBe(card('builder', 'x'));
});

test.each([
  ['director', 'a Lead'],
  ['lead', 'a Builder'],
] as const)('a %s is told of the tool that opens %s, and a Builder is not', (role, whom) => {
  const text = roleCard.cardOf({ role, manager: 'x', notes, ...fluxTools.onCard(role) });
  expect(text).toContain(`- \`flux_open\` opens ${whom} that reports to you.`);
  expect(text).not.toContain('You have no tools for your team yet');
  expect(fluxTools.onCard('builder').tools.join(' ')).not.toContain('flux_open');
});

test('both that lead are told once of the tool that shows their team, and a Builder is not', () => {
  const told = (['director', 'lead', 'builder'] as const).map(
    (role) => fluxTools.onCard(role).tools.filter((words) => words.includes('`flux_read`')).length,
  );
  expect(told).toEqual([1, 1, 0]);
});
