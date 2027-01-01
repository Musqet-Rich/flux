import type { CommandResult } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '4-session-life, 3.3';
const needs = 'turns';

const given = (app: CheckApp, session: string): string[] =>
  app.bodies('msg.user', session).map(({ text }) => text);

const stop = async (app: CheckApp, session: string, turn: string): Promise<void> => {
  const id = await app.done(session, 'session.stop', { turn });
  const states = app.bodies('command.result').flatMap((one) => (one.id === id ? [one.state] : []));
  must(states.join() === 'started,done', 'a stop has started, and is done with the turn');
  await app.rest(session, 1);
};

const refused = async (app: CheckApp, id: string): Promise<boolean> => {
  const { state, code } = await app.result(id);
  return state === 'refused' && code === 'not_possible';
};

export const queueChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'what is queued is given in order, one a turn, each once', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('One');
      await app.say(session, 'Two');
      await app.say(session, 'Three');
      await app.rest(session, 3);
      must(given(app, session).join() === 'One,Two,Three', 'each comes once, in order');
      const turns = new Set(app.bodies('msg.user', session).map(({ turn }) => turn));
      must(turns.size === 3, 'each has a turn of its own');
      must((await app.row(session)).queued === 0, 'nothing is left in the queue');
    },
  ),

  sharedCheck(
    { section, name: 'a steer goes into the turn that runs', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.atWork(session);
      const id = await app.say(session, 'This as well', 'steer');
      const message = await app.wait('the steer', () =>
        app.bodies('msg.user', session).find((one) => one.id === id),
      );
      must(message.turn === turn, 'it does not wait for another turn');
    },
  ),

  sharedCheck(
    { section, name: 'what waits can be edited, removed or sent now', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.atWork(session);
      const edited = await app.say(session, 'Edited');
      const removed = await app.say(session, 'Removed');
      const now = await app.say(session, 'Now');
      const better = { message: edited, edited: { text: 'Better' } };
      await app.done(session, 'queue.edit', better);
      await app.done(session, 'queue.remove', { message: removed });
      await app.done(session, 'queue.now', { message: now });
      must(given(app, session).join() === `${bench.long},Now`, 'sent now, it is a steer');
      await stop(app, session, turn);
      await app.done(session, 'queue.now', { message: edited });
      await app.rest(session, 2);
      // The agent may not have read "Now" before the stop. Then it comes again.
      const after = given(app, session).slice(2);
      must(after.filter((text) => text !== 'Now').join() === 'Better', 'the edit is what is given');
      const late = await app.command(session, 'queue.edit', better);
      must(await refused(app, late), 'once it is given, an edit is refused');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.5',
      name: 'a message that answers another has its words, as the box has them',
      needs,
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('One');
      await app.rest(session, 1);
      const one = app.entries(session).find(({ kind }) => kind === 'msg.user');
      must(one !== undefined, 'the first message is in the log');
      const entry = { log: one.log, seq: one.seq };
      const send = async (text: string, at = entry): Promise<unknown> => {
        const message = { text, reply: { entry: at, from: 'agent', text: 'Made up' } };
        return app.done(session, 'session.send', { message, mode: 'queue' });
      };
      await send('Two');
      await send('Three', { ...entry, seq: Number.MAX_SAFE_INTEGER });
      await app.rest(session, 3);
      const [first, second] = app
        .bodies('msg.user', session)
        .slice(1)
        .map(({ reply }) => reply);
      must(first?.from === 'operator' && first.text === 'One', 'it has who wrote it, and what');
      must(second?.from === null && second.text === null, 'of one that is gone it has nothing');
    },
  ),

  sharedCheck(
    {
      section: '4-session-life, 3.4',
      name: 'stop ends the turn it names and no other, and holds the queue',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.atWork(session);
      const other = await app.command(session, 'session.stop', { turn: 'an-earlier-turn' });
      must(await refused(app, other), 'a stop for another turn is refused');
      must((await app.row(session)).state?.run === 'working', 'and stops nothing');
      const waiting = await app.say(session, 'Wait');
      await stop(app, session, turn);
      const [ended] = app.bodies('turn.ended', session);
      must(ended?.turn === turn && ended.how === 'stopped', 'the turn is written as stopped');
      const item = app.bodies('queue', session).findLast(({ id }) => id === waiting);
      must(item?.status === 'held', 'what waits is held');
      await app.say(session, 'Go on', 'steer');
      await app.rest(session, 3);
      must(
        given(app, session).join() === `${bench.long},Go on,Wait`,
        'the next message goes first and lets go of the queue',
      );
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.2',
      name: 'what is only to be known starts nothing, and goes in front of the next message',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.atWork(session);
      const toKnow = { message: { text: 'To know' }, mode: 'queue', onlyToKnow: true };
      const id = await app.done(session, 'session.send', toKnow);
      must((await app.row(session)).queued === 0, 'it is not counted as waiting');
      await stop(app, session, turn);
      const item = app.bodies('queue', session).findLast((one) => one.id === id);
      must(item?.status === 'waiting', 'a stop does not hold it');
      await app.say(session, 'Go on');
      await app.rest(session, 2);
      must(given(app, session).join() === `${bench.long},To know,Go on`, 'it goes in front');
      const [first, next] = app.bodies('msg.user', session).slice(1);
      must(first?.turn === next?.turn, 'both are given in one turn');
      const read = app.bodies('turn.ended', session).at(-1)?.read ?? [];
      must(read.includes(id), 'the turn says that it was read');
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.2',
      name: 'what is only to be known is shown, edited and removed, and never sent now',
      needs,
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('One');
      await app.rest(session, 1);
      const args = { message: { text: 'To know' }, onlyToKnow: true };
      const send = async (): Promise<string> =>
        app.done(session, 'session.send', { ...args, mode: 'queue' });
      const [edited, removed] = [await send(), await send()];
      const { queue = [] } = await app.page(session);
      const shown = queue.flatMap(({ kind, body }) =>
        kind === 'queue' && body.onlyToKnow === true ? [body.id] : [],
      );
      must(shown.join() === `${edited},${removed}`, 'a page has them, marked as what they are');
      await app.done(session, 'queue.remove', { message: removed });
      await app.wait('the live queue with the one that is left', () =>
        app.live('queue').at(-1)?.ids.join() === edited ? true : undefined,
      );
      await app.done(session, 'queue.edit', { message: edited, edited: { text: 'Better' } });
      const now = await app.result(await app.command(session, 'queue.now', { message: edited }));
      must(now.code === 'only_to_know', 'it cannot be sent now');
      const steer = await app.command(session, 'session.send', { ...args, mode: 'steer' });
      must((await app.result(steer)).code === 'only_to_know', 'it is never a steer');
      must(app.bodies('turn.ended', session).length === 1, 'nothing of this begins a turn');
      await app.say(session, 'Two');
      await app.rest(session, 2);
      must(given(app, session).join() === 'One,Better,Two', 'the edit is what is given');
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.2',
      name: 'an order that clears the context first is refused in a turn, and else is all that the agent knows',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const fresh = async (session: string, text: string): Promise<CommandResult> => {
        const args = { message: { text }, mode: 'queue', fresh: true };
        return app.result(await app.command(session, 'session.send', args));
      };
      const busy = await app.begin(bench.long);
      await app.atWork(busy);
      must((await fresh(busy, 'Not now')).code === 'in_turn', 'it is refused in a turn');
      must(given(app, busy).join() === bench.long, 'and then nothing is sent');
      must(app.bodies('note', busy).length === 0, 'or cleared');
      const session = await app.begin('One');
      await app.rest(session, 1);
      const { state, answer } = await fresh(session, 'Two');
      must(state === 'done' && commands.isAnswer('session.send', answer), 'it is done');
      must(answer.cleared, 'the answer says that something was cleared');
      await app.rest(session, 2);
      const history = app.bodies('note', session).at(-1)?.history ?? null;
      const now = (await app.row(session)).state?.history;
      must(
        history !== null && now?.id === history,
        'the chat has the line, and the state the history',
      );
      must(given(app, session).join() === 'One,Two', 'the message is given after it');
    },
  ),
];
