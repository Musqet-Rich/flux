import { type AccountStage, accountStage } from './account-stage.ts';
import type { DeskIn } from './desk-in.ts';

const HOUR = 60 * 60_000;

export interface SignInStage extends AccountStage {
  named: (id: string, name: string) => void;
  set: (sort: 'current' | 'next' | 'name', value: string | null) => void;
  // Goes on so long in steps of an hour, with a look at each.
  goes: (ms: number) => Promise<void>;
  // Of all that the phone got.
  all: () => string[];
}

// The same box, whose sign-ins have an end. The account that it uses has the name of its address.
export const signInStage = async (): Promise<SignInStage> => {
  const stage = await accountStage();
  const { world, phone } = stage;
  const write = (...drafts: Parameters<DeskIn['store']['append']>[0][number][]): void => {
    world.at().store.append(drafts);
  };
  const named = (id: string, name: string): void => {
    write({ kind: 'account', body: { id, name, type: 'subscription' } });
  };
  named('org/someone@example.com/subscription', 'someone@example.com');
  return {
    ...stage,
    named,
    set: (sort, value) => {
      write({ kind: 'setting', body: { name: `box/${world.at().box.id}/${sort}`, value } });
    },
    goes: async (ms) => {
      for (const _ of Array.from({ length: ms / HOUR })) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
        await world.round(HOUR);
      }
    },
    all: () => world.got(phone).map(({ title }) => title),
  };
};
