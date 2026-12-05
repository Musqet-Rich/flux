import { randomBytes } from 'node:crypto';

import type { FluxSettings } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { PushMessage } from '../create-notifier.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { NewEntry } from '../routing/inbox-entry.ts';
import { routePlan } from '../routing/route-plan.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { RestartPause } from './restart-pause.ts';

// A daemon start's routing work (ADR 0042 § 12), after ADR 0017's settling (settle-orphans.ts),
// with the chain gate open; closed, the held-write push settling kept back goes as it always has.
// 1. Every entry `in_flight` goes back to `queued` with a failure, and every open ask's entry is
//    dropped: no ask survives a start.
// 2. Each routed session caught mid-turn gets a `restarted` entry in its nearest live manager's
//    inbox: waking after a self-update, digest after any other start, so a stopped fleet doesn't
//    restart itself; none with routing off. One that is itself a `chain` manager leaves its
//    manager only a digest note, since it resumes its own captains from its own entries, so no
//    two levels resume one captain.
// 3. After a self-update every manager is looked at, so what is queued goes. After any other start
//    the deliveries pause is set, if a `chain` manager exists (restart-pause.ts), and one
//    `restarted` push names the interrupted managers, the held writes dropped (§ 20) and the
//    waking entries now held back, only if one of those exists and a notify toggle is on.

export interface RestartOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  pause: RestartPause;
  delivery: { live: () => boolean; resumeAll: () => void };
  // The entries' ids; random unless a test gives them.
  newId?: () => string;
}

export interface RestartFacts {
  selfUpdate: boolean;
  interrupted: readonly string[];
  // The held-write `restarted` push settling made (settle-held-writes.ts), kept back for this one.
  held: readonly PushMessage[];
  now: Date;
}

type Push = (message: PushMessage) => Promise<void>;

const noteText = 'restarted; resuming its own captains';

const add = (o: RestartOptions, entry: NewEntry): void => {
  o.inbox.add(entry, (s) => {
    const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
    o.log.append(s.child, { type: 'routed', payload });
  });
};

const settleEntries = (o: RestartOptions, managers: readonly string[]): void => {
  for (const m of managers) {
    const bound = o.inbox.entries(m, ['in_flight']);
    const seqs = new Set(bound.flatMap((e) => (e.wakeSeq === null ? [] : [e.wakeSeq])));
    for (const seq of seqs) o.inbox.settle(m, seq, 'failed');
    const asks = o.inbox.entries(m, ['queued']).filter((e) => e.kind === 'ask');
    for (const e of asks) o.inbox.dropAsk(e.askId ?? '');
  }
};

// The managers told, and the interrupted `chain` managers themselves.
const tell = (o: RestartOptions, f: RestartFacts): string[] => {
  const tree = treeIndex(o.sessions);
  const named = new Set<string>();
  for (const child of f.interrupted) {
    const self = tree.get(child);
    if (self?.chain === true) named.add(child);
    const manager = routePlan.nearestLive(tree, child);
    if (self?.parent === undefined || manager === null) continue;
    named.add(manager);
    const own = self.chain === true;
    const draft = own
      ? { kind: 'note', waking: false, text: noteText }
      : { kind: 'restarted', waking: f.selfUpdate, text: '' };
    const id = o.newId?.() ?? randomBytes(4).toString('hex');
    add(o, { ...draft, id, manager, child });
  }
  return [...named];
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
  if (managers.length > 0) o.pause.pause(f.now);
  const waking = managers.flatMap((m) => o.inbox.entries(m.session, ['queued']));
  const n = waking.filter((e) => e.waking).length;
  const session = f.held[0]?.session ?? named[0] ?? managers[0]?.session;
  if (session === undefined || (f.held.length === 0 && named.length === 0 && n === 0)) return;
  if (!anyToggle(o.settings.get())) return;
  void push({ session, type: 'restarted', summary: summary(o, f.held, named, n) });
};

export const settleRestart =
  (o: RestartOptions) =>
  (f: RestartFacts, push: Push): void => {
    if (!o.delivery.live()) {
      for (const message of f.held) void push(message);
      return;
    }
    const chain = o.sessions.list().filter((s) => s.chain === true);
    settleEntries(
      o,
      chain.map((s) => s.session),
    );
    const named = o.settings.getRouting() ? tell(o, f) : [];
    if (f.selfUpdate) o.delivery.resumeAll();
    else notice(o, f, named, push);
  };
