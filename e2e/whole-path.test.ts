import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { startRelay } from './start-relay.ts';
import { startBrowser } from './test/browser.ts';
import { madeUpBox } from './test/made-up-box.ts';
import type { Page } from './test/page.ts';
import { openPage } from './test/page.ts';
import type { Program } from './test/program.ts';
import { program } from './test/program.ts';

// The whole path: a real browser with the built app, the built relay, the built fluxd, and a
// scripted agent in place of Claude Code. No account and no sign-in, nothing outside this machine,
// and nothing that runs here already is touched. Run by `pnpm run e2e:path`, which builds first.

type Env = Record<string, string>;

const question = 'Are they the same? (yes/no) ';

// Types `fluxd pair` and gives the link, and what says yes if the box shows these digits.
const pair = async (
  t: TestContext,
  env: Env,
): Promise<{ link: string; confirm: (digits: string) => Promise<string> }> => {
  const terminal = program.typed(t, env, 'pair');
  const [link = ''] = /https?:\S+#\S+/u.exec(await terminal.until('Ctrl-C ends it.')) ?? [];
  const confirm = async (digits: string): Promise<string> => {
    const screen = await terminal.until(question);
    assert.ok(/^\d{6}$/u.test(digits) && screen.includes(`  ${digits}`), 'other digits');
    terminal.type('yes');
    const [, id = ''] = /Its id is ([\w-]+)/u.exec(await terminal.until('Its id is')) ?? [];
    await terminal.ended;
    return id;
  };
  return { link, confirm };
};

// Writes a message in the open session and sends it.
const send = async (page: Page, text: string): Promise<void> => {
  await page.write('Message', text);
  await page.press('Send');
};

// The chat has these messages, answers and lines, and no others. Who said each is left out.
const hasChat = async (page: Page, expected: readonly string[]): Promise<void> => {
  const shown = await page.texts('.me:not(.words), .ag, .fact', expected.length);
  const texts = shown.map((text) => text.replace(/^(?:You|Agent|Flux):\s*/u, '').trim());
  assert.deepEqual(texts, expected);
};

const remove = async (t: TestContext, env: Env, member: string): Promise<void> => {
  const terminal = program.typed(t, env, `members remove ${member}`);
  await terminal.until('It cannot be undone. (yes/no) ');
  terminal.type('yes');
  await terminal.until('Removed: ');
  await terminal.ended;
};

// Lets the page in by its link, and gives the id it has as a member.
const letIn = async (t: TestContext, env: Env, page: Page): Promise<string> => {
  const { link, confirm } = await pair(t, env);
  await page.open(link);
  await page.shows('Compare these six digits');
  const [digits = ''] = await page.texts('.digits [aria-hidden]', 1);
  const member = await confirm(digits);
  await page.shows('No sessions yet.');
  return member;
};

// Starts a session on the screen for it, and is taken to it.
const startSession = async (page: Page, folder: string, text: string): Promise<void> => {
  await page.press('New');
  await page.shows('What needs doing?');
  await page.shows('Uses the subscription somebody@example.com.');
  await page.write('Message', text);
  await page.write('Folder, if it matters', folder);
  await page.shows('Starts in that folder.');
  assert.equal((await page.texts('select option', 1)).length, 1);
  await page.press('Start');
  await page.shows(`re: ${text}`);
  assert.deepEqual(await page.texts('.row b', 1), [text]);
};

const stopTurn = async (page: Page): Promise<void> => {
  await send(page, 'wait until I stop you');
  await page.shows('begun: wait until I stop you');
  await page.press('Stop');
  await page.shows('Stopped');
};

const untilStop = ['one', 're: one', 'two', 're: two'].concat(
  'wait until I stop you',
  'begun: wait until I stop you',
  'Stopped',
);

// Kills fluxd in the middle of a turn, with one message that waits for the end of that turn, one
// that fluxd may or may not have got, and one that is sent while there is no fluxd.
const killInTurn = async (page: Page, fluxd: Program): Promise<void> => {
  await send(page, 'wait for ever');
  await page.shows('begun: wait for ever');
  await send(page, 'three');
  await page.shows('Read as soon as it can be.');
  await send(page, 'four');
  fluxd.child.kill('SIGKILL');
  await fluxd.ended;
  await page.shows('Disconnected.');
  await send(page, 'five');
  await page.shows('Waits for a connection');
};

const why = 'fluxd was ended during this turn, and the agent with it.';
const carryOn = `This is from Flux. ${why} A command that was running may or may not have taken effect, so look before you run it again. Now carry on where you stopped.`;
const afterKill = ['wait for ever', 'Its work was cut off', why, carryOn, `re: ${carryOn}`].concat(
  ['three', 'four', 'five'].flatMap((text) => [text, `re: ${text}`]),
);

await test('from the link to the removal', { timeout: 180_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  const { env, project, read } = await madeUpBox(t, address);
  const fluxd = await program.fluxd(t, env);
  const page = openPage(await startBrowser(t));

  // Said if the test fails, so that it is known how far it came.
  t.diagnostic('the app is let in by a link and digits');
  const app = await letIn(t, env, page);

  t.diagnostic('a session is started, and shows in the list');
  await startSession(page, project, 'one');

  t.diagnostic('a message is answered, and a turn stopped');
  await send(page, 'two');
  await page.shows('re: two');
  await stopTurn(page);
  await page.reload();
  await hasChat(page, untilStop);

  t.diagnostic('fluxd is killed, and started again');
  await killInTurn(page, fluxd);
  const again = await program.fluxd(t, env);
  await page.shows('re: five');
  await page.shows('Finished');
  await hasChat(page, [...untilStop, ...afterKill]);
  // The chat shows what fluxd wrote down. This is what the agent was given.
  const given = ['one', 'two', 'wait until I stop you', 'wait for ever', carryOn].concat([
    'three',
    'four',
    'five',
  ]);
  assert.deepEqual(
    await read(),
    given.map((text) => ({ folder: project, text })),
  );

  t.diagnostic('the app is removed');
  await remove(t, env, app);
  await page.shows('This device was removed.');
  again.child.kill('SIGTERM');
  assert.equal(await again.ended, 0);
});
