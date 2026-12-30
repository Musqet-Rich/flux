// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { Agent, AgentEvent, ModelUsage, TurnEnded } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const fill = { do: 'use', usage: { model: 'large', input: 250_000 } } as const;
const filled = { name: 'large', input: 250_000 };

const usageOf = (box: RunningBox, session: string): unknown[] =>
  box.bodies('turn.ended', session).map(({ usage }) => usage);

// Each time it compacts costs this much, also if nothing comes of it.
const paidCompacting = (agent: Agent): Agent => ({
  ...agent,
  start: async (options) => {
    const session = await agent.start(options);
    const compact = session.compact.bind(session);
    const takeUsage = session.takeUsage.bind(session);
    let spent: ModelUsage[] = [];
    return Object.assign(session, {
      compact: (keep: string) => {
        spent = [...spent, { model: 'small', output: 7 }];
        return compact(keep);
      },
      takeUsage: async () => {
        const taken = [...spent, ...(await takeUsage())];
        spent = [];
        return taken;
      },
    });
  },
});

const script = byText({ '250k': [fill] });

test('a turn that fluxd ends in the middle says what it used', async () => {
  const { agent, gave, tell } = handAgent({
    takeUsage: () => Promise.resolve([{ model: 'large', input: 12, cost: 0.5 }]),
  });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, { ...(ended([id]) as TurnEnded), files: 0.5 });
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'failed', usage: [{ name: 'large', input: 12, cost: 0.5 }] },
  ]);
});

test('so does one whose words found a full disk', async () => {
  const disk = fullDisk((kinds) => kinds.includes('msg.agent'));
  const agent = scriptedAgent(byText({ hello: [fill, say('An answer.')] }));
  const box = await runningBox(agent, { around: disk.around });
  const { session } = box.open('hello');
  await box.until(() => box.troubles.length > 0);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 2);
  expect(usageOf(box, session)[0]).toEqual([filled]);
});

test('of an agent that died in the middle nobody knows it', async () => {
  const box = await runningBox(scriptedAgent(byText({ hello: [fill, { do: 'crash' }] })));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ how: 'cut' });
  expect(box.bodies('turn.ended', session)[0]).not.toHaveProperty('usage');
});

test('what compacting cost is in the next turn, also if another process has that one', async () => {
  const { watched, starts } = watchedAgent(
    paidCompacting(scriptedAgent(script, { compact: () => Promise.resolve(5000) })),
  );
  const box = await runningBox(watched);
  const { session } = box.open('250k');
  await box.turns(session, 1);
  box.command('session.compact', { wanted: true }, { to: session });
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  box.store.append([{ kind: 'setting', body: { name: 'compact-at', value: 100_000 } }]);
  box.send(session, '250k');
  await box.turns(session, 2);
  expect(usageOf(box, session)).toEqual([[filled], [{ name: 'small', output: 7 }, filled]]);
  expect(starts).toHaveLength(2);
});

test('so is what compacting cost that came to nothing', async () => {
  const box = await runningBox(
    paidCompacting(
      scriptedAgent(script, { compact: () => Promise.reject(new Error('no answer')) }),
    ),
  );
  const { session } = box.open('250k');
  await box.turns(session, 1);
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(usageOf(box, session)[1]).toEqual([{ name: 'small', output: 7 }]);
});
