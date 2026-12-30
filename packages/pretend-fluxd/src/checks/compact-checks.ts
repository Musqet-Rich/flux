import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '4-session-life, 3.9';
const needs = 'turns';

const ask = async (app: CheckApp, session: string, args: object): Promise<string> => {
  const { state, code } = await app.result(await app.command(session, 'session.compact', args));
  return code ?? state;
};

export const compactChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: '"Compact now" waits for the turn, and can be taken back until then', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      await app.running(session);
      must((await ask(app, session, { wanted: false })) === 'not_possible', 'nothing waits yet');
      must((await ask(app, session, { wanted: true, keep: 'x' })) === 'done', 'it is taken');
      const { state } = await app.row(session);
      must(state?.doing === 'turn', 'the turn goes on');
      must(state.afterTurn?.compact?.keep === 'x', 'the state says that it waits, and the words');
      must((await ask(app, session, { wanted: false })) === 'done', 'it is taken back');
      const after = (await app.row(session)).state;
      must((after?.afterTurn?.compact ?? null) === null, 'and does not wait any more');
    },
  ),

  sharedCheck(
    { section, name: '"Compact now" is over with a word of what came of it', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      must((await ask(app, session, { wanted: true })) === 'done', 'it is taken');
      await app.wait('a word in the chat', () => app.bodies('note', session).at(0));
      const { state } = await app.row(session);
      must(state?.doing === 'none' && state.run === 'finished', 'the session rests again');
      must((state.afterTurn?.compact ?? null) === null, 'and nothing waits any more');
      must(app.bodies('turn.ended', session).length === 1, 'it is no turn');
    },
  ),

  sharedCheck(
    {
      section,
      name: '"Clear the context" is refused in a turn, and marks its place in the chat',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const clear = async (session: string): Promise<string> => {
        const { state, code } = await app.result(await app.command(session, 'session.clear', {}));
        return code ?? state;
      };
      const busy = await app.begin(bench.long);
      await app.running(busy);
      must((await clear(busy)) === 'not_possible', 'not while a turn runs');
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      must((await clear(session)) === 'done', 'it is taken');
      const { state } = await app.row(session);
      const mark = app.bodies('note', session).at(-1);
      must(typeof mark?.history === 'string', 'the chat has a line that names the new history');
      must(state?.history?.id === mark.history, 'and the state names the same one');
      must((state.context ?? null) === null, 'nothing is in it yet');
      must((await clear(session)) === 'not_possible', 'so there is nothing to clear');
    },
  ),
];
