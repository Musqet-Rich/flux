// @full-writes
import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { quickRepos } from '../../test/quick-repos.ts';
import { readIn } from '../../test/read-in.ts';
import { say } from '../../test/running-agent.ts';
import type { Box } from '../../test/start-box.ts';
import { ask, worktreeWorld } from '../../test/worktree-world.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { Draft } from '../log/log-store.ts';

const PLACE = '/a/worktree';

const isState = (draft: Draft, holds: (state: Partial<SessionState>) => boolean): boolean =>
  draft.kind === 'session.state' && holds(draft.body);

// A fluxd that is killed writes nothing from then on. This is the first write that it did not get to.
const steps: [string, (draft: Draft) => boolean][] = [
  ['after the tool answered', ({ kind }) => kind === 'msg.agent'],
  ['at the end of the turn', ({ kind }) => kind === 'turn.ended'],
  ['after the turn', (draft) => isState(draft, ({ doing }) => doing === 'worktree')],
  ['while the worktree was made', (draft) => isState(draft, ({ folder }) => folder === PLACE)],
  [
    'before the agent was started again',
    (draft) => isState(draft, ({ turn }) => turn?.openedBy === 'carry_on'),
  ],
];

const killedAt = (
  isLast: (draft: Draft) => boolean,
): { around: (store: Box['store']) => Box['store']; readonly isDead: () => boolean } => {
  let isDead = false;
  return {
    isDead: () => isDead,
    around: (store) => ({
      ...store,
      append: (drafts) => {
        isDead ||= drafts.some((draft) => isLast(draft));
        if (isDead) throw new DiskFullError(new Error('killed'));
        return store.append(drafts);
      },
    }),
  };
};

const isAtRest = ({ state, queue }: Box, session: string): boolean => {
  const { folder, doing } = state(session) ?? {};
  return folder === PLACE && doing === 'none' && queue(session).length === 0;
};

test.each(steps)('killed %s, it goes on in the worktree all the same', async (_, isLast) => {
  const death = killedAt(isLast);
  const repos = quickRepos(PLACE);
  const { box, starts, again } = await worktreeWorld([ask, say('I end my turn.')], {
    repos,
    around: death.around,
  });
  const { session } = box.open('go');
  await box.until(death.isDead);
  await box.sessions.close();

  const next = await again({ repos });
  next.sessions.look();
  await next.until(() => isAtRest(next, session));
  expect(next.state(session)).toMatchObject({
    afterTurn: null,
    branch: 'flux-1',
    background: null,
  });
  expect(starts.at(-1)).toMatchObject({ folder: PLACE, resume: true });
  // It was told where it is, and to go on, exactly once.
  const read = readIn(next, session).flat();
  const told = read.filter((text) => text.includes(PLACE));
  expect(told).toHaveLength(1);
  expect(told[0]?.split('Now carry on where you stopped.')).toHaveLength(2);
  expect(read.filter((text) => text === 'go')).toHaveLength(1);
});
