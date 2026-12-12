import { expect, test } from 'vitest';

import { nudgeTexts } from './nudge-texts.ts';

// ADR 0042 § 20: the nudge's words, which writes are commands, and the input estimate.

test('the nudge names the size in thousands and the notes file', () => {
  expect(nudgeTexts.nudge(312_400)).toBe(
    "Flux: your context is 312k tokens. Write what you need to carry on, including any question you are waiting on, to .flux/state.md, then call flux_compact with focus 'read .flux/state.md first'. Don't call flux_ask or flux_notify in this turn.",
  );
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
