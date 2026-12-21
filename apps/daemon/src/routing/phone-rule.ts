import type { KnownEvent } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { DirectorOptions } from './director-phone.ts';
import { directorPhone } from './director-phone.ts';
import type { OpenTurn, PhoneRule, PhoneVerdict } from './phone-verdict.ts';
import { relayMarks } from './relay-marks.ts';
import { routePlan } from './route-plan.ts';

// The notifier's rule for a routed box (ADR 0042 §§ 5, 13, 22), read only while routing is on
// (create-router.ts). Only a top-level session pages (ADR 0063 § 8): one with a live `chain`
// ancestor never pushes, rings or stamps itself; its needs go up to its manager. The top manager
// and an orphan follow their own rules (director-phone.ts). A session outside the tree is
// flat, except a turn a live `chain` manager sent it without the operator in it: its outcome goes
// to that manager's inbox (§ 5), so it is not pushed too. Judged before the router reads the
// event, so a turn's end still sees the turn open (`peek`).

export interface PhoneOptions extends DirectorOptions {
  tree: () => TreeIndex;
  covers: (manager: string, session: string) => boolean;
  peek: (session: string) => OpenTurn | null;
}

// Per session, what a turn leaves for a later frame: the verdict for the idle after its
// `turn.ended`, whose turn is gone by then.
interface Kept {
  idles: Map<string, PhoneVerdict>;
}

// The rule; `forget`: a session's kept state goes (its agent closed, routing switched), so
// nothing kept while the rule saw only part of a turn is read later; `routedChild`: whether the
// session has a live `chain` ancestor, so never pushes itself, not even when its agent asks
// (ADR 0061: its manager decides).
export interface PhoneJudge {
  judge: PhoneRule;
  forget: (session: string) => void;
  routedChild: (session: string) => boolean;
}

const flat: PhoneVerdict = { kind: 'flat' };
const mute: PhoneVerdict = { kind: 'mute' };
const child: PhoneVerdict = { kind: 'mute', child: true };
const judged = new Set(['session.state', 'turn.started', 'turn.ended']);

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
const forget = (k: Kept, session: string): void => {
  k.idles.delete(session);
};

// A new turn, or the process gone: nothing kept from before applies. A state the turn passes
// through (`waiting_user`, `running` again) keeps it.
const reset = (k: Kept, event: KnownEvent): void => {
  const gone = event.type === 'session.state' && event.payload.state === 'ended';
  if (event.type === 'turn.started' || gone) forget(k, event.session);
};

const director = (o: PhoneOptions, k: Kept, tree: TreeIndex, event: KnownEvent): PhoneVerdict => {
  const { session } = event;
  if (isIdle(event)) return taken(k, session);
  const turn = o.peek(session);
  // A turn that starts with a wake turn still open (a nudge sequence carried on past its end):
  // that turn's stamp rides this frame, before the reset.
  if (event.type === 'turn.started' && turn !== null) {
    return directorPhone.ended(o, tree, session, turn);
  }
  if (!ends(event) || turn === null) return flat;
  if (event.type === 'turn.ended') k.idles.set(session, directorPhone.idle(turn.sources));
  return directorPhone.ended(o, tree, session, turn);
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
  const k: Kept = { idles: new Map() };
  const judge = (event: KnownEvent): PhoneVerdict => {
    const tree = o.tree();
    if (routePlan.nearestLive(tree, event.session) !== null) return child;
    if (event.parent !== undefined) return flat;
    const top = relayMarks.top(tree, event.session);
    return top ? director(o, k, tree, event) : unrouted(o, k, tree, event);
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
    routedChild: (session) => routePlan.nearestLive(o.tree(), session) !== null,
  };
};
