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
import { steps } from './test/steps.ts';

// The whole path: a real browser with the built app, the built relay, the built fluxd, and a
// scripted agent in place of Claude Code. No account and no sign-in, nothing outside this machine,
// and nothing that runs here already is touched. Run by `pnpm run e2e:path`, which builds first.

type Env = Record<string, string>;

const { letIn, send, chatOf } = steps;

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

// Starts a session on the screen for it, and is taken to it.
const startSession = async (page: Page, folder: string, text: string): Promise<void> => {
  await page.press('New');
  await page.shows('What needs doing?');
  await page.write('Message', text);
  await page.pick('Repo:', 'Another folder');
  await page.write('Folder', folder);
  await page.shows('Starts in that folder.');
  await page.shut('Repo:');
  // None of the folders of this box is a repo. Then the models that the agent offers, the
  // tools, of which Pi is here but does not start, and whom it reports to: there is no Director yet,
  // and no Lead.
  const choices = await page.texts('.new-menu bdi', 13);
  assert.deepEqual(choices, [
    'No repo',
    'A repo by its address…',
    'Another folder…',
    'Default: claude-made-up-1',
    'Small 1',
    "Default: the agent's own",
    'Low',
    'Medium',
    'High',
    'Claude Code 2.1.358',
    'Pi',
    'Nobody',
    'Nobody, as the Director',
  ]);
  await page.pick('More', 'Pi');
  await page.shut('More');
  await page.shows('A session waits until then.');
  await page.hides('Uses the subscription');
  // Who pays is as usual, so it stands in the menu.
  await page.pick('More', 'Claude Code 2.1.358');
  await page.shows('Uses the subscription somebody@example.com.');
  await page.shut('More');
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
  'Stopped by you',
);

// Kills fluxd in the middle of a turn, with one message that its agent has not read, one
// that fluxd may or may not have got, and one that is sent while there is no fluxd.
const killInTurn = async (page: Page, fluxd: Program): Promise<void> => {
  await send(page, 'wait for ever');
  await page.shows('begun: wait for ever');
  await send(page, 'three');
  // The fifth from the person that fluxd wrote down. The agent has it, and does not read it.
  assert.match(
    (await page.texts('.me:not(.waits .me)', 5)).at(-1) ?? '',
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
  [carryOn, `Agent: re: ${carryOn}`],
  ['three', 'four', 'five', 'six'].flatMap((text) => answered(text)),
);

const isAnswer = (text: string): boolean => text.startsWith('Agent: ');

// All of it is there, and once. What waited is given to the agent while it is still at the one
// before, so a message can come before that answer, but never after its own.
const hasAllAfterKill = async (page: Page): Promise<void> => {
  const expected = [...untilStop, ...afterKill];
  // One short row, that opens.
  await page.press('Flux: carry on with the work');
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
    const said = asked === carryOn ? carryOn : `You: ${asked}`;
    if (isAnswer(text)) assert.ok(after.slice(0, at).includes(said), text);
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
  const all = await read();
  // All in the one session.
  assert.deepEqual(
    all,
    given.map((text) => ({ session: all[0]?.session, folder: project, text })),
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
