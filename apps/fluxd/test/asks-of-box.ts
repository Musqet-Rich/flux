import type { BoxUpdate, CommandArgs, EntryBodies, SettingValues } from '@flux/protocol';

import type { LogStore } from '../src/log/log-store.ts';
import { APP } from './box-log.ts';

export interface AsksOfBox {
  readonly set: (value: SettingValues['away']) => void;
  // Gives back the id of the command. `to`: something else than this box.
  readonly update: (args?: CommandArgs['box.update'], to?: string) => string;
  // A session with this title and first message.
  readonly open: (text: string) => void;
  readonly send: (session: string, text: string) => void;
  // The one with this title, once it is there.
  readonly session: (title: string) => string | undefined;
  readonly result: (id: string) => EntryBodies['command.result'] | undefined;
  readonly said: () => BoxUpdate | undefined;
  readonly state: (session: string) => EntryBodies['session.state'] | undefined;
}

const week = 7 * 24 * 60 * 60_000;

type Asked = Partial<EntryBodies['command']> & Pick<EntryBodies['command'], 'name' | 'args'>;

// What an app asks of this box and sees of it. `log`: the one that is open now.
export const asksOfBox = (box: string, log: () => LogStore, now: () => number): AsksOfBox => {
  const command = (asked: Asked): string => {
    const id = crypto.randomUUID();
    const body = { id, to: box, by: `app:${APP}`, until: now() + week, ...asked };
    log().append([{ kind: 'command', body }]);
    return id;
  };
  return {
    set: (value) => {
      log().append([{ kind: 'setting', body: { name: 'away', value } }]);
    },
    update: (args = {}, to = box) => command({ name: 'box.update', args, to }),
    open: (text) => {
      command({ name: 'session.open', args: { agent: 'claude', title: text, message: { text } } });
    },
    send: (session, text) => {
      command({ name: 'session.send', to: session, args: { message: { text }, mode: 'queue' } });
    },
    session: (title) =>
      log()
        .values('session.created')
        .find(({ body }) => body.title === title)?.session,
    result: (id) => log().results(id).at(-1)?.body,
    said: () => log().values('box.update')[0]?.body,
    state: (session) => log().values('session.state', session)[0]?.body,
  };
};
