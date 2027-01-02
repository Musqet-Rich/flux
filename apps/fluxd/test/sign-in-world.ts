import type { Method, Requests } from '@flux/protocol';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { onTestFinished } from 'vitest';

import type { Agent } from '../src/agent/agent.ts';
import { SignInDesk } from '../src/sign-in/sign-in-desk.ts';
import { type SignInLimits, signInLimits } from '../src/sign-in/sign-in-limits.ts';
import { type AnswersWorld, answersWorld } from './answers-world.ts';
import { person } from './people.ts';
import { signingAgent } from './pretend-log-in.ts';

// A box with two apps that sign in to an account on it.
export interface SignInWorld {
  desk: SignInDesk;
  members: AnswersWorld['box']['members'];
  // The data folder, and that of the accounts in it.
  folder: string;
  accounts: () => string[];
  phone: string;
  laptop: string;
  session: string;
  box: string;
  // What this member gets for it, or the code of why not.
  ask: Ask;
  // Begins one and waits for its link. Gives its id.
  begun: (who?: string) => Promise<string>;
}

type Ask = <M extends Method>(
  who: string,
  method: M,
  params: Requests[M]['params'],
) => Promise<Requests[M]['result'] | string | undefined>;

const asker =
  (desk: SignInDesk): Ask =>
  async (who, method, params) => {
    const answered = desk.asks(who)[method]?.(params);
    if (answered === undefined) return 'no such question';
    const all = 'later' in answered ? await answered.later : answered;
    return 'error' in all ? all.error.code : all.parts[0];
  };

export const signInWorld = async (
  // `null`: there is none.
  agent: Agent | null = signingAgent(),
  limits: Partial<SignInLimits> = {},
): Promise<SignInWorld> => {
  const { box, file, session } = await answersWorld();
  const folder = dirname(file);
  const { members } = box;
  const desk = new SignInDesk({
    folder,
    members,
    env: {},
    now: () => 1000,
    signsIn: () => agent ?? undefined,
    limits: { ...signInLimits, ...limits },
  });
  onTestFinished(() => desk.close());
  const [phone, laptop] = [await person(), await person()];
  await members.add({ key: phone.key, type: 'app', name: undefined });
  await members.add({ key: laptop.key, type: 'app', name: undefined });
  const all = join(folder, 'accounts');
  const accounts = (): string[] => (existsSync(all) ? readdirSync(all) : []);
  const ask = asker(desk);
  return {
    desk,
    ask,
    begun: async (who = phone.id) => {
      const waits = await ask(who, 'signin.begin', {});
      if (typeof waits !== 'object') throw new TypeError(`refused: ${String(waits)}`);
      return waits.id;
    },
    members,
    folder,
    accounts,
    phone: phone.id,
    laptop: laptop.id,
    session,
    box: box.id,
  };
};
