import { expect, test } from 'vitest';

import { nudgeTexts } from './nudge-texts.ts';

// ADR 0063 § 6: the warning's and the nudge's words, which writes are commands, and the input
// estimate.

test('the warning and the nudge name the size in thousands and the notes file, and no tool', () => {
  expect(nudgeTexts.warning(312_400)).toBe(
    'Flux: your context is 312k tokens, so Flux will compact it when this turn ends. Write what you need to carry on, including any question you are waiting on, to .flux/state.md now, then finish the turn as usual.',
  );
  expect(nudgeTexts.nudge(312_400)).toBe(
    "Flux: your context is 312k tokens, so Flux will compact it when this turn ends. Write what you need to carry on, including any question you are waiting on, to .flux/state.md, then end your turn. Don't call flux_ask, flux_notify or flux_report in this turn.",
  );
  for (const text of [nudgeTexts.warning(1), nudgeTexts.nudge(1), nudgeTexts.notNow]) {
    expect(text).not.toContain('flux_compact');
  }
});

test.each([
  '/compact',
  '/compact keep the plan',
  ' /clear',
  '/model opus',
  '/effort high',
  '/cost',
])('%s changes a setting or shows something, so it starts no sequence', (text) => {
  expect(nudgeTexts.isSetting(text)).toBe(true);
});

test.each(['/code-review', '/loop 5m check ci', 'fix /model docs'])('%s is work', (text) => {
  expect(nudgeTexts.isSetting(text)).toBe(false);
});

test('a slash command is held alone; a message mentioning one is a write', () => {
  expect(nudgeTexts.kindOf('/code-review')).toBe('command');
  expect(nudgeTexts.kindOf('fix /model docs')).toBe('write');
  expect(nudgeTexts.isCommand('/')).toBe(false);
});

test('the estimate is four characters a token, and an image as the largest', () => {
  const image = { mime: 'image/png', size: 10 };
  const pdf = { mime: 'application/pdf', size: 10 };
  expect(nudgeTexts.estimate('abcdefghi', [image, pdf])).toBe(3 + 1600);
});

test('the note after a compaction tells a finished agent not to report again', () => {
  expect(nudgeTexts.resume.startsWith('Flux: you have compacted.')).toBe(true);
  expect(nudgeTexts.resume).toContain('done and reported before you compacted');
  expect(nudgeTexts.resume).toContain('without reporting it again');
});
