import { expect, test } from 'vitest';

import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';
import type { ScriptedOptions, Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const reports: Step = {
  do: 'call',
  tool: 'flux_report',
  input: { kind: 'done', needs: 'none', status: 'All of it.' },
};

interface Written {
  readonly box: RunningBox;
  readonly session: string;
  // The kinds of the entries of each write, in order.
  readonly writes: string[][];
}

// One turn of a Builder whose agent says that it is done.
const oneTurn = async (options: ScriptedOptions): Promise<Written> => {
  const writes: string[][] = [];
  const box = await runningBox(
    scriptedAgent(() => [say('It is done.')], options),
    {
      around: (store) => ({
        ...store,
        append: (drafts) => {
          writes.push(drafts.map(({ kind }) => kind));
          return store.append(drafts);
        },
      }),
    },
  );
  const { add } = teamIn(box.store);
  const session = add('mine', add('its lead', 'director'));
  const state = { run: 'finished', doing: 'none' } as const;
  box.store.append([{ kind: 'session.state', session, term: 1, body: state }]);
  box.send(session, 'go');
  await box.turns(session, 1);
  return { box, session, writes };
};

test.each<[string, ScriptedOptions, object]>([
  ['does as it is asked', { whenAsked: () => [reports] }, { kind: 'done', status: 'All of it.' }],
  ['only talks', { whenAsked: () => [say('No.')] }, { code: 'no_report', status: 'It is done.' }],
  ['cannot be asked', {}, { code: 'no_report', status: 'It is done.' }],
])('one turn, one report, in one go with its end: an agent that %s', async (_, options, report) => {
  const { box, session, writes } = await oneTurn(options);
  expect(box.bodies('report', session)).toMatchObject([report]);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'finished' }]);
  expect(writes.filter((kinds) => kinds.includes('report'))).toEqual([
    ['report', 'turn.ended', 'session.state'],
  ]);
  expect(box.troubles).toEqual([]);
});
