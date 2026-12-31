import type { KnownEntry } from '@flux/protocol';

import type { CheckApp } from '../../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { must } from '../../../../packages/pretend-fluxd/src/checks/must.ts';
import { busyAgent } from './busy-agent.ts';
import type { Month } from './made-month.ts';

// One that a Lead has opened here.
const isNew = ({ kind, body }: KnownEntry): boolean =>
  kind === 'session.created' && (body as { title: string }).title === 'A new one';

export type Act = (at: number) => Promise<unknown>;

// A Stop, and what has to be there before one: a turn that runs.
const stop = (app: CheckApp, session: string): [Act, Act] => {
  let [turn, over] = ['', 0];
  return [
    async () => {
      await app.done(session, 'session.stop', { turn });
      await app.rest(session, over + 1);
    },
    async () => {
      over = app.bodies('turn.ended', session).length;
      await app.say(session, busyAgent.wait);
      turn = await app.running(session);
    },
  ];
};

// Says this to a session, and waits until it has done it.
const tellIn =
  (app: CheckApp) =>
  async (session: string, text: string): Promise<void> => {
    const { length } = app.bodies('turn.ended', session);
    await app.say(session, text);
    await app.rest(session, length + 1);
    // A call that was refused is a turn that failed (`busyAgent`), and its time says nothing.
    const over = app.bodies('turn.ended', session).slice(length);
    must(
      over.every(({ how }) => how === 'finished'),
      `"${text}" is done`,
    );
  };

// What a person or an agent does, once each, and what has to come before it and is not measured. An agent does
// its part because a message says so, and that message is measured with it.
export const actsOf = (app: CheckApp, { sessions }: Month): [string, Act, Act?][] => {
  const idOf = (title: string): string => sessions.get(title) ?? '';
  const [boss, alone] = [idOf('The Director'), idOf('The session without a manager')];
  const [lead, builder] = [idOf('The Lead of the app'), idOf('Builder 1 of the app')];
  const tell = tellIn(app);
  const call =
    (session: string, tool: string, input: object): Act =>
    () =>
      tell(session, busyAgent.words({ do: 'call', tool, input }));
  const title = 'A new one';
  let stamp: number | null = null;
  return [
    ['the list in the app', () => app.rows()],
    ['opening a chat', () => app.page(lead)],
    ['a search', () => app.ask('search', { text: 'operator wants' })],
    ['a message to a session without a manager', () => tell(alone, 'Look again.')],
    ['a message to the Director', () => tell(boss, 'Look again.')],
    [
      'a changed setting',
      async (at) => {
        const body = { name: 'keep-details', value: 91 + at };
        const [answer] = await app.ask('value.set', { kind: 'setting', body, stamp });
        stamp = answer?.stamp ?? null;
      },
    ],
    ['flux_read of the whole team, by the Director', call(boss, 'flux_read', {})],
    ['flux_read of one, by its Lead', call(lead, 'flux_read', { session: builder })],
    ['an order, by a Lead', call(lead, 'flux_send', { to: builder, message: 'Look again.' })],
    ['flux_open, by a Lead', call(lead, 'flux_open', { title, message: 'Look.' })],
    [
      'closing one, by a Lead',
      (at) => {
        const [one] = app
          .entries()
          .filter((entry) => isNew(entry))
          .slice(at);
        return call(lead, 'flux_update', { session: one?.session, close: true })(at);
      },
    ],
    ['a Stop', ...stop(app, alone)],
  ];
};
