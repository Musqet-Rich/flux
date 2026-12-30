import type { Frame, Requests, TopicData, TurnEnded } from '@flux/protocol';
import { topics } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '4-session-life, 3.2';
const needs = 'turns';

const isStream = (one: Frame): one is Frame & { data: TopicData['stream'] } =>
  one.type === 'live' && one.topic === 'stream' && topics.understands('stream', one.data);

// Puts the text of a session together as it is written, and compares each piece with what is then
// in the log. Gives back how many it has compared.
const compare = (app: CheckApp, session: string): number => {
  let text = '';
  let compared = 0;
  for (const frame of app.frames) {
    if (isStream(frame) && frame.data.session === session) {
      const { at } = frame.data;
      must(at === 0 || at === text.length, 'each bit of text follows the one before');
      text = (at === 0 ? '' : text) + frame.data.text;
    }
    if (frame.type === 'live' && frame.topic === 'entries' && text !== '') {
      must(topics.understands('entries', frame.data), 'live entries make sense');
      for (const one of app.read(frame.data.entries)) {
        if (one.kind !== 'msg.agent' || one.session !== session) continue;
        must(one.body.text === text, 'the piece in the log is what was written live');
        text = '';
        compared += 1;
      }
    }
  }
  return compared;
};

// What the ends of these turns say that they used.
const costOf = (ends: readonly TurnEnded[]): Requests['session.cost']['result'] => {
  const usage = ends.flatMap((one) => one.usage ?? []);
  const isPriced = ({ cost, guess }: (typeof usage)[number]): boolean =>
    typeof cost === 'number' && guess !== true;
  const priced = usage.filter((one) => isPriced(one));
  const names = usage.filter((one) => !isPriced(one)).map(({ name }) => name);
  return {
    dollars: priced.length === 0 ? null : priced.reduce((sum, { cost }) => sum + (cost ?? 0), 0),
    unpriced: [...new Set(names)],
    ...(ends.some((one) => !one.usage) && { partial: true }),
  };
};

export const turnChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'text comes live, and then as a finished piece', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      await app.page(session);
      await app.say(session, 'Hello again');
      await app.rest(session, 2);
      must(compare(app, session) > 0, 'an app that has opened a session sees it being written');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.3',
      name: 'an app that opens a session in mid-turn is first sent the piece so far',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const later = await connect();
      const session = await app.begin(bench.long);
      await app.page(session);
      await app.wait('the middle of a piece', () => app.live('stream').find(({ at }) => at > 0));
      await later.page(session);
      const [first] = await later.wait('some more text', () => {
        const all = later.live('stream');
        return all.length > 5 ? all : undefined;
      });
      must(first?.at === 0, 'the first bit is from the start of the piece');
      compare(later, session);
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.3',
      name: 'an app that opens a session in mid-turn is told which tools are running',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const later = await connect();
      const session = await app.begin(bench.long);
      await app.page(session);
      await app.wait('a running tool', () =>
        app.live('tool').find(({ state }) => state === 'running'),
      );
      await later.page(session);
      const over = await later.wait('the end of a tool', () =>
        later.live('tool').find(({ state }) => state !== 'running'),
      );
      const start = later.live('tool').find(({ id }) => id === over.id);
      must(start?.state === 'running', 'a tool is running before it is done');
    },
  ),

  sharedCheck(
    { section, name: 'a turn begins with its message and ends with what it has read', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const turn = await app.running(session);
      await app.rest(session, 1);
      const [message] = app.bodies('msg.user', session);
      must(message?.turn === turn && message.text === 'Hello', 'the message is in the turn');
      const [ended] = app.bodies('turn.ended', session);
      must(ended?.turn === turn && ended.how === 'finished', 'the end is of that turn');
      must(ended.read.includes(message.id), 'it names the message that was read');
      const { state } = await app.row(session);
      must(state?.doing === 'none' && state.turn?.id === turn, 'the state says it is over');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'a session has cost what its turns say, and a price that is not known is said',
      needs,
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      await app.say(session, 'Hello again');
      await app.rest(session, 2);
      const [cost] = await app.ask('session.cost', { session });
      const meant = costOf(app.bodies('turn.ended', session));
      must(JSON.stringify(cost) === JSON.stringify(meant), 'it is what the turns come to');
      const { code } = await app.refusal('session.cost', { session: `${session}-not` });
      must(code === 'not_found', 'a session that is not there has no cost');
    },
  ),
];
