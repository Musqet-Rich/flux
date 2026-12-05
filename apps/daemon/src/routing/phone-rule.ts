import type { KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { MarshalOptions } from './marshal-phone.ts';
import { marshalPhone } from './marshal-phone.ts';
import type { OpenTurn, PhoneRule, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import { routePlan } from './route-plan.ts';

// The notifier's rule for a routed box (ADR 0042 §§ 13, 22), read only while routing is on
// (create-router.ts). A session with a live `chain` ancestor never pushes, rings or stamps itself:
// its notifies and asks reach the phone only through its manager, or § 10's escalation. The field
// marshal and an orphan follow their own rules (marshal-phone.ts). Every other session is flat.
// Judged before the router reads the event, so a turn's end still sees the turn open (`peek`).

export interface PhoneOptions extends MarshalOptions {
  tree: () => TreeIndex;
  peek: (session: string) => OpenTurn | null;
}

const flat: PhoneVerdict = { kind: 'flat' };
const judged = new Set(['ask', 'notify', 'session.state', 'turn.ended']);

const ends = (event: KnownEvent): boolean =>
  event.type === 'turn.ended' ||
  (event.type === 'session.state' && event.payload.state === 'ended');

export const phoneRule = (o: PhoneOptions): PhoneRule => {
  // What a top manager's `turn.ended` leaves for the idle after it, whose turn is gone by then.
  const idles = new Map<string, PhoneVerdict>();
  const marshal = (tree: TreeIndex, event: KnownEvent): PhoneVerdict => {
    const { session } = event;
    if (event.type === 'notify') {
      return marshalPhone.notify(o, session, event.payload, o.peek(session));
    }
    if (event.type === 'session.state' && event.payload.state === 'idle') {
      const verdict = idles.get(session) ?? flat;
      idles.delete(session);
      return verdict;
    }
    const turn = o.peek(session);
    if (!ends(event) || turn === null) return flat;
    if (event.type === 'turn.ended') idles.set(session, marshalPhone.idle(turn.sources));
    return marshalPhone.ended(o, tree, session, turn);
  };
  return (event) => {
    if (!judged.has(event.type)) return flat;
    const tree = o.tree();
    if (routePlan.nearestLive(tree, event.session) !== null) return { kind: 'mute' };
    if (event.parent !== undefined || !relayMarks.top(tree, event.session)) return flat;
    return marshal(tree, event);
  };
};
