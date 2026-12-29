// A session that was just started at a real fluxd, whose agent would sign in as the test says. Not a
// test itself.
import type { Agent, SignInFound, TurnEnd } from '../../../fluxd/src/agent/agent.ts';
import { scriptedAgent } from '../../../fluxd/src/agent/scripted-agent.ts';
import { say } from '../../../fluxd/test/running-agent.ts';
import { reached } from '../reached.ts';
import type { LetIn } from './let-in.ts';
import { letIn } from './let-in.ts';

// Its first turns end as `ends` says.
const echoing = (signIn: () => SignInFound, ends: TurnEnd[]): Agent =>
  scriptedAgent(
    (messages) => [
      ...messages.map(({ text }) => say(`re: ${text}`)),
      ...ends.splice(0, 1).map((as) => ({ do: 'end-turn', as }) as const),
    ],
    { signIn },
  );

// `before`: what happens once the box has said who is signed in, and before it is started.
export const begunWith = async (
  signIn: () => SignInFound,
  before?: () => void,
  ends: TurnEnd[] = [],
): Promise<LetIn> => {
  const made = await letIn(echoing(signIn, ends));
  const { connection, fresh } = made;
  if (before !== undefined) {
    await reached(connection.values, ({ values }) =>
      values.some(({ kind }) => kind === 'account.using'),
    );
    before();
  }
  fresh.draft.set('Hello there');
  for (const { box } of connection.boxes.now().boxes) fresh.start(box);
  return made;
};
