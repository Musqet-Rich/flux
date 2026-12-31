import { readdirSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';

import { startBox } from '../../src/start-box.ts';
import { runs } from '../runs.ts';
import { busyAgent } from './busy-agent.ts';
import { type LongCall, longCalls } from './long-calls.ts';

// All of fluxd as a program of its own, with an agent that costs nothing. It says how it is whenever it is
// asked, and what it did since it was asked the last time. Started by `measured-box.ts`.

export interface HowItIs {
  // In ms, since the program began. Only once.
  readonly started: number;
  // In bytes, after a collection. `all` is what the system has given it.
  readonly held: number;
  readonly all: number;
  readonly files: number;
  // Since it was asked the last time, in ms: of the processor, and the longest that its thread was held up.
  readonly used: number;
  readonly late: number;
  // Only if it was watched.
  readonly calls: readonly LongCall[];
}

const every = 10;
const delays = monitorEventLoopDelay({ resolution: every });
const profiler = new Session();
profiler.connect();
await profiler.post('Profiler.enable');
await profiler.post('Profiler.setSamplingInterval', { interval: 500 });
await profiler.post('Profiler.start');
let isWatched = true;

const say = (sentence: unknown): void => {
  process.stderr.write(`fluxd: ${String(sentence)}\n`);
};
const { env } = process;
const box = await startBox({
  env,
  home: env['HOME'] ?? '',
  warn: say,
  fault: say,
  ...runs(busyAgent.make()),
});
const started = performance.now();
let before = process.cpuUsage();
delays.enable();

const howItIs = async (): Promise<HowItIs> => {
  // A hold is counted only once its thread is free again.
  await pause(3 * every);
  const { user, system } = process.cpuUsage(before);
  const late = Math.max(0, delays.max / 1e6 - every);
  const calls = isWatched ? longCalls((await profiler.post('Profiler.stop')).profile) : [];
  isWatched = false;
  globalThis.gc?.();
  const { heapUsed, external, rss } = process.memoryUsage();
  const files = readdirSync('/dev/fd').length;
  const used = (user + system) / 1000;
  return { started, held: heapUsed + external, all: rss, files, used, late, calls };
};

// `watch`: with the profile, from now on. Else only the numbers.
const answer = async (question: unknown): Promise<void> => {
  if (question === 'close') {
    await box.close();
    process.disconnect?.();
    return;
  }
  const how = question === 'how' ? await howItIs() : undefined;
  if (question === 'watch') {
    await profiler.post('Profiler.start');
    isWatched = true;
  }
  before = process.cpuUsage();
  delays.reset();
  process.send?.(how ?? 'ready');
};
process.on('message', (question) => void answer(question));
// Whoever measures is gone, maybe killed, and nobody else would end it.
process.once('disconnect', () => {
  process.exit();
});
process.send?.('ready');
