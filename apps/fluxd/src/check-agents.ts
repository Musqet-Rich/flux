import type { AgentCheck } from './agent/agent.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface CheckAgentsOptions {
  // By name.
  agents: ReadonlyMap<string, AgentHere | undefined>;
  env: Readonly<Record<string, string>>;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// An agent may update itself while fluxd runs.
const pause = 6 * 60 * 60_000;

const sentenceOf = (name: string, check: AgentCheck): string | undefined => {
  if (!check.usable) {
    return `${check.reason} Until that is put right, sessions with ${name} may fail.`;
  }
  return check.tested
    ? undefined
    : `this fluxd was not tested with ${name} ${check.version}. If a session goes wrong, that may be why.`;
};

// Tries each agent of this box at the start and now and then after it, and says what is wrong with
// it, once. Nothing waits for that. Gives what ends it, and resolves when no try runs any more.
export const checkAgents = ({ agents, env, warn }: CheckAgentsOptions): (() => Promise<void>) => {
  const said = new Map<string, string | undefined>();
  const checkOne = async (name: string, here: AgentHere): Promise<void> => {
    const check = await here.agent.check(env);
    const sentence = sentenceOf(name, check);
    if (sentence !== undefined && sentence !== said.get(name)) warn(sentence);
    said.set(name, sentence);
  };
  let checking: Promise<unknown> | undefined;
  const checkAll = async (): Promise<void> => {
    // One that takes this long is not started twice.
    if (checking) return;
    const all = [...agents].flatMap(([name, here]) => (here ? [checkOne(name, here)] : []));
    checking = Promise.allSettled(all);
    await checking;
    checking = undefined;
  };
  void checkAll();
  const clock = setInterval(() => void checkAll(), pause);
  return async () => {
    clearInterval(clock);
    await checking;
  };
};
