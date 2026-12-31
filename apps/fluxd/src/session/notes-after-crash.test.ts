// @full-writes
import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { mortalBox } from '../../test/mortal-box.ts';
import { rounds } from '../../test/rounds.ts';
import type { AgentHistory } from '../agent/agent.ts';

interface World {
  readonly hand: HandAgent;
  readonly mortal: Awaited<ReturnType<typeof mortalBox>>;
  readonly session: string;
  readonly direct: (session: string | null) => void;
  // fluxd is killed in the turn that runs, and nobody can say what its agent had read. Another one runs
  // after that.
  readonly doubt: (turns: number) => Promise<void>;
  // Gives back what the agent got.
  readonly say: (text: string) => Promise<string>;
}

// A session that was made the Director before its first message was given.
const world = async (): Promise<World> => {
  const hand = handAgent();
  const histories: (AgentHistory | undefined)[] = [];
  const history = (): Promise<AgentHistory | undefined> => Promise.resolve(histories.at(-1));
  const mortal = await mortalBox({ ...hand.agent, history }, (store) => store);
  const { session } = mortal.box().open('one');
  const direct = (value: string | null): void => {
    mortal.box().store.append([{ kind: 'setting', body: { name: 'director', value } }]);
  };
  direct(session);
  await hand.gave(1);
  return {
    hand,
    mortal,
    session,
    direct,
    doubt: async (turns) => {
      histories.push({ read: new Set(), doubtful: true });
      await mortal.killAndStart();
      await mortal.box().turns(session, turns);
    },
    say: async (text) => {
      const count = hand.given.length + 1;
      mortal.box().send(session, text);
      mortal.box().command('session.continue', {}, { to: session });
      await hand.gave(count);
      return hand.given.at(-1)?.text ?? '';
    },
  };
};

test('killed after a clear, and nobody can tell what was read: the notes come again', async () => {
  const { hand, mortal, session, doubt, say } = await world();
  const first = mortal.box();
  const id = String(hand.given[0]?.id);
  hand.tell({ kind: 'turn-opened', by: 'message' }, { kind: 'message', id, state: 'read' });
  hand.tell(ended([id]));
  await first.turns(session, 1);
  await rounds(20);
  writeFileSync(`${first.folder}/notes/${session}.md`, 'The door is open.');
  first.command('session.clear', {}, { to: session });
  first.send(session, 'two');
  await hand.gave(2);
  expect(hand.given[1]?.text).toContain('> The door is open.');
  await doubt(2);
  expect(await say('three')).toMatch(/You are the Director[^]*> The door is open\.[^]*three$/u);
});

test('one that perhaps got its first card is told that the role is gone', async () => {
  const { hand, direct, doubt, say } = await world();
  expect(hand.given[0]?.text).toContain('You are the Director');
  await doubt(1);
  direct(null);
  expect(await say('two')).toContain('You have no role in a team any more');
});
