import type { Bench } from './bench.ts';
import { CheckApp } from './check-app.ts';

export interface SharedCheck {
  // Where the design promises it, such as `2-messages-versions, 2.4`.
  section: string;
  name: string;
  // Besides a box: an agent that runs turns, one that may lead a team, or a second box that can be told
  // to sleep. Whoever has not got that yet leaves the check out.
  needs: 'nothing' | 'turns' | 'leader' | 'sleeper';
  // Fails with a `CheckFailed` that says what was promised.
  run: (bench: Bench) => Promise<void>;
}

export interface CheckTools {
  bench: Bench;
  // One more app, greeted by both sides.
  connect: () => Promise<CheckApp>;
  // One more app that has said nothing.
  app: () => CheckApp;
}

type Body = (tools: CheckTools) => Promise<void>;

// Makes a check of what it does. Its lines are closed when it is over.
export const sharedCheck = (
  { section, name, needs = 'nothing' }: Omit<SharedCheck, 'run' | 'needs'> & Partial<SharedCheck>,
  body: Body,
): SharedCheck => ({
  section,
  name,
  needs,
  run: async (bench) => {
    const apps: CheckApp[] = [];
    const app = (): CheckApp => {
      const one = new CheckApp(bench);
      apps.push(one);
      return one;
    };
    const connect = async (): Promise<CheckApp> => {
      const one = app();
      await one.greet();
      // Once it has answered, it has heard the hello and tells this app everything.
      await one.rows();
      return one;
    };
    try {
      await body({ bench, app, connect });
    } finally {
      for (const one of apps) one.close();
    }
  },
});
