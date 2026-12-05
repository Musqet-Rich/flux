import type { DatabaseSync } from 'node:sqlite';

import type { AttachmentStore } from './create-attachment-store.ts';
import { createAttachmentStore } from './create-attachment-store.ts';
import type { CommentStore } from './create-comment-store.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import { createContextTracker } from './create-context-tracker.ts';
import { createCommentStore } from './create-comment-store.ts';
import type { DeviceStore } from './create-device-store.ts';
import { createDeviceStore } from './create-device-store.ts';
import type { EventLog } from './create-event-log.ts';
import { createEventLog } from './create-event-log.ts';
import type { ManagerStores } from './open-manager-stores.ts';
import { openManagerStores } from './open-manager-stores.ts';
import type { PushStore } from './create-push-store.ts';
import { createPushStore } from './create-push-store.ts';
import type { SessionStore } from './create-session-store.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SettingsStore } from './create-settings-store.ts';
import { createSettingsStore } from './create-settings-store.ts';

// Everything that lives in the one SQLite file (ADR 0006), opened over a database handle; the
// attachment store also owns a directory of files beside it (ADR 0020). The context tracker
// (ADR 0042 § 20) is opened here too: its state is the session rows' context columns, and the
// held writes of its nudge sequences.

export interface Stores extends ManagerStores {
  log: EventLog;
  attachments: AttachmentStore;
  sessions: SessionStore;
  devices: DeviceStore;
  comments: CommentStore;
  push: PushStore;
  settings: SettingsStore;
  context: ContextTracker;
}

export const openStores = (db: DatabaseSync, reposDir: string, attachmentsDir: string): Stores => {
  const log = createEventLog({ db });
  // The tracker is opened after the store that reads its columns, so the store asks it lazily.
  const live = { attention: (): boolean => false };
  const sessions = createSessionStore({
    db,
    lastSeq: log.lastSeq,
    attentionLive: () => live.attention(),
  });
  const settings = createSettingsStore({ db, reposDir });
  const manager = openManagerStores(db, { log, sessions, settings });
  live.attention = manager.attention.live;
  return {
    log,
    attachments: createAttachmentStore({ db, dir: attachmentsDir }),
    sessions,
    devices: createDeviceStore({ db }),
    comments: createCommentStore(db),
    push: createPushStore(db),
    settings,
    context: createContextTracker({
      sessions,
      settings,
      auto: manager.openAuto(settings),
    }),
    // Held writes and the nudge sequences' own records (ADR 0042 § 20), report modes (§ 6), and
    // the inboxes with their router (§§ 5, 7), and the tree rows' attention data (§ 17).
    ...manager,
  };
};
