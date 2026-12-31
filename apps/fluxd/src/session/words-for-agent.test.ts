import { bareBox } from '../../test/bare-box.ts';
import { ids } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type HandAgent, ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { forgetfulAgent } from '../../test/watched-agent.ts';
import type {
  Agent,
  AgentEvent,
  AgentHistory,
  AgentMessage,
  AgentSession,
} from '../agent/agent.ts';
import { sessionLog } from './session-log.ts';
import { wordsForAgent } from './words-for-agent.ts';

const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
// Its turn, from its start to its end.
const turnFor = (id: string): AgentEvent[] => [
  opened,
  { kind: 'message', id, state: 'read' },
  ended([id]),
];
const next = 'The message for you now:';
const told = 'The agent was given your instructions for all agents.';
const untold = 'The agent was told that your instructions for all agents do not hold any more.';

interface World {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  readonly session: string;
  readonly set: (text: string | null) => void;
  // Sends one, and the agent answers it. Gives back all that the agent got.
  readonly say: (text: string) => Promise<string>;
  readonly notes: () => string[];
}

const setIn = (box: RunningBox, value: string | null): void => {
  box.store.append([{ kind: 'setting', body: { name: 'instructions', value } }]);
};

// Whether each message that it got has these in front, by what it got after the first one.
const hadThem = (hand: HandAgent): boolean[] =>
  hand.given.slice(1).map(({ text }) => text.includes('Be brief.'));

// Takes the first message like this only from the process after this one.
const takesLater = (words: string): AgentSession['send'] => {
  const seen: AgentMessage[] = [];
  return (message) => {
    if (!message.text.endsWith(words)) return 'given';
    seen.push(message);
    return seen.length === 1 ? 'resume-first' : 'given';
  };
};

// A session that has had one turn, without any instructions yet.
const world = async (
  more: Partial<AgentSession> = {},
  different: Partial<Agent> = {},
): Promise<World> => {
  const hand = handAgent(more);
  const box = await runningBox({ ...hand.agent, ...different });
  const { session, id } = box.open('one');
  await hand.gave(1);
  hand.tell(...turnFor(id));
  return {
    box,
    hand,
    session,
    set: (text) => {
      setIn(box, text);
    },
    say: async (text) => {
      const count = hand.given.length + 1;
      const message = box.send(session, text);
      await hand.gave(count);
      hand.tell(...turnFor(message));
      return hand.given.at(-1)?.text ?? '';
    },
    notes: () => box.bodies('note', session).map((note) => note.text),
  };
};

test('without any, a message goes as it is', async () => {
  const { hand, say, notes } = await world();
  expect(hand.given[0]?.text).toBe('one');
  expect(await say('two')).toBe('two');
  expect(notes()).toEqual([]);
});

test('they go in front of the next message, once for each change of their text', async () => {
  const { box, session, set, say, notes } = await world();
  set('Be brief.');
  const first = await say('two');
  expect(first).toMatch(/^This is from Flux\. [^]*<instructions>\nBe brief\.\n<\/instructions>/u);
  expect(first.endsWith(`\n\n${next}\n\ntwo`)).toBe(true);
  expect(await say('three')).toBe('three');
  set('Be brief.');
  expect(await say('four')).toBe('four');
  set('Be polite.');
  expect(await say('five')).toContain('\nBe polite.\n');
  expect(await say('six')).toBe('six');
  expect(notes()).toEqual([told, told]);
  // What the person wrote is shown as they wrote it, and the text is in no session.
  const texts = box.bodies('msg.user', session).map(({ text }) => text);
  expect(texts).toEqual(['one', 'two', 'three', 'four', 'five', 'six']);
  expect(JSON.stringify(box.bodies('session.state', session))).not.toContain('Be ');
});

test('taken back, the agent is told so once, and not one that never had any', async () => {
  const { set, say, notes } = await world();
  set('Be brief.');
  set(null);
  expect(await say('two')).toBe('two');
  set('Be brief.');
  await say('three');
  set(null);
  expect(await say('four')).toMatch(/taken back the instructions[^]*\n\nfour$/u);
  expect(await say('five')).toBe('five');
  expect(notes()).toEqual([told, untold]);
});

