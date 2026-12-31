import type { SessionState } from '@flux/protocol';
import { join } from 'node:path';

import { type LogStore, logStore } from '../src/log/log-store.ts';
import { type Box, openBox } from '../src/open-box.ts';
import { type PushDesk, pushDesk } from '../src/push/push-desk.ts';
import { type PushFile, pushFile } from '../src/push/push-file.ts';
import type { PushSenderOptions } from '../src/push/push-sender.ts';
import { type PushTargets, pushTargets } from '../src/push/push-targets.ts';
import { Patience } from '../src/team/patience.ts';

export const TURN = '5d0f1c2e-7a4b-4c3d-8e9f-0a1b2c3d4e5f';

export interface DeskIn {
  box: Box;
  store: LogStore;
  file: PushFile;
  targets: PushTargets;
  desk: PushDesk;
  // Which managers get nothing. Nobody counts for it here.
  patience: Patience;
  // Opens a session here.
  begin: (title: string, more?: { reportsTo: string }) => string;
  // It is so from now on.
  state: (session: string, more: Partial<SessionState>) => void;
  close: () => void;
}

export interface DeskInOptions extends Pick<PushSenderOptions, 'post' | 'now'> {
  aroundStore?: (store: LogStore) => LogStore;
  aroundFile?: (file: PushFile) => PushFile;
}

// What sends the notifications of a box, on a real log and a real list of members in this folder,
// all by one clock.
export const deskIn = async (
  folder: string,
  { post, now, aroundStore = (one) => one, aroundFile = (one) => one }: DeskInOptions,
): Promise<DeskIn> => {
  const box = await openBox(folder, now);
  const { id: self, members } = box;
  const isFull = (id: string): boolean => members.isFull(id);
  const at = join(folder, 'clocked.db');
  const store = aroundStore(logStore({ file: at, box: self, version: '3.0.0', isFull, now }));
  const file = aroundFile(pushFile(join(folder, 'push.db')));
  const targets = pushTargets({ store, members, file });
  const patience = new Patience();
  const desk = pushDesk({ self, store, patience, file, targets, post, now });
  return {
    box,
    store,
    file,
    targets,
    desk,
    patience,
    begin: (title, more) => {
      const session = `${self}-${crypto.randomUUID()}`;
      const body = { agent: 'claude', title, message: { text: 'Hello' }, ...more };
      store.append([{ kind: 'session.created', session, body }]);
      return session;
    },
    state: (session, more) => {
      const turn = { id: TURN, openedBy: 'message', ended: now(), how: 'finished' } as const;
      const body: SessionState = { run: 'finished', since: now(), doing: 'none', turn, ...more };
      store.append([{ kind: 'session.state', session, term: 1, body }]);
    },
    close: () => {
      file.close();
      store.close();
      box.close();
    },
  };
};
