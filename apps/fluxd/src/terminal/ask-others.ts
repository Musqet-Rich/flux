import { moment } from './moment.ts';
import type { Terminal } from './terminal.ts';

export interface Other {
  id: string;
  // When this box first heard of it.
  heard: number;
  text: string;
}

const askSince = async (terminal: Terminal, now: number): Promise<number | undefined> => {
  const answer = await terminal.ask(
    'Since when is it lost, or in the wrong hands? Such as 2026-12-24 or 2026-12-24 18:30.\nPress Enter if it is not: ',
  );
  if (answer === undefined) return undefined;
  if (answer.trim() === '') return Infinity;
  const since = moment.read(answer);
  if (since !== undefined && since <= now) return since;
  terminal.say(since === undefined ? 'That is no date and time.' : 'That is still to come.');
  return askSince(terminal, now);
};

// Which of the others go too: those that are ticked in the end. Nothing if the terminal is gone.
const askTicks = async (
  terminal: Terminal,
  others: readonly Other[],
  ticked: ReadonlySet<string>,
): Promise<ReadonlySet<string> | undefined> => {
  const lines = others.map(
    ({ id, text }, at) => `${`${at + 1}`.padStart(3)} [${ticked.has(id) ? 'x' : ' '}] ${text}`,
  );
  terminal.say(`\nWhat is ticked is removed too. The others stay.\n\n${lines.join('\n')}\n`);
  const answer = await terminal.ask(
    'Type numbers to change what is ticked, such as 1 3. Press Enter if it is right: ',
  );
  if (answer === undefined) return undefined;
  const words = answer.split(/[\s,]+/u).filter(Boolean);
  if (words.length === 0) return ticked;
  const chosen = words.map((word) => (/^\d+$/u.test(word) ? others[Number(word) - 1] : undefined));
  const ids = new Set(chosen.flatMap((one) => one?.id ?? []));
  if (chosen.includes(undefined)) {
    terminal.say('Only numbers of the list, please. Nothing was changed.');
    return askTicks(terminal, others, ticked);
  }
  return askTicks(
    terminal,
    others,
    new Set(others.map(({ id }) => id).filter((id) => ticked.has(id) !== ids.has(id))),
  );
};

// Which of the others are removed together with one (3-security, 3.3). Those that this box first
// heard of since the loss are ticked to begin with. Nothing if the terminal is gone.
export const askOthers = async (
  terminal: Terminal,
  others: readonly Other[],
  now: number,
): Promise<ReadonlySet<string> | undefined> => {
  if (others.length === 0) return new Set();
  const since = await askSince(terminal, now);
  if (since === undefined) return undefined;
  const ticked = others.filter(({ heard }) => heard >= since).map(({ id }) => id);
  return askTicks(terminal, others, new Set(ticked));
};
