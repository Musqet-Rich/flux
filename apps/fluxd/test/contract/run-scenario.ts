// Runs one scenario with whatever program it is given, real or replayed.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Agent, AgentStart, AgreedSignIn } from '../../src/agent/agent.ts';
import { claudeAgent } from '../../src/agent/claude/claude-agent.ts';
import { describeAddress } from '../../src/agent/claude/describe-address.ts';
import { open } from '../running-agent.ts';
import { letters } from './letters.ts';
import { lineGaps } from './line-gaps.ts';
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

export const SESSION = '00000000-0000-4000-8000-000000000001';

const environment = (home: string, server: string, key: string): Record<string, string> => ({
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

const agreedTo = (key: string, server: string, boxKey: Uint8Array): AgreedSignIn => {
  const from = 'environment';
  const address = { kind: 'address', name: 'ANTHROPIC_BASE_URL', from } as const;
  return {
    pays: { kind: 'key', name: key, from },
    beside: [{ ...address, ...describeAddress(server, boxKey) }],
  };
};

const withoutSignIn = { signIn: () => Promise.reject(new Error('not asked here')) };

interface OneProcess {
  readonly agent: Omit<Agent, 'signIn'>;
  readonly start: Partial<AgentStart>;
  readonly doing: Scenario['run'];
  readonly giveUp: Promise<unknown> | undefined;
  readonly recording: string;
}

// From its start to its end.
const oneProcess = async (one: OneProcess): Promise<Told> => {
  const { agent, start, doing, giveUp, recording } = one;
  const running = await open({ ...agent, ...withoutSignIn }, start);
  void giveUp?.then(() => running.session.end());
  const gave = await Promise.race([doing(running), running.next('exited')]).catch(String);
  const events = [...running.events];
  await running.session.end();
  return {
    events: [...told(events), ...(gave === undefined ? [] : [`gave ${JSON.stringify(gave)}`])],
    gaps: lineGaps(recording, start.resume === true, events),
  };
};

export const runScenario = async (
  {
    permission = 'allow-all',
    signsInBy = 'ANTHROPIC_API_KEY',
    run,
    resumed,
    model = 'sonnet',
  }: Scenario,
  { program, folder, server, recording, env = {}, giveUp }: RunScenario,
): Promise<Seen> => {
  const [work, home] = [join(folder, 'work'), join(folder, 'home')];
  const [privateFolder, accountFolder] = [join(folder, 'private'), join(folder, 'account')];
  await Promise.all([work, home, privateFolder].map((one) => mkdir(one)));
  const boxKey = Buffer.from('made up');
  const logged: string[] = [];
  const agent = claudeAgent({
    program,
    boxKey,
    privateFolder,
    log: (text) => {
      logged.push(text);
    },
  });
  const given = { ...environment(home, server, signsInBy), ...env };
  const start = {
    session: SESSION,
    folder: work,
    accountFolder,
    model,
    compactAt: 200_000,
    permission,
    agreed: agreedTo(signsInBy, server, boxKey),
    env: given,
  } as const;
  const process = { agent, giveUp, recording };
  const first = await oneProcess({ ...process, start, doing: run });
  const second = resumed
    ? await oneProcess({ ...process, start: { ...start, resume: true }, doing: resumed })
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
