// Runs one scenario with whatever program it is given, the real Pi or its recording.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { Agent, AgentEvent, AgentStart } from '../../src/agent/agent.ts';
import { piAgent } from '../../src/agent/pi/pi-agent.ts';
import { open } from '../running-agent.ts';
import { letters } from './letters.ts';
import type { PiScenario } from './pi-scenario.ts';
import { told } from './told.ts';

export interface RunPiScenario {
  readonly program: string;
  // An empty folder for all of it.
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
  // Ends the session, so that a scenario that waits for something that never comes ends too.
  readonly giveUp?: Promise<unknown>;
}

const session = '00000000-0000-4000-8000-000000000001';

const model = (id: string): object => ({
  id,
  reasoning: true,
  input: ['text'],
  contextWindow: 32_768,
  maxTokens: 4096,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

// The Ollama on this computer. The key is a word that Pi wants to have, and Ollama looks at none.
const ollama = {
  providers: {
    ollama: {
      baseUrl: 'http://127.0.0.1:11434/v1',
      api: 'openai-completions',
      apiKey: 'none',
      compat: { supportsDeveloperRole: false },
      models: [model('qwen3.5:4b'), model('gemma4:latest')],
    },
  },
};

const write = async (folder: string, files: Readonly<Record<string, string>>): Promise<void> => {
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), text);
    }),
  );
};

// What was used differs with each answer of a model, so only that something was is told.
const plain = (event: AgentEvent): AgentEvent =>
  event.kind === 'turn-ended' ? { ...event, usage: [] } : event;
const counted = (events: readonly AgentEvent[]): string[] =>
  events.flatMap((event) =>
    event.kind === 'turn-ended'
      ? event.usage.map((one) => `used ${Object.keys(one).join(' ')}`)
      : [],
  );

const oneProcess = async (
  agent: Agent,
  start: Partial<AgentStart>,
  doing: PiScenario['run'],
  { env, giveUp }: RunPiScenario,
): Promise<{ readonly events: string[]; readonly used: string[] }> => {
  const running = await open(agent, start);
  void giveUp?.then(() => running.session.end());
  const kill = (): void => {
    const pid = Number(readFileSync(`${env['TAP_FILE'] ?? ''}.pid`, 'utf8'));
    // Of 0 and less it would be a whole group of them.
    if (pid > 0) process.kill(pid, 'SIGKILL');
  };
  const gone = async (): Promise<void> => {
    await running.next('exited');
  };
  const gave = await Promise.race([doing(running, kill), gone()]).catch(String);
  const events = [...running.events];
  await running.session.end();
  return {
    events: [
      ...told(events.map((event) => plain(event))),
      ...(gave === undefined ? [] : [`gave ${JSON.stringify(gave)}`]),
    ],
    used: counted(events),
  };
};

// Whatever the person has set up, all made up, and what Pi has of the box.
const setUp = async (
  { settings, models = ollama, set, files, start }: PiScenario,
  { folder, env }: RunPiScenario,
): Promise<Partial<AgentStart>> => {
  const at = (name: string): string => join(folder, name);
  const names = ['work', 'elsewhere', 'home', 'agent', 'private', 'histories'];
  await Promise.all(names.map((name) => mkdir(at(name))));
  await write(at('agent'), {
    ...(models !== null && { 'models.json': JSON.stringify(models) }),
    ...(settings && { 'settings.json': JSON.stringify(settings) }),
    ...set,
  });
  await write(at('work'), files ?? {});
  return {
    session,
    folder: at('work'),
    model: 'ollama/qwen3.5:4b',
    env: {
      PATH: process.env['PATH'] ?? '',
      HOME: at('home'),
      TMPDIR: at('home'),
      TZ: 'UTC',
      PI_CODING_AGENT_DIR: at('agent'),
      PI_OFFLINE: '1',
      ...env,
    },
    ...start,
  };
};

export const runPiScenario = async (
  scenario: PiScenario,
  place: RunPiScenario,
): Promise<object> => {
  const { folder, program } = place;
  const start = await setUp(scenario, place);
  const logged: string[] = [];
  const agent = piAgent({
    program,
    histories: join(folder, 'histories'),
    privateFolder: join(folder, 'private'),
    log: (text) => {
      logged.push(text);
    },
  });
  const first = await oneProcess(agent, start, scenario.run, place);
  const { resumed } = scenario;
  const again = { ...start, folder: join(folder, 'elsewhere'), resume: true };
  const second = resumed
    ? await oneProcess(agent, again, resumed, place)
    : { events: [], used: [] };
  const history = await agent.history({ session, env: {} });
  return {
    events: [...first.events, ...second.events],
    used: [...new Set([...first.used, ...second.used])],
    read: [...(history?.read ?? [])].filter((id) => letters.has(id)).toSorted(),
    doubtful: history?.doubtful === true,
    logged,
  };
};
