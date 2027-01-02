import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import type { Page } from './page.ts';
import { type Program, program } from './program.ts';

// What more than one path does with the app and with the commands of fluxd.

type Env = Record<string, string>;

const question = 'Are they the same? (yes/no) ';

// Gives the link of a `fluxd pair` that was typed, and what says yes if the box shows these digits.
const pair = async (
  terminal: Program,
): Promise<{ link: string; confirm: (digits: string) => Promise<string> }> => {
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

// Lets the page in by its link, and gives the id it has as a member. One that was removed takes
// the link in its field, as an app on a home screen has to.
const letInBy = async (terminal: Program, page: Page, isAnew = false): Promise<string> => {
  const { link, confirm } = await pair(terminal);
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

// The same, with the built fluxd of this checkout.
const letIn = (t: TestContext, env: Env, page: Page, isAnew = false): Promise<string> =>
  letInBy(program.typed(t, env, 'pair'), page, isAnew);

// Writes a message in the open session and sends it.
const send = async (page: Page, text: string): Promise<void> => {
  await page.write('Message', text);
  await page.press('Send');
};

// Waits until the agent has answered this. The order that it was given may well hold the same words.
const answers = async (page: Page, text: string): Promise<void> => {
  await page.sees('.ag:has(> .unseen)', text);
};

// The messages, answers and lines of the chat, each with who said it, once it has this many. How far
// the agent is with a message is left out, as it changes meanwhile. An answer that is still being written
// has no name before it yet and does not count. None may be left of it, or it would stand there twice.
// What Flux told the agent counts once its row is open.
const chatOf = async (page: Page, atLeast: number): Promise<string[]> => {
  const all = '.me:not(.waits .me), .ag:has(> .unseen), .fact, .act > .within';
  await page.texts(all, atLeast);
  await page.lacks('.msgs .ag:not(:has(> .unseen), .me .ag)');
  // In place of a picture that is on its way. Before the messages are there, nothing says it yet.
  await page.hides('Loading');
  const shown = await page.texts(all, atLeast);
  return shown.map((text) =>
    text
      .trim()
      .replace(/^(You|Agent|Flux):\s*/u, '$1: ')
      .replace(/\s*(Given to|Read by) the agent$/u, ''),
  );
};

const newInRepo = async (page: Page, repo: string, text: string): Promise<void> => {
  await page.press('New');
  await page.write('Message', text);
  await page.pick('Repo:', 'A repo by its address');
  await page.write('Address of the repo', repo);
  await page.shut('Repo:');
  await page.press('Start');
};

// Starts a session in a repo by its address, which the box clones the first time, and is taken to it.
const startInRepo = async (page: Page, repo: string, text: string): Promise<void> => {
  await newInRepo(page, repo, text);
  // Before the first turn begins it is called finished for a moment too.
  await page.texts('.ag:not(.me .ag)', 1);
  // Of this chat alone: the list says it of others too.
  await page.shows('Finished. Nothing more to do here?');
};

// What a tool did is open while the turn runs, and stays where it is when the turn ends. In a session of its
// own: a chat that is long without that turn has room to scroll in any case, and would not jump to its end.
const readsOn = async (page: Page, repo: string, letGo: () => Promise<void>): Promise<void> => {
  await newInRepo(page, repo, 'note it');
  await page.press('Latest tools of this turn');
  await page.press('Write notes.txt');
  await page.shows('File created: notes.txt');
  await page.reach('.did');
  const before = await page.topOf('Write notes.txt');
  await page.shows('Latest tools of this turn');
  await letGo();
  await page.hides('Latest tools of this turn');
  await page.hides('Its work was cut off');
  // The whole list is there by then, and so are the sizes of all that is in sight.
  await page.texts('.steps > .load > .unseen', 1);
  const after = await page.topOf('Write notes.txt');
  // The line with what the agent is doing goes from below it, which moves it by about 50.
  assert.ok(Math.abs(after - before) < 100, `it was at ${before} and is at ${after}`);
};

// Asks this session to be put away for good, and says yes.
const remove = async (page: Page, title: string): Promise<void> => {
  await page.press(`More for ${title}`);
  await page.press('Delete…');
  await page.decide('Delete');
  // Said once the box has done it. The question names "Recently deleted" too.
  await page.shows('Deleted');
};

export const steps = { letIn, letInBy, send, answers, chatOf, startInRepo, readsOn, remove };
