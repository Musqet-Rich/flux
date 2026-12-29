import { stat } from 'node:fs/promises';

import type { Script, Step } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { random } from '../src/log/test/random.ts';
import { fullDisk } from './full-disk.ts';
import { mortalBox } from './mortal-box.ts';
import { say } from './running-agent.ts';
import { slowAgent } from './slow-agent.ts';
import type { RunningBox } from './start-box.ts';
import { whatItRead } from './what-it-read.ts';

const WORK = '00000000-0000-4000-8000-000000000001';

export interface RandomRun {
  readonly box: RunningBox;
  readonly session: string;
  // The ids of all messages that were sent, and of each that an agent read and kept.
  readonly sent: string[];
  readonly read: string[];
  // The ids that the ends of the turns name, as read and as perhaps read.
  readonly told: { readonly read: readonly string[]; readonly unsure: readonly string[] };
  // How many writes failed, and how often a history was looked at too early.
  readonly failed: () => number;
  readonly early: () => number;
}

type Dice = ReturnType<typeof random>;

const pauseOf = (dice: Dice): (() => Promise<void>) => {
  const wait = async (left: number): Promise<void> => {
    if (left === 0) return;
    await stat('.');
    await wait(left - 1);
  };
  return () => wait(dice.below(6));
};

// What the agent does goes by the text of the message. Each one is good for one crash.
const oddScript = (pause: () => Promise<void>): Script => {
  const died = new Set<string>();
  const steps = (id: string, text: string): readonly Step[] => {
    const mayDie = !died.has(id);
    if (text === 'unsaved' && mayDie) {
      died.add(id);
      return [{ do: 'crash', unsaved: true }];
    }
    if (text === 'crash' && mayDie) {
      died.add(id);
      return [say('I begin.'), { do: 'crash' }];
    }
    if (text !== 'work') {
      // What came by the end of the tool is read in this turn, and what comes after it in the next.
      const tool = { do: 'tool', tool: 'Bash', output: '', until: pause() } as const;
      return [say('Here.'), tool, { do: 'wait', until: pause() }, say('Done.')];
    }
    return [{ do: 'background', id: WORK, until: pause(), reply: [say('It is over.')] }];
  };
  return (messages) => [
    { do: 'wait', until: pause() },
    ...messages.flatMap(({ id, text }) => steps(id, text)),
  ];
};

// While it is full, one write in three fails.
const badDisk = (
  dice: Dice,
): { disk: ReturnType<typeof fullDisk>; failed: RandomRun['failed'] } => {
  let failed = 0;
  const disk = fullDisk(() => {
    const fails = dice.below(3) === 0;
    if (fails) failed += 1;
    return fails;
  });
  disk.full = false;
  return { disk, failed: () => failed };
};

// The ids of the messages in which Flux told it to carry on.
const byFlux = (box: RunningBox, session: string): ReadonlySet<string> => {
  const messages = box.bodies('msg.user', session).filter(({ from }) => from === 'flux');
  return new Set(messages.map(({ id }) => id));
};

// Nothing runs, and nothing would by itself. Between two turns the agent can still hold a message, and
// opens a turn with it.
const isQuiet = (box: RunningBox, session: string): boolean => {
  if (box.state(session)?.doing !== 'none') return false;
  if (box.queue(session).some(({ status }) => status !== 'held')) return false;
  const ends = box.bodies('turn.ended', session);
  const settled = new Set(ends.flatMap(({ read, unsure }) => read.concat(unsure ?? [])));
  return box.store
    .values('queue', session)
    .every(({ body }) => body.status !== 'given' || settled.has(body.id));
};

// What the box was told of, and what Flux itself said, but for what a Stop took out of the queue.
const allSent = (box: RunningBox, session: string, sent: readonly string[]): string[] => {
  const entries = box.store.values('queue', session).map(({ body }) => body);
  const removed = new Set(entries.filter(({ status }) => status === 'removed').map(({ id }) => id));
  return [...sent, ...[...byFlux(box, session)].filter((id) => !removed.has(id))];
};

const toldBy = (box: RunningBox, session: string): RandomRun['told'] => {
  const turns = box.bodies('turn.ended', session);
  return {
    read: turns.flatMap((turn) => turn.read),
    unsure: turns.flatMap(({ unsure }) => unsure ?? []),
  };
};

const stop = (box: RunningBox, session: string): void => {
  const turn = box.state(session)?.turn?.id;
  if (turn !== undefined) box.command('session.stop', { turn }, { to: session });
};

// A session to which anything happens at any time: messages, crashes, writes that fail, and agents
// that take their time to end. In a rough one fluxd is killed and the person presses Stop, too. In the
// end all is well again, and nothing waits any more.
export const randomRun = async (
  seed: number,
  steps: number,
  isRough = false,
): Promise<RandomRun> => {
  const dice = random(seed);
  const pause = pauseOf(dice);
  const read: string[] = [];
  const scripted = whatItRead(scriptedAgent(oddScript(pause)), read);
  const { agent, early } = slowAgent(scripted, pause);
  const { disk, failed } = badDisk(dice);
  const { box, killAndStart } = await mortalBox(agent, disk.around);
  const { session, id: first } = box().open('hello');
  const sent = [first];
  const send = (text: string): void => {
    sent.push(box().send(session, text, dice.pick(['queue', 'steer'])));
  };
  const goOn = async (left: number): Promise<void> => {
    if (left === 0) return;
    await pause();
    disk.full = dice.below(2) === 0;
    if (isRough && left % 8 === 0) await killAndStart();
    if (isRough && left % 8 === 4) stop(box(), session);
    if (dice.below(2) === 0) send(dice.pick(['hello', 'work', 'crash', 'unsaved']));
    else box().sessions.look();
    await goOn(left - 1);
  };
  const finish = async (tries: number): Promise<void> => {
    // It lets go of what is held.
    send('hello');
    await box().until(() => isQuiet(box(), session));
    if (tries > 0 && box().queue(session).length > 0) await finish(tries - 1);
  };
  await goOn(steps);
  disk.full = false;
  await finish(20);
  return {
    box: box(),
    session,
    sent: allSent(box(), session, sent),
    read,
    told: toldBy(box(), session),
    failed,
    early,
  };
};
