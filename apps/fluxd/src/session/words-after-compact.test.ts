import { expect, test } from 'vitest';

import { clearWorld } from '../../test/clear-world.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { AgentEvent, AgentStart } from '../agent/agent.ts';

const most = 10_000;
const told = 'The agent was given your instructions for all agents.';
const read = (id: string): AgentEvent[] => [
  { kind: 'turn-opened', by: 'message' },
  { kind: 'message', id, state: 'read' },
];
const compacted = (after: number): AgentEvent => ({ kind: 'compacted', before: 200_000, after });

interface World {
  readonly tell: (...events: readonly AgentEvent[]) => void;
  readonly set: (value: string | null) => void;
  // What the agent is told when it asks right after it compacted.
  readonly asks: (characters?: number) => string | undefined;
  // Ends the turn that runs, by its message.
  readonly end: () => void;
  // Sends the next message, and gives back what the agent got. Its turn runs from then on.
  readonly say: (text: string) => Promise<string>;
  readonly notes: () => string[];
}

// An agent in the middle of its first turn, which had these instructions in front.
const world = async (instructions: string | null = 'Be brief.'): Promise<World> => {
  const hand = handAgent();
  const starts: AgentStart[] = [];
  const box = await runningBox({
    ...hand.agent,
    start: (options) => {
      starts.push(options);
      return hand.agent.start(options);
    },
  });
  const set = (value: string | null): void => {
    box.store.append([{ kind: 'setting', body: { name: 'instructions', value } }]);
  };
  set(instructions);
  const { session, id } = box.open('one');
  await hand.gave(1);
  hand.tell(...read(id));
  let running = id;
  return {
    tell: hand.tell,
    set,
    asks: (characters = most) => starts.at(-1)?.afterCompact?.(characters),
    end: () => {
      hand.tell(ended([running]));
    },
    say: async (text) => {
      const count = hand.given.length + 1;
      running = box.send(session, text);
      await hand.gave(count);
      hand.tell(...read(running));
      return hand.given.at(-1)?.text ?? '';
    },
    notes: () =>
      box
        .bodies('note', session)
        .map(({ text }) => text)
        .filter((text) => text.includes('instructions')),
  };
};

test('an agent that compacts in the middle of a turn has them again at once, and not twice', async () => {
  const { tell, asks, end, say, notes } = await world();
  expect(asks()).toMatch(/^This is from Flux\.[^]*\nBe brief\.\n<\/instructions>$/u);
  tell(compacted(5000));
  end();
  expect(await say('two')).toBe('two');
  // Again in the next turn, and left with another size.
  expect(asks()).toContain('Be brief.');
  tell(compacted(6000));
  end();
  expect(await say('three')).toBe('three');
  expect(notes()).toEqual([told]);
});

test('without an answer they go with the next message', async () => {
  const { tell, asks, end, say } = await world();
  tell(compacted(5000));
  end();
  expect(await say('two')).toContain('Be brief.');
  // What it was told when it compacted before does not count for a later time.
  asks();
  tell(compacted(6000), compacted(7000));
  end();
  expect(await say('three')).toContain('Be brief.');
});

test('it gets the text of now, and the chat says so once', async () => {
  const { tell, set, asks, end, say, notes } = await world();
  set('Be polite.');
  const words = asks();
  expect(words).toContain('Be polite.');
  expect(words).not.toContain('Be brief.');
  tell(compacted(5000));
  expect(notes()).toEqual([told, told]);
  end();
  expect(await say('two')).toBe('two');
});

test('a text that changes right after it goes with the next message', async () => {
  const { tell, set, asks, end, say } = await world();
  asks();
  set('Be polite.');
  tell(compacted(5000));
  end();
  expect(await say('two')).toContain('Be polite.');
});

test('a text that does not fit goes whole with the next message', async () => {
  const long = 'x'.repeat(most);
  const { tell, asks, end, say } = await world(long);
  expect(asks()).toBeUndefined();
  tell(compacted(5000));
  end();
  expect(await say('two')).toContain(long);
});

test('it fits up to the last character', async () => {
  const { asks } = await world();
  const words = String(asks());
  expect(asks(words.length)).toBe(words);
  expect(asks(words.length - 1)).toBeUndefined();
});

test('there is nothing to tell if there are none, or if they were taken back', async () => {
  const none = await world(null);
  expect(none.asks()).toBeUndefined();
  const { tell, set, asks, end, say } = await world();
  set(null);
  expect(asks()).toBeUndefined();
  tell(compacted(5000));
  end();
  expect(await say('two')).toContain('taken back the instructions');
});

test('in a turn that the agent opened by itself it is the same', async () => {
  const { tell, asks, end, say } = await world();
  end();
  tell({ kind: 'turn-opened', by: 'agent' });
  expect(asks()).toContain('Be brief.');
  tell(compacted(5000), ended([]));
  expect(await say('two')).toBe('two');
});

test('after compacting between two turns they are not given twice either', async () => {
  const { box, starts, given } = await clearWorld(undefined, {
    agent: {
      compact: () => {
        expect(starts.at(-1)?.afterCompact?.(most)).toContain('Be brief.');
        return Promise.resolve(5000);
      },
    },
  });
  box.store.append([{ kind: 'setting', body: { name: 'instructions', value: 'Be brief.' } }]);
  const { session } = box.open('one');
  await box.turns(session, 1);
  const id = box.command('session.compact', { wanted: true }, { to: session });
  await box.until(() => box.result(id)?.state === 'done');
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(given.at(-1)).toBe('two');
});

test('a process that was let go of is told nothing', async () => {
  const { tell, asks } = await world();
  tell({ kind: 'exited', how: 'died', reason: 'made up' });
  expect(asks()).toBeUndefined();
});

test('if the compacting is never heard of, only a text that is new comes again', async () => {
  // In the log it is as after a crash of fluxd between the answer and the write.
  const { set, asks, end, say } = await world();
  expect(asks()).toContain('Be brief.');
  end();
  expect(await say('two')).toBe('two');
  set('Be polite.');
  expect(asks()).toContain('Be polite.');
  end();
  expect(await say('three')).toContain('Be polite.');
});
