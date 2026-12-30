import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { runningBox } from '../../test/running-box.ts';
import { teamIn } from '../../test/team-world.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

test('its agent ends, with all that it had left running, and nothing starts it again', async () => {
  const until = new Promise<never>(() => {});
  const script = byText({ go: [{ do: 'background', id: 'b1', until, reply: [] }] });
  const { watched, running } = watchedAgent(scriptedAgent(script));
  const box = await runningBox(watched);
  const lead = teamIn(box.store).add('lead', 'director');
  const { session } = box.open('go', { reportsTo: lead });
  await box.turns(session, 1);
  expect(box.state(session)?.background).toHaveLength(1);
  expect(running()).toBe(1);
  const by = { to: session, by: `session:${lead}`, term: 1 };
  const id = box.command('session.update', { closed: true }, by);
  const results = (): unknown[] =>
    box.store.results(id).map(({ body: { state, answer } }) => ({ state, answer }));
  await box.until(() => results().length === 2);
  expect(results().at(-1)).toEqual({ state: 'done', answer: { worktree: null } });
  expect(running()).toBe(0);
  expect(box.state(session)?.background).toBeNull();
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
});
