import type { Frame, TopicData } from '@flux/protocol';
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
];
