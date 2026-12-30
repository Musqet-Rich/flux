// Runs one scenario with whatever program it is given, real or replayed.
import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

import type { Agent, AgentStart } from '../../src/agent/agent.ts';
import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { open } from '../running-agent.ts';
import { letters } from './letters.ts';
import { lineGaps } from './line-gaps.ts';
import { madeUpSignIn } from './made-up-sign-in.ts';
import type { Scenario } from './scenario.ts';
import { told } from './told.ts';

export interface RunScenario {
  readonly program: string;
  // An empty folder for all of it.
  readonly folder: string;
  readonly server: string;
  // Of its first process: written by tap.ts, or played by replay.ts.
  readonly recording: string;
  readonly env?: Readonly<Record<string, string>>;
  // Ends the session, so that a scenario that waits for something that never comes ends too.
  readonly giveUp?: Promise<unknown>;
}

export interface Seen {
  readonly events: readonly string[];
  readonly read: readonly string[];
  readonly doubtful: boolean | undefined;
  // What fluxd wrote to its log, which is nothing when all is as it knows it.
  readonly logged: readonly string[];
  // See `lineGaps`.
  readonly gaps: readonly string[];
}

type Told = Pick<Seen, 'events' | 'gaps'>;

// Never the real managed settings.
export const { box } = madeUpSignIn;
export const SESSION = '00000000-0000-4000-8000-000000000001';

// What a session has of the box it runs on: nothing real.
export const environment = (home: string, server: string, key: string): Record<string, string> => ({
  PATH: process.env['PATH'] ?? '',
  HOME: home,
  TMPDIR: home,
  // What Claude Code says of a time is in the zone of the box.
  TZ: 'UTC',
  CLAUDE_CODE_TMPDIR: home,
  // Otherwise it goes on for minutes with some errors.
  CLAUDE_CODE_MAX_RETRIES: '1',
  DISABLE_AUTOUPDATER: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  ANTHROPIC_BASE_URL: server,
  [key]: 'made-up',
});

interface OneProcess {
  readonly agent: Agent;
  readonly start: Partial<AgentStart>;
  readonly doing: Scenario['run'];
  readonly giveUp: Promise<unknown> | undefined;
  readonly recording: string;
}

// From its start to its end.
const oneProcess = async (one: OneProcess): Promise<Told> => {
  const { agent, start, doing, giveUp, recording } = one;
  const running = await open(agent, start);
  void giveUp?.then(() => running.session.end());
  const gave = await Promise.race([doing(running), running.next('exited')]).catch(String);
  const events = [...running.events];
  await running.session.end();
  return {
    events: [...told(events), ...(gave === undefined ? [] : [`gave ${JSON.stringify(gave)}`])],
    gaps: lineGaps(recording, start.resume === true, events),
  };
};

const writeSettings = async (folder: string, settings: object): Promise<void> => {
  await mkdir(folder);
  await writeFile(join(folder, 'settings.json'), JSON.stringify(settings));
};

interface Places {
  readonly work: string;
  readonly elsewhere: string;
  readonly home: string;
  readonly privateFolder: string;
  // Of the programs of the scenario.
  readonly bin: string;
  // It is there only if there are settings to put in it.
  readonly accountFolder: string;
}

const makePlaces = async (
  folder: string,
  { settings, files = {}, programs = {} }: Scenario,
): Promise<Places> => {
  const [work, elsewhere] = [join(folder, 'work'), join(folder, 'elsewhere')];
  const [home, privateFolder] = [join(folder, 'home'), join(folder, 'private')];
  const [accountFolder, bin] = [join(folder, 'account'), join(folder, 'bin')];
  await Promise.all([work, elsewhere, home, privateFolder, bin].map((one) => mkdir(one)));
  const texts = Object.entries(files);
  await Promise.all(texts.map(([name, text]) => writeFile(join(work, name), text)));
  const scripts = Object.entries(programs);
  await Promise.all(
    scripts.map(([name, text]) =>
      writeFile(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 }),
    ),
  );
  if (settings !== undefined) await writeSettings(accountFolder, settings);
  return { work, elsewhere, home, privateFolder, bin, accountFolder };
};

const ofFlux = ({
  tools,
  afterCompact,
  atEnd,
}: Scenario): Pick<AgentStart, 'tools' | 'afterCompact' | 'atEnd'> => ({
  ...(tools && { tools }),
  ...(afterCompact && { afterCompact }),
  ...(atEnd && { atEnd }),
});

export const runScenario = async (
  scenario: Scenario,
  { program, folder, server, recording, env = {}, giveUp }: RunScenario,
): Promise<Seen> => {
  const { permission = 'allow-all', signsInBy = 'ANTHROPIC_API_KEY', model = 'sonnet' } = scenario;
  const { run, resumed } = scenario;
  const { work, elsewhere, home, privateFolder, bin, accountFolder } = await makePlaces(
    folder,
    scenario,
  );
  const logged: string[] = [];
  const agent = claudeAgent({
    program,
    box,
    privateFolder,
    log: (text) => {
      logged.push(text);
    },
  });
  const own = environment(home, server, signsInBy);
  const given = { ...own, PATH: `${bin}${delimiter}${own['PATH'] ?? ''}`, ...env };
  const start = {
    session: SESSION,
    folder: work,
    accountFolder,
    model,
    compactAt: 200_000,
    permission,
    agreed: madeUpSignIn.agreedTo(signsInBy, server),
    env: given,
    ...ofFlux(scenario),
  } as const;
  const process = { agent, giveUp, recording };
  const first = await oneProcess({ ...process, start, doing: run });
  const second = resumed
    ? await oneProcess({
        ...process,
        start: { ...start, folder: elsewhere, resume: true },
        doing: resumed,
      })
    : { events: [], gaps: [] };
  const history = await agent.history({ session: SESSION, accountFolder, env: given });
  return {
    events: [...first.events, ...second.events],
    read: [...(history?.read ?? [])].filter((id) => letters.has(id)).toSorted(),
    doubtful: history?.doubtful,
    logged,
    gaps: [...first.gaps, ...second.gaps],
  };
};
