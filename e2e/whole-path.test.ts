import assert from 'node:assert/strict';
import { basename } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { startRelay } from './start-relay.ts';
import { startBrowser } from './test/browser.ts';
import type { MadeUpBox } from './test/made-up-box.ts';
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

// The messages, answers and lines of the chat, each with who said it, once it has this many. How far
// the agent is with a message is left out, as it changes meanwhile.
const chatOf = async (page: Page, atLeast: number): Promise<string[]> => {
  const shown = await page.texts('.me:not(.words), .ag, .fact', atLeast);
  return shown.map((text) =>
    text
      .trim()
      .replace(/^(You|Agent|Flux):\s*/u, '$1: ')
      .replace(/\s*(Given to|Read by) the agent$/u, ''),
  );
};

// It has these, and no others.
const hasChat = async (page: Page, expected: readonly string[]): Promise<void> => {
  assert.deepEqual(await chatOf(page, expected.length), expected);
};

const remove = async (t: TestContext, env: Env, member: string): Promise<void> => {
  const terminal = program.typed(t, env, `members remove ${member}`);
  await terminal.until('It cannot be undone. (yes/no) ');
  terminal.type('yes');
  await terminal.until('Removed: ');
  await terminal.ended;
};

// Lets the page in by its link, and gives the id it has as a member. One that was removed takes
// the link in its field, as an app on a home screen has to.
const letIn = async (t: TestContext, env: Env, page: Page, isAnew = false): Promise<string> => {
  const { link, confirm } = await pair(t, env);
  if (isAnew) {
    await page.write('Pairing link', link);
    await page.press('Pair');
    await page.press('Pair it anew');
  } else await page.open(link);
  await page.shows('Compare these six digits');
  const [digits = ''] = await page.texts('.digits [aria-hidden]', 1);
  const member = await confirm(digits);
  await page.shows(isAnew ? 'Finished' : 'No sessions yet.');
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
  // This box alone, and none of its folders is a repo.
  const [, ...repos] = await page.texts('select option', 3);
  assert.deepEqual(repos, ['No repo', 'Another one, by its address']);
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

// Runs one command in the folder of the session that is open, and stops it.
const useTerminal = async (page: Page, project: string): Promise<void> => {
  await page.press('Details');
  await page.press('Terminal');
  await page.write('Command', 'basename "$PWD"; sleep 1000');
  await page.press('Run');
  assert.deepEqual(await page.texts('.term pre', 1), [`${basename(project)}\n`]);
  await page.press('Stop');
  await page.shows('Stopped.');
  await page.press('Close details');
};

const answered = (text: string): string[] => [`You: ${text}`, `Agent: re: ${text}`];
const untilStop = [...answered('one'), ...answered('two')].concat(
  'You: wait until I stop you',
  'Agent: begun: wait until I stop you',
  'Stopped',
);

// Kills fluxd in the middle of a turn, with one message that its agent has not read, one
// that fluxd may or may not have got, and one that is sent while there is no fluxd.
const killInTurn = async (page: Page, fluxd: Program): Promise<void> => {
  await send(page, 'wait for ever');
  await page.shows('begun: wait for ever');
  await send(page, 'three');
  // The fifth from the person that fluxd wrote down. The agent has it, and does not read it.
  assert.match(
    (await page.texts('.me:not(.words)', 5)).at(-1) ?? '',
    /three\s+Given to the agent$/u,
  );
  await send(page, 'four');
  fluxd.child.kill('SIGKILL');
  await fluxd.ended;
  await page.shows('Disconnected.');
  await send(page, 'five');
  await page.shows('Waits for a connection');
};

const why = 'fluxd was ended during this turn, and the agent with it.';
const carryOn = `This is from Flux. ${why} A command that was running may or may not have taken effect, so look before you run it again. Now carry on where you stopped.`;
const afterKill = ['You: wait for ever', 'Its work was cut off', why].concat(
  [`Flux: ${carryOn}`, `Agent: re: ${carryOn}`],
  ['three', 'four', 'five', 'six'].flatMap((text) => answered(text)),
);

const isAnswer = (text: string): boolean => text.startsWith('Agent: ');

// All of it is there, and once. What waited is given to the agent while it is still at the one
// before, so a message can come before that answer, but never after its own.
const hasAllAfterKill = async (page: Page): Promise<void> => {
  const expected = [...untilStop, ...afterKill];
  const chat = await chatOf(page, expected.length);
  assert.deepEqual(chat.slice(0, untilStop.length), untilStop);
  const after = chat.slice(untilStop.length);
  assert.deepEqual(
    after.filter((text) => isAnswer(text)),
    afterKill.filter((text) => isAnswer(text)),
  );
  assert.deepEqual(
    after.filter((text) => !isAnswer(text)),
    afterKill.filter((text) => !isAnswer(text)),
  );
  for (const [at, text] of after.entries()) {
    const asked = text.replace(/^Agent: re: /u, '');
    const from = asked === carryOn ? 'Flux' : 'You';
    if (isAnswer(text)) assert.ok(after.slice(0, at).includes(`${from}: ${asked}`), text);
  }
};

// All is there after the new start, and once.
const isWhole = async (page: Page, read: MadeUpBox['read'], project: string): Promise<void> => {
  // Whatever was given twice comes before this one.
  await send(page, 'six');
  await page.shows('re: six');
  await page.shows('Finished');
  await hasAllAfterKill(page);
  // What the page still had says nothing of what fluxd has.
  await page.reload();
  await hasAllAfterKill(page);
  assert.deepEqual(await page.texts('.row b', 1), ['one']);
  // The chat shows what fluxd wrote down. This is what the agent was given.
  const given = ['one', 'two', 'wait until I stop you', 'wait for ever', carryOn].concat([
    'three',
    'four',
    'five',
    'six',
  ]);
  assert.deepEqual(
    await read(),
    given.map((text) => ({ folder: project, text })),
  );
};

const removeAway = async (t: TestContext, env: Env, page: Page, address: string): Promise<void> => {
  t.diagnostic('it is let in anew, and removed while it is away');
  const anew = await letIn(t, env, page, true);
  await page.open('about:blank');
  await remove(t, env, anew);
  await page.open(address);
  await page.shows('This device was removed.');
};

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

  t.diagnostic('a command is run in the terminal, and stopped');
  await useTerminal(page, project);

  t.diagnostic('fluxd is killed, and started again');
  await killInTurn(page, fluxd);
  const again = await program.fluxd(t, env);
  await page.shows('re: five');
  await isWhole(page, read, project);

  t.diagnostic('the app is removed');
  await remove(t, env, app);
  await page.shows('This device was removed.');

  await removeAway(t, env, page, address);
  again.child.kill('SIGTERM');
  assert.equal(await again.ended, 0);
});
