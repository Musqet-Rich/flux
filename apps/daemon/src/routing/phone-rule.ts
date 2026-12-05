import type { EventPayloads, KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { Held, MarshalOptions } from './marshal-phone.ts';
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
// `turn.ended`, whose turn is gone by then; a wake turn's notifies held back for its end; whether
// the operator has joined that wake turn, which judges the held ones at once; and whether a
// question was pushed since the operator's last write reached the session (§ 19's repeat).
interface Kept {
  idles: Map<string, PhoneVerdict>;
  held: Map<string, Held[]>;
  joined: Set<string>;
  asked: Set<string>;
}

// The rule; `forget`: a session's kept state goes (its agent closed, routing switched), so
// nothing kept while the rule saw only part of a turn is read later; `reached`: the operator's
// write or answer reached the session, so its next question is no repeat (route-parts.ts).
export interface PhoneJudge {
  judge: PhoneRule;
  forget: (session: string) => void;
  reached: (session: string) => void;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };
const judged = new Set(['ask', 'notify', 'session.state', 'turn.started', 'turn.ended']);

const ends = (event: KnownEvent): boolean =>
  event.type === 'turn.ended' ||
  (event.type === 'session.state' && event.payload.state === 'ended');

const isIdle = (event: KnownEvent): boolean =>
  event.type === 'session.state' && event.payload.state === 'idle';

// What a turn's end reads: the notifies it held, and whether a question was asked since the
// operator's last write or answer.
const kept = (k: Kept, session: string) => ({
  held: k.held.get(session) ?? [],
  asked: k.asked.has(session),
});

const taken = (k: Kept, session: string): PhoneVerdict => {
  const verdict = k.idles.get(session) ?? flat;
  k.idles.delete(session);
  return verdict;
};

// A new turn, or a state other than idle (a crash, a restart): nothing kept from before applies.
const forget = (k: Kept, session: string): void => {
  k.idles.delete(session);
  k.held.delete(session);
  k.joined.delete(session);
  k.asked.delete(session);
};

// A new turn, or the process gone: nothing kept from before applies. A state the turn passes
// through (`waiting_user`, `running` again) keeps it.
const reset = (k: Kept, event: KnownEvent): void => {
  const gone = event.type === 'session.state' && event.payload.state === 'ended';
  if (event.type === 'turn.started' || gone) forget(k, event.session);
};

// A wake turn's first notify after the operator joined it carries the held ones
// (marshal-phone.ts `joined`) and spends them, so none is left stale for the end.
const join = (k: Kept, session: string, verdict: PhoneVerdict, n: EventPayloads['notify']) => {
  if (k.joined.has(session)) return verdict;
  const held = k.held.get(session) ?? [];
  k.joined.add(session);
  k.held.delete(session);
  return marshalPhone.joined(verdict, held, n);
};

// A notify of a top manager's turn. Muted on a wake turn, it is held for the turn's end, with
// whether it was a repeat then. A question it pushes makes later ones repeats.
const notified = (o: PhoneOptions, k: Kept, event: KnownEvent & { type: 'notify' }) => {
  const { session, payload } = event;
  const turn = o.peek(session);
  const asked = k.asked.has(session);
  const verdict = marshalPhone.notify(o, session, payload, turn, asked);
  const wake = turn?.sources.includes('wake') === true;
  if (wake && !turn.sources.includes('operator')) {
    const repeat = marshalPhone.heldRepeat(o, session, payload, asked);
    k.held.set(session, [...(k.held.get(session) ?? []), { n: payload, repeat }]);
    return verdict;
  }
  const out = wake ? join(k, session, verdict, payload) : verdict;
  if (marshalPhone.asks(out)) k.asked.add(session);
  return out;
};

const marshal = (o: PhoneOptions, k: Kept, tree: TreeIndex, event: KnownEvent): PhoneVerdict => {
  const { session } = event;
  if (isIdle(event)) return taken(k, session);
  if (event.type === 'notify') return notified(o, k, event);
  const turn = o.peek(session);
  // An ask is a question too (§ 19), and pushes at once, flat, on any turn: a later notify asking
  // again, held or not, is a repeat until the operator writes or answers.
  if (event.type === 'ask') {
    k.asked.add(session);
    return flat;
  }
  // A turn that starts with a wake turn still open (a nudge sequence carried on past its end):
  // that turn's stamp rides this frame, before the reset.
  if (event.type === 'turn.started' && turn !== null) {
    return marshalPhone.ended(o, tree, session, turn, kept(k, session));
  }
  if (!ends(event) || turn === null) return flat;
  if (event.type === 'turn.ended') k.idles.set(session, marshalPhone.idle(turn.sources));
  return marshalPhone.ended(o, tree, session, turn, kept(k, session));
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

export const phoneRule = (o: PhoneOptions): PhoneJudge => {
  const k: Kept = { idles: new Map(), held: new Map(), joined: new Set(), asked: new Set() };
  const judge = (event: KnownEvent): PhoneVerdict => {
    const tree = o.tree();
    if (routePlan.nearestLive(tree, event.session) !== null) return mute;
    if (event.parent !== undefined) return flat;
    const top = relayMarks.top(tree, event.session);
    return top ? marshal(o, k, tree, event) : unrouted(o, k, tree, event);
  };
  return {
    // Reset even when the judgement throws, so a fault never leaves a turn's state behind.
    judge: (event) => {
      if (!judged.has(event.type)) return flat;
      try {
        return judge(event);
      } finally {
        reset(k, event);
      }
    },
    forget: (session) => {
      forget(k, session);
    },
    reached: (session) => {
      k.asked.delete(session);
    },
  };
};