test('after compacting they are given again, or taken back', async () => {
  const { hand, set, say } = await world();
  const compacted = (after: number): void => {
    hand.tell({ kind: 'compacted', before: 100, after });
  };
  compacted(5);
  expect(await say('two')).toBe('two');
  set('Be brief.');
  await say('three');
  compacted(6);
  expect(await say('four')).toContain('Be brief.');
  expect(await say('five')).toBe('five');
  compacted(7);
  set(null);
  expect(await say('six')).toContain('taken back');
  compacted(8);
  expect(await say('seven')).toBe('seven');
});

// Nothing of what is not named here.
const unread = (): Promise<AgentHistory> =>
  Promise.resolve({ read: new Set(['earlier']), doubtful: false });

test('what was not read with its message does not count, and is said once', async () => {
  const { box, hand, session, set, say, notes } = await world({}, { history: unread });
  set('Be polite.');
  await say('two');
  set('Be brief.');
  box.send(session, 'three');
  await hand.gave(3);
  hand.tell(died);
  await hand.gave(4);
  expect(hadThem(hand)).toEqual([false, true, true]);
  expect(notes().filter((text) => text === told)).toHaveLength(2);
  // Not read this time either, and by now the person wants what the agent has read already.
  set('Be polite.');
  hand.tell(died);
  await box.turns(session, 4);
  box.command('session.continue', {}, { to: session });
  await hand.gave(5);
  expect(hand.given[4]?.text).toBe('three');
});

test('a process that has to be started for the same message gets them too', async () => {
  const { hand, set, say, notes } = await world({ send: takesLater('two') });
  set('Be brief.');
  const both = say('two');
  await hand.gave(3);
  await both;
  expect(hadThem(hand)).toEqual([true, true]);
  expect(notes().filter((text) => text === told)).toHaveLength(1);
});

test('a command of the agent goes as it is, and they go with the message after it', async () => {
  const { set, say } = await world();
  set('Be brief.');
  expect(await say('/review the last commit')).toBe('/review the last commit');
  expect(await say('/a:b')).toBe('/a:b');
  expect(await say('/tmp/one is wrong')).toContain('Be brief.');
});

test('a steer goes as it is', async () => {
  const { box, hand, session, set } = await world();
  box.send(session, 'two');
  await hand.gave(2);
  hand.tell(opened);
  set('Be brief.');
  box.send(session, 'more', 'steer');
  await hand.gave(3);
  expect(hand.given[2]?.text).toBe('more');
});

test('an agent whose history is gone gets them again, before the chat', async () => {
  const texts: string[] = [];
  const { agent, forget } = forgetfulAgent((messages) => {
    texts.push(...messages.map(({ text }) => text));
    return [{ do: 'say', text: 'Hi.' }, { do: 'crash' }];
  });
  const box = await runningBox(agent);
  setIn(box, 'Be brief.');
  const { session } = box.open('one');
  await box.turns(session, 2);
  expect(texts.map((text) => text.includes('Be brief.'))).toEqual([true, false]);
  forget();
  box.send(session, 'three');
  await box.turns(session, 3);
  expect(texts[2]).toMatch(/Be brief\.[^]*<chat>[^]*\n\nthree$/u);
});

test('an agent that begins anew is not told that something it never had is taken back', async () => {
  const texts: string[] = [];
  const { agent, forget } = forgetfulAgent((messages) => {
    texts.push(...messages.map(({ text }) => text));
    return [{ do: 'say', text: 'Hi.' }, { do: 'crash' }];
  });
  const box = await runningBox(agent);
  setIn(box, 'Be brief.');
  const { session } = box.open('one');
  await box.turns(session, 2);
  forget();
  setIn(box, null);
  box.send(session, 'three');
  await box.turns(session, 4);
  expect(texts.length).toBeGreaterThan(3);
  expect(texts.filter((text) => text.includes('taken back'))).toEqual([]);
});

test('a command that begins a new history does not keep them from the message after it', async () => {
  const { box, session, set, say } = await world();
  set('Be brief.');
  await say('two');
  // With nothing of the chat to be told, as once the context was cleared.
  const log = {
    ...sessionLog({ box: ids.boxOf(session), log: box.store, now: () => 0 }, session),
    chat: () => [],
  };
  const parts = {
    box: ids.boxOf(session),
    log: box.store,
    attachments: box.attachments,
    notes: bareBox.notes,
  };
  const first = wordsForAgent(parts, log, {
    id: 'c1',
    from: 'operator',
    text: '/review',
    hasReadNothing: true,
  });
  expect(first.text).toBe('/review');
  box.store.append(first.entries);
  expect(await say('three')).toContain('Be brief.');
  expect(await say('four')).toBe('four');
});
