import { join } from 'node:path';

import type { Methods } from '../answers/reading.ts';
import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';
import { askingPushes } from './asking-pushes.ts';
import { inItsTime } from './in-its-time.ts';
import type { PostParts, PushPost } from './post-push.ts';
import { postPush } from './post-push.ts';
import type { Changed, PushDesk, PushDeskOptions } from './push-desk.ts';
import { pushDesk } from './push-desk.ts';
import { pushFile } from './push-file.ts';
import { pushTargets } from './push-targets.ts';

export interface PushesOptions {
  // The data folder.
  folder: string;
  // This box.
  self: string;
  store: LogStore;
  members: Members;
  patience: PushDeskOptions['patience'];
  now: () => number;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
  // How a message leaves, for a test only.
  pushParts?: PostParts | undefined;
}

type Post = (one: PushPost) => ReturnType<typeof postPush>;

export interface Pushes {
  // What this app can ask.
  asked: (app: string) => Methods;
  // Resolves soon, also if a push service does not answer.
  close: () => Promise<void>;
}

// So long it waits at the end for answers that are on their way. What has none by then is sent once
// more after the next start, and the phone still shows one.
const lastAnswers = 2000;

const trouble =
  'something went wrong with the notifications. Sessions go on, and it is tried again within a minute.';

const refused =
  'a push service refused a notification, so a phone was not told. The usual cause is a wrong clock on this computer: check its date and time. This is said once, until one gets through again.';

// Says it when a service begins to refuse, and not for each that it refuses. Each service by itself,
// or one that takes them would have it said again and again of another that refuses. Which one it is
// is not said.
const telling = (post: Post, warn: PushesOptions['warn']): Post => {
  const refusing = new Set<string>();
  return async (one) => {
    const outcome = await post(one);
    const service = URL.parse(one.endpoint)?.origin ?? '';
    if (outcome.came === 'refused' && !refusing.has(service)) warn(refused);
    if (outcome.came === 'refused') refusing.add(service);
    if (outcome.came === 'sent') refusing.delete(service);
    return outcome;
  };
};

// What has changed, from the log. All of it at first, and after a step that went wrong.
const seeing = (
  desk: PushDesk,
): { add: (which: keyof Changed, sessions: Iterable<string>) => void; see: () => void } => {
  const changed = { states: new Set<string>(), notes: new Set<string>() };
  let isAll = true;
  return {
    add: (which, sessions) => {
      for (const session of sessions) changed[which].add(session);
    },
    see: () => {
      const some = isAll ? undefined : { states: [...changed.states], notes: [...changed.notes] };
      changed.states.clear();
      changed.notes.clear();
      isAll = true;
      desk.see(some);
      isAll = false;
    },
  };
};

// The notifications of this box, beside its sessions: it hears of them from the log, and whatever
// goes wrong in here never gets to them.
export const pushes = ({ folder, pushParts, warn, ...options }: PushesOptions): Pushes => {
  const { store, members, now } = options;
  const file = pushFile(join(folder, 'push.db'));
  const targets = pushTargets({ store, members, file });
  const ended = new AbortController();
  const post = telling((one) => postPush(one, ended.signal, pushParts), warn);
  const desk = pushDesk({ ...options, file, targets, post });
  const seen = seeing(desk);
  const work = (): number | undefined => {
    seen.see();
    desk.work();
    return file.next();
  };
  const { look, close } = inItsTime({
    work,
    now,
    trouble: () => {
      warn(trouble);
    },
  });
  const unwatch = store.watch(({ kinds, sessions }) => {
    if (kinds.has('session.state')) seen.add('states', sessions);
    if (kinds.has('note')) seen.add('notes', sessions);
    if (['session.state', 'note', 'box.info'].some((kind) => kinds.has(kind))) look();
  });
  members.watch(look);
  look();
  return {
    asked: (app) => askingPushes(targets, app),
    close: async () => {
      unwatch();
      close();
      const giveUp = setTimeout(() => {
        ended.abort();
      }, lastAnswers);
      await desk.idle();
      clearTimeout(giveUp);
      file.close();
    },
  };
};
