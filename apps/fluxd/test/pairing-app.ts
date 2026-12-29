import type { MemberType, PairingNews, PairingQuestion, Requests } from '@flux/protocol';
import { onTestFinished, vi } from 'vitest';

import { Answers } from '../src/answers/answers.ts';
import { appPairing } from '../src/answers/app-pairing.ts';
import { besideLog } from './beside-log.ts';
import type { HandApp, HandLine } from './hand-app.ts';
import { handApp } from './hand-app.ts';
import type { World } from './pairing-world.ts';
import { pairingWorld } from './pairing-world.ts';
import type { Phone } from './phone.ts';
import { tempFolder } from './temp-folder.ts';

export interface PairingApp extends HandApp {
  open: (type?: MemberType) => Requests['pairing.open']['result'];
  // All that it was told, once there is as much.
  news: (count: number) => Promise<PairingNews[]>;
}

export interface Asked {
  pairing: string;
  question: PairingQuestion;
  phone: Phone;
  // What the phone shows.
  digits: string;
}

export interface AppsThatPair extends World {
  warnings: string[];
  // An app that has said hello.
  app: (options?: HandLine) => PairingApp;
  // Somebody comes by the link of a pairing that this app opens, and it is asked about them.
  asked: (app: PairingApp, type?: MemberType) => Promise<Asked>;
}

export const relays = ['https://one.example.com', 'https://two.example.com'];

export const secretOf = (link: string): string => link.slice(link.lastIndexOf('.') + 1);

// A box with a real list of members and a real desk, whose apps are on lines made by hand.
export const appsThatPair = async (): Promise<AppsThatPair> => {
  const folder = await tempFolder();
  const world = await pairingWorld(folder);
  const { box, desk, call } = world;
  onTestFinished(box.close);
  const warnings: string[] = [];
  const warn = (sentence: string): void => void warnings.push(sentence);
  const answers = new Answers({
    self: box.id,
    store: box.log.store,
    members: box.members,
    ...besideLog(folder),
    now: () => 1000,
    version: '3.0.0',
    features: [],
    warn,
    more: ({ send }) =>
      appPairing({ open: desk.open, key: box.pair.publicKey, relays: () => relays, send, warn }),
  });
  const app = (options?: HandLine): PairingApp => {
    const one = handApp(answers.serve, options);
    one.hello();
    const open = (type: MemberType = 'app'): Requests['pairing.open']['result'] => {
      const [result] = one.parts('pairing.open', { type });
      if (result === undefined) throw new TypeError('no answer');
      return result;
    };
    const news = (count: number): Promise<PairingNews[]> =>
      vi.waitFor(
        () => {
          const all = one.live('pairing');
          if (all.length < count) throw new TypeError(`only ${String(all.length)} came`);
          return all;
        },
        { interval: 2, timeout: 5000 },
      );
    return { ...one, open, news };
  };
  const asked = async (one: PairingApp, type?: MemberType): Promise<Asked> => {
    const before = one.live('pairing').length;
    const { pairing, link } = one.open(type);
    const phone = await call();
    const digits = await phone.prove({ secret: secretOf(link), name: 'Phone', as: 'app' });
    const last = (await one.news(before + 1)).at(-1);
    if (last?.state !== 'asks') throw new TypeError('it was not asked');
    return { pairing, question: last.question, phone, digits };
  };
  return { ...world, warnings, app, asked };
};
