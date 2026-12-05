import type { EventPayloads, KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { MarshalOptions } from './marshal-phone.ts';
import { marshalPhone } from './marshal-phone.ts';
import type { OpenTurn, PhoneRule, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import { routePlan } from './route-plan.ts';

// The notifier's rule for a routed box (ADR 0042 §§ 5, 13, 22), read only while routing is on
// (create-router.ts). A session with a live `chain` ancestor never pushes, rings or stamps itself:
// its notifies and asks reach the phone only through its manager, or § 10's escalation. The field
// marshal and an orphan follow their own rules (marshal-phone.ts). A session outside the tree is
// flat, except a turn a live `chain` manager sent it without the operator in it: its outcome goes
// to that manager's inbox (§ 5), so it is not pushed too. Judged before the router reads the
// event, so a turn's end still sees the turn open (`peek`).

export interface PhoneOptions extends MarshalOptions {
  tree: () => TreeIndex;
  covers: (manager: string, session: string) => boolean;
  peek: (session: string) => OpenTurn | null;
}

// Per session, what a turn leaves for a later frame: the verdict for the idle after its
// `turn.ended`, whose turn is gone by then, and a wake turn's notifies held back for its end.
interface Kept {
  idles: Map<string, PhoneVerdict>;
  held: Map<string, EventPayloads['notify'][]>;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };
const judged = new Set(['ask', 'notify', 'session.state', 'turn.started', 'turn.ended']);

const ends = (event: KnownEvent): boolean =>
  event.type === 'turn.ended' ||
  (event.type === 'session.state' && event.payload.state === 'ended');

const isIdle = (event: KnownEvent): boolean =>
  event.type === 'session.state' && event.payload.state === 'idle';

const taken = (k: Kept, session: string): PhoneVerdict => {
  const verdict = k.idles.get(session) ?? flat;
  k.idles.delete(session);
  return verdict;
};

// A new turn, or a state other than idle (a crash, a restart): nothing kept from before applies.
const reset = (k: Kept, event: KnownEvent): void => {
  if (event.type !== 'turn.started' && (event.type !== 'session.state' || isIdle(event))) return;
  k.idles.delete(event.session);
  k.held.delete(event.session);
};

const marshal = (o: PhoneOptions, k: Kept, tree: TreeIndex, event: KnownEvent): PhoneVerdict => {
  const { session } = event;
  if (isIdle(event)) return taken(k, session);
  const turn = o.peek(session);
  if (event.type === 'notify') {
    const verdict = marshalPhone.notify(o, session, event.payload, turn);
    if (verdict.kind === 'mute' && turn?.sources.includes('wake') === true) {
      k.held.set(session, [...(k.held.get(session) ?? []), event.payload]);
    }
    return verdict;
  }
  if (!ends(event) || turn === null) return flat;
  if (event.type === 'turn.ended') k.idles.set(session, marshalPhone.idle(turn.sources));
  return marshalPhone.ended(o, tree, session, turn, k.held.get(session) ?? []);
};

const unrouted = (o: PhoneOptions, k: Kept, tree: TreeIndex, event: KnownEvent): PhoneVerdict => {
  const { session } = event;
  if (isIdle(event)) return taken(k, session);
  const turn = o.peek(session);
  if (turn === null || turn.sources.includes('operator')) return flat;
  if (routePlan.plan(tree, session, turn.sources, o.covers).targets.length === 0) return flat;
  if (event.type === 'turn.ended') k.idles.set(session, mute);
  return mute;
};

export const phoneRule = (o: PhoneOptions): PhoneRule => {
  const k: Kept = { idles: new Map(), held: new Map() };
  const judge = (event: KnownEvent): PhoneVerdict => {
    if (event.type === 'turn.started') return flat;
    const tree = o.tree();
    if (routePlan.nearestLive(tree, event.session) !== null) return mute;
    if (event.parent !== undefined) return flat;
    const top = relayMarks.top(tree, event.session);
    return top ? marshal(o, k, tree, event) : unrouted(o, k, tree, event);
  };
  return (event) => {
    if (!judged.has(event.type)) return flat;
    const verdict = judge(event);
    reset(k, event);
    return verdict;
  };
};
