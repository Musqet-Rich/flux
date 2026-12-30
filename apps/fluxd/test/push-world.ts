import type { Notifications, PushNotice } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { PushOutcome, PushPost } from '../src/push/post-push.ts';
import { type DeskIn, type DeskInOptions, deskIn } from './desk-in.ts';
import { type Person, person } from './people.ts';
import { type PretendBrowser, pretendBrowser } from './pretend-browser.ts';
import { tempFolder } from './temp-folder.ts';

export interface Phone extends Person {
  browser: PretendBrowser;
  endpoint: string;
}

export interface PushWorld {
  // The fluxd that runs now.
  at: () => DeskIn;
  // A member that has signed up.
  phone: () => Promise<Phone>;
  signUp: (phone: Phone) => void;
  set: (value: Notifications) => void;
  // Goes on by so many milliseconds.
  pass: (ms: number) => void;
  now: () => number;
  // The desk sees what is new, and does what is due so long after that.
  round: (ms?: number) => Promise<void>;
  // All that was sent, with whether the service took it.
  posts: PushPost[];
  // What this phone was sent.
  got: (phone: Phone) => PushNotice[];
  // How the push service answers from now on.
  answer: (outcome: PushOutcome) => void;
  restart: () => Promise<void>;
}

const minute = 60_000;

// A push service that is made by hand.
const handService = (): Pick<PushWorld, 'posts' | 'got' | 'answer'> &
  Pick<DeskInOptions, 'post'> => {
  const posts: PushPost[] = [];
  let outcome: PushOutcome = { came: 'sent' };
  return {
    posts,
    post: (one) => {
      posts.push(one);
      return Promise.resolve(outcome);
    },
    got: ({ endpoint, browser }) =>
      posts.filter((one) => one.endpoint === endpoint).map(({ body }) => browser.read(body)),
    answer: (next) => {
      outcome = next;
    },
  };
};

// A box that sends notifications, with phones of its own and a clock that the test moves.
export const pushWorld = async (): Promise<PushWorld> => {
  const folder = await tempFolder();
  // Noon, in winter.
  let time = Date.UTC(2026, 0, 15, 12);
  const now = (): number => time;
  const { post, ...service } = handService();
  let at = await deskIn(folder, { post, now });
  onTestFinished(() => {
    at.close();
  });
  const signUp = ({ id, browser: { p256dh, auth }, endpoint }: Phone): void => {
    if (at.targets.key() === undefined) at.targets.makeKey();
    at.targets.set(id, { endpoint, p256dh, auth });
  };
  return {
    at: () => at,
    signUp,
    phone: async () => {
      const who = await person();
      await at.box.members.add({ key: who.key, type: 'app', name: undefined });
      const endpoint = `https://push.example.net/${who.id}`;
      const phone = { ...who, browser: pretendBrowser(), endpoint };
      signUp(phone);
      return phone;
    },
    set: (value) => {
      at.store.append([{ kind: 'setting', body: { name: 'notifications', value } }]);
    },
    pass: (ms) => {
      time += ms;
    },
    now,
    round: async (ms = minute) => {
      at.desk.see();
      time += ms;
      at.desk.work();
      await at.desk.idle();
    },
    ...service,
    restart: async () => {
      at.close();
      at = await deskIn(folder, { post, now });
    },
  };
};
