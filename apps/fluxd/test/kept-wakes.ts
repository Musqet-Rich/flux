import { random } from '../src/log/test/random.ts';
import { team as teamOf } from '../src/team/team.ts';
import { stuckWorld } from './stuck-world.ts';

const minute = 60_000;

export interface KeptWakes {
  // Something happens, and some time passes. Whether each manager is to be woken by the answer that is kept,
  // and by one that is asked anew.
  readonly step: () => { readonly kept: string[]; readonly anew: string[] };
  // What was done, one after the other.
  readonly did: readonly string[];
}

// A Lead, its Builder, and two sessions that are Director in turn, or none is. Wakes are given, and the last
// one may come back unread, also to one that is Director no more.
export const keptWakes = async (seed: number): Promise<KeptWakes> => {
  const world = await stuckWorld();
  const { log, add, boss, lead, builder, team, direct, state, report, item, write, pass } = world;
  const dice = random(seed);
  const next = add('next');
  state(next);
  const given: { readonly id: string; readonly to: string }[] = [];
  const did: string[] = [];
  let ids = 0;
  const newId = (): string => {
    ids += 1;
    return String(ids);
  };
  const managers = (): string[] => [teamOf.director(log)?.session ?? [], lead].flat();
  const things: Readonly<Record<string, () => void>> = {
    report: () => {
      report(dice.pick([lead, builder]), newId(), { kind: 'question', needs: 'manager' });
    },
    wake: () => {
      const [to, id] = [dice.pick(managers()), newId()];
      const asked = world.asks(to);
      if (asked.do !== 'wake') return;
      given.push({ id, to });
      item(to, { id, what: 'wake', reports: asked.holds.reports.map((one) => ({ id: one })) });
    },
    'the wake comes back': () => {
      const last = given.pop();
      if (last) item(last.to, { id: last.id, what: 'wake', status: 'removed' });
    },
    'another Director': () => {
      direct(dice.pick([boss, next, null]));
    },
    'the operator writes': () => {
      write(dice.pick([boss, next, lead]), newId());
    },
  };
  return {
    did,
    step: () => {
      const name = dice.pick(Object.keys(things));
      did.push(name);
      things[name]?.();
      pass(dice.pick([0, 5000, 3 * minute]));
      return {
        kept: managers().map((one) => team.of(one).do),
        anew: managers().map((one) => world.asks(one).do),
      };
    },
  };
};
