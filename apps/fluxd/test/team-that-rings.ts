import type { SessionState } from '@flux/protocol';

import { managerWaits } from '../src/team/manager-waits.ts';
import { team } from '../src/team/team.ts';
import { type PushWorld, pushWorld } from './push-world.ts';
import { teamIn, type TeamWorld } from './team-world.ts';

type Teams = Pick<TeamWorld, 'direct' | 'settle' | 'erase'>;

export interface TeamThatRings extends PushWorld, Teams {
  // Opens a session at rest. Gives back its id.
  readonly open: (title: string, reportsTo?: string) => string;
  readonly state: (session: string, more: Partial<SessionState>) => void;
  // It asks its manager something. Gives back the id of the report.
  readonly asks: (session: string) => string;
  // Given to a manager, with these reports.
  readonly give: (session: string, reports: readonly string[]) => void;
  readonly stop: (session: string) => void;
  // These managers get nothing for so many minutes, with fluxd running, as the box counts it.
  readonly waits: (managers: readonly string[], minutes?: number) => void;
  // What the phone showed, as "title: text".
  readonly shown: () => string[];
}

// As much as one beat can count.
const step = 60_000;
const minute = 60_000;

type Writes = Pick<TeamThatRings, 'direct' | 'settle' | 'erase' | 'asks' | 'give' | 'stop'>;

// The store is another one after a restart.
const writesTo = ({ at, now }: PushWorld, app: string): Writes => ({
  direct: (session) => {
    teamIn(at().store).direct(session);
  },
  settle: (session) => {
    teamIn(at().store).settle(session);
  },
  erase: (session) => {
    teamIn(at().store).erase(session);
  },
  asks: (session) => {
    const id = crypto.randomUUID();
    const body = { id, kind: 'question', needs: 'manager', status: 'which' } as const;
    at().store.append([{ kind: 'report', session, term: 1, body }]);
    return id;
  },
  give: (session, reports) => {
    const id = crypto.randomUUID();
    const how = { from: 'flux', what: 'wake', mode: 'queue', status: 'given' } as const;
    const body = { id, ...how, reports: reports.map((one) => ({ id: one })) };
    at().store.append([{ kind: 'queue', session, term: 1, body }]);
  },
  stop: (session) => {
    const body = { id: crypto.randomUUID(), to: session, name: 'session.stop' } as const;
    const who = { by: `app:${app}`, until: now() + minute };
    at().store.append([{ kind: 'command', body: { ...body, args: { turn: 'a' }, ...who } }]);
  },
});

// A box with a phone, and teams in its log.
export const teamThatRings = async (): Promise<TeamThatRings> => {
  const world = await pushWorld();
  const phone = await world.phone();
  return {
    ...world,
    ...writesTo(world, phone.id),
    open: (title, reportsTo) =>
      world.at().begin(title, reportsTo === undefined ? undefined : { reportsTo }),
    state: (session, more) => {
      world.at().state(session, more);
    },
    waits: (managers, minutes = 31) => {
      const { patience, store } = world.at();
      for (let passed = 0; passed <= minutes * minute; passed += step) {
        world.pass(step);
        const all = managers.flatMap((one) => {
          const row = team.row(store, one);
          return row ? [[one, managerWaits.now(store, row, patience)] as const] : [];
        });
        patience.beat(new Map(all), world.now());
      }
    },
    shown: () => world.got(phone).map(({ title, text }) => `${title}: ${text}`),
  };
};
