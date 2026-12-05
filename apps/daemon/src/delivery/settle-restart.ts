import type { FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { EntriesOptions } from './restart-entries.ts';
import { restartEntries } from './restart-entries.ts';
import type { RestartPause } from './restart-pause.ts';

// A daemon start's routing work (ADR 0042 § 12), after ADR 0017's settling (settle-orphans.ts),
// with the chain gate open; closed, the held-write push settling kept back goes as it always has.
// 1. Every entry `in_flight` goes back to `queued` with a failure, and every open ask's entry is
//    dropped: no ask survives a start. (A held `wake` was already dropped after a self-update,
//    settle-held-writes.ts, so its entries go only once.)
// 2. Each session caught mid-turn with routed work tells its nearest live manager
//    (restart-entries.ts): a `restarted` entry, waking only after a self-update, so a stopped
//    fleet doesn't restart itself; none with routing off, though the push still names them.
// 3. After a self-update every manager is looked at, so what is queued goes; a pause a crash left
//    set stays set, since only the operator lifts it, unless no `chain` manager is left. After any other start the deliveries pause
//    is set if a `chain` manager exists, and cleared if none does (restart-pause.ts), and one
//    `restarted` push names the interrupted managers, the held writes dropped (§ 20) and the
//    waking entries now held back, if one of those exists and a notify toggle is on. A start that
//    finds the pause already set (a crash loop) pushes only for held writes or interrupted turns.
// 4. Settled inbox entries older than a day are pruned (slice gap G3).
// 5. § 6's late completion judges each manager's last turn from before the stop (`recheck`),
//    but for one with a session caught mid-turn in its subtree, before the push.

export interface RestartOptions extends EntriesOptions {
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  pause: RestartPause;
  delivery: { live: () => boolean; look: () => void };
  // § 6's late completion judges the turns recorded before the stop (the router's `started`).
  recheck?: (interrupted: readonly string[]) => void;
}

export interface RestartFacts {
  selfUpdate: boolean;
  interrupted: readonly string[];
  // The held-write `restarted` push settling made (settle-held-writes.ts), kept back for this one.
  held: readonly PushMessage[];
  now: Date;
}

type Push = (message: PushMessage) => Promise<void>;

// Settled inbox entries are kept a day, past any window a start rebuilds from (§ 11's hour).
const keepMs = 24 * 60 * 60_000;

// Requeues what was in flight and drops asks' entries; returns the managers that had entries in
// flight.
const settleEntries = (o: RestartOptions, managers: readonly string[]): Set<string> => {
  const inFlight = new Set<string>();
  for (const m of managers) {
    const bound = o.inbox.entries(m, ['in_flight']);
    if (bound.length > 0) inFlight.add(m);
    const seqs = new Set(bound.flatMap((e) => (e.wakeSeq === null ? [] : [e.wakeSeq])));
    for (const seq of seqs) o.inbox.settle(m, seq, 'failed');
    const asks = o.inbox.entries(m, ['queued']).filter((e) => e.kind === 'ask');
    for (const e of asks) o.inbox.dropAsk(e.askId ?? '');
  }
  return inFlight;
};

const titleOf = (o: RestartOptions, session: string): string => o.sessions.get(session).title;

const summary = (o: RestartOptions, held: readonly PushMessage[], named: string[], n: number) => {
  const words = held.length === 0 ? ['Flux restarted.'] : held.map((m) => m.summary);
  if (named.length > 0) {
    words.push(`Interrupted: ${named.map((s) => titleOf(o, s)).join(', ')}.`);
  }
  const wait = n === 1 ? '1 waking entry waits' : `${String(n)} waking entries wait`;
  if (n > 0) words.push(`${wait} until you send to a manager.`);
  return words.join(' ');
};

const anyToggle = (flux: FluxSettings): boolean =>
  flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;

const notice = (o: RestartOptions, f: RestartFacts, named: string[], push: Push): void => {
  const managers = o.sessions.list().filter((s) => s.chain === true && s.archived !== true);
  const already = o.pause.paused();
  if (managers.length === 0) o.pause.lift();
  else o.pause.pause(f.now);
  const waking = managers.flatMap((m) => o.inbox.entries(m.session, ['queued']));
  const n = waking.filter((e) => e.waking).length;
  const news = f.held.length > 0 || named.length > 0;
  const session = f.held[0]?.session ?? named[0] ?? managers[0]?.session;
  if (session === undefined || !(news || (n > 0 && !already))) return;
  if (!anyToggle(o.settings.get())) return;
  void push({ session, type: 'restarted', summary: summary(o, f.held, named, n) });
};

// One step of the routing work: a fault is logged, never thrown, and the rest still run.
const step = <T>(what: string, run: () => T, otherwise: T): T => {
  try {
    return run();
  } catch (error) {
    console.error(`flux daemon: restart ${what} failed: ${String(error)}`);
    return otherwise;
  }
};

// Steps 1, 2, 4 and 5, each guarded on its own, so the pause and the push, or a self-update's
// look, still follow (slice gap G47); returns the managers to name and the sessions given a
// `restarted` entry.
const routingWork = (o: RestartOptions, f: RestartFacts, chain: readonly { session: string }[]) => {
  step('prune', () => o.inbox.prune(new Date(f.now.getTime() - keepMs)), 0);
  const managers = chain.map((s) => s.session);
  const inFlight = step('requeue', () => settleEntries(o, managers), new Set<string>());
  const interrupted = { sessions: f.interrupted, inFlight };
  const routing = o.settings.getRouting();
  const tell = () => restartEntries.tell(o, interrupted, routing, f.selfUpdate);
  const told = step('entries', tell, { named: [], restarted: [] });
  // Before the push, so what late completion queues is counted in it.
  step('late completion', () => o.recheck?.(f.interrupted) ?? null, null);
  return told;
};

// Returns the sessions given a `restarted` entry, whose own message after a self-update says so
// (ADR 0048).
export const settleRestart =
  (o: RestartOptions) =>
  (f: RestartFacts, push: Push): string[] => {
    if (!o.delivery.live()) {
      for (const message of f.held) void push(message);
      return [];
    }
    const chain = o.sessions.list().filter((s) => s.chain === true);
    const { named, restarted } = routingWork(o, f, chain);
    if (!f.selfUpdate) notice(o, f, named, push);
    else if (chain.some((s) => s.archived !== true)) o.delivery.look();
    else o.pause.lift();
    return restarted;
  };
