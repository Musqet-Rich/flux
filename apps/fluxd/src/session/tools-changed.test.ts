import { expect, test } from 'vitest';

import { byText, ownText } from '../../test/by-text.ts';
import { lookAlways } from '../../test/look-always.ts';
import { never } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn, type TeamWorld } from '../../test/team-world.ts';
import type { Agent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

interface ToldWorld {
  readonly box: RunningBox;
  readonly team: Omit<TeamWorld, 'log'>;
  readonly session: string;
  // What happened to its agent, in order.
  readonly seen: string[];
}

// A session with work in the background, which would end with the process of its agent.
const withWork = async (takes: () => Promise<void>): Promise<ToldWorld> => {
  const seen: string[] = [];
  const inner = scriptedAgent(
    byText({ go: [{ do: 'background', id: 'server', until: never, reply: [] }] }),
  );
  const agent: Agent = {
    ...inner,
    start: async (options) => {
      seen.push('start');
      const session = await inner.start(options);
      const send = session.send.bind(session);
      return Object.assign(session, {
        send: (message: Parameters<typeof send>[0]) => {
          seen.push(ownText(message.text));
          return send(message);
        },
        toolsChanged: () => {
          const has = options.tools?.list.some(({ name }) => name === 'flux_open') === true;
          seen.push(has ? 'may open' : 'may not open');
          return takes();
        },
      });
    },
  };
  const box = await runningBox(agent);
  const team = teamIn(box.store);
  lookAlways(box);
  const { session } = box.open('go');
  await box.turns(session, 1);
  return { box, team, session, seen };
};

test('an agent whose work goes on is told of its tools right before the message, once', async () => {
  const { box, team, session, seen } = await withWork(() => Promise.resolve());
  const say = async (text: string, turns: number): Promise<void> => {
    box.send(session, text);
    await box.turns(session, turns);
  };
  await say('two', 2);
  team.direct(session);
  await say('three', 3);
  await say('four', 4);
  team.direct(null);
  await say('five', 5);
  expect(seen).toEqual(['start', 'go', 'two', 'may open', 'three', 'four', 'may not open', 'five']);
});

test('one that did not take it is told again, and gets its message all the same', async () => {
  const { box, team, session, seen } = await withWork(() => Promise.reject(new Error('no')));
  team.direct(session);
  box.send(session, 'two');
  await box.turns(session, 2);
  box.send(session, 'three');
  await box.turns(session, 3);
  expect(seen).toEqual(['start', 'go', 'may open', 'two', 'may open', 'three']);
});
