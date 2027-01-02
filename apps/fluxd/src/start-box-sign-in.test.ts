// @full-writes
import type { Dirent } from 'node:fs';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { hereWith } from '../test/here-with.ts';
import { link, marked, says, signingAgent } from '../test/pretend-log-in.ts';
import type { WholeBox } from '../test/whole-box.ts';
import { wholeBox } from '../test/whole-box.ts';
import { boxContents } from './remove/box-contents.ts';
import { signInAsks } from '@flux/protocol';

// The files in there that have one of these words in them, or in their name.
const withWords = (folder: string, words: readonly string[]): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one: Dirent) => one.isFile())
    .map((one) => join(one.parentPath, one.name))
    .filter((path) => {
      const text = `${path}\n${readFileSync(path, 'latin1')}`;
      return words.some((word) => text.includes(word));
    });

// A whole fluxd whose agent signs in with this script, for a person who is signed in already.
const signingBox = async (script = says()): Promise<WholeBox & { persons: () => unknown }> => {
  const whole = await wholeBox();
  const usual = join(whole.home, '.claude');
  mkdirSync(usual);
  const file = join(usual, '.credentials.json');
  writeFileSync(file, 'made up');
  const agent = signingAgent(script);
  const runs = () => Promise.resolve(hereWith(agent));
  return {
    ...whole,
    start: (options) => whole.start({ runs, ...options }),
    persons: () => [readdirSync(usual), readFileSync(file, 'utf8'), statSync(file).mtimeMs],
  };
};

test('a whole sign-in over two lines leaves its link and its codes nowhere', async () => {
  const whole = await signingBox();
  const before = whole.persons();
  const box = await whole.start();
  const first = await checkApp(whole);
  const [begun] = await first.ask('signin.begin', {});
  expect(begun?.link).toBe(link);
  const code = `short-${marked.code}#1`;
  const id = String(begun?.id);
  const again = await first.refusal('signin.code', { id, code });
  // As when the phone goes to the browser.
  first.close();
  const app = await checkApp(whole);
  expect(await app.ask('signin.now', {})).toEqual([begun]);
  const wrong = await app.refusal('signin.code', { id, code: `wrong-${marked.code}#1` });
  const [other] = await app.ask('signin.begin', {});
  const right = { id: String(other?.id), code: `good-${marked.code}#1` };
  const [end] = await app.ask('signin.code', right);
  expect(end?.account.name).toBe('p@example.invalid');
  expect([again.code, wrong.code]).toEqual(['bad_code', 'refused']);
  const told = JSON.stringify([again, wrong, end, whole.said]);
  // While it runs, and after it.
  expect(withWords(whole.home, Object.values(marked))).toEqual([]);
  await box.close();
  expect(withWords(whole.home, Object.values(marked))).toEqual([]);
  expect(told).not.toMatch(/MARKED/u);
  expect(whole.said).toEqual([]);
  expect(whole.persons()).toEqual(before);
  expect(boxContents(whole.folder, true).foreign).toEqual([]);
  expect(readdirSync(join(whole.folder, 'accounts'))).toHaveLength(1);
});

test('a question with what is no code is refused without a word of it', async () => {
  const whole = await signingBox();
  await whole.start();
  const app = await checkApp(whole);
  const [begun] = await app.ask('signin.begin', {});
  const bad = [5, `${marked.code}\n#1`, `${marked.code}#${'x'.repeat(100_000)}`];
  const all = await Promise.all(
    bad.map((code) => app.refusal('signin.code', { id: begun?.id, code })),
  );
  expect(all.map(({ code }) => code)).toEqual(['bad_request', 'bad_code', 'bad_code']);
  expect(JSON.stringify([all, whole.said])).not.toContain(marked.code);
  expect(withWords(whole.home, [marked.code])).toEqual([]);
});

test('no sign-in on another box can be asked for through this one', async () => {
  const whole = await signingBox();
  await whole.start();
  const app = await checkApp(whole);
  const { code } = await app.refusal('signin.begin', {}, whole.app.id);
  expect(code).toBe('not_found');
  expect(await app.ask('signin.now', {})).toEqual([{}]);
});

test('the box ends a sign-in that waits when fluxd ends, and says that it can do this', async () => {
  const whole = await signingBox(`trap '' TERM\n${says()}`);
  const box = await whole.start();
  const app = await checkApp(whole);
  const [info] = await app.ask('values.list', {});
  expect(JSON.stringify(info)).toContain(signInAsks.name);
  await app.ask('signin.begin', {});
  await box.close();
  expect(readdirSync(join(whole.folder, 'accounts'))).toEqual([]);
});
