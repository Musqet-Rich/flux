import type { MemberType, PairingEnd } from '@flux/protocol';

// What the operator is asked. The answer is for this question, and so for one key on one
// connection. It never changes: another newcomer is another question.
export interface Question {
  id: string;
  // The same six as on the screen of the newcomer, or it is somebody else.
  digits: string;
  // Fit to be shown. A label only.
  name: string | undefined;
  // What it becomes.
  type: MemberType;
  // It says that it is something else than the link was made for: warn first.
  isOdd: boolean;
}

// Why nobody was let in. Always the first reason. The operator is told, and nobody else.
export type WhyEnded =
  | Exclude<PairingEnd, 'used'>
  | 'newcomer_left'
  | 'refused'
  | 'cancelled'
  | 'removed'
  | 'other_type'
  | 'not_stored';

export type Outcome = { type: 'joined'; id: string } | { type: 'ended'; why: WhyEnded };

// The screen or terminal that opened the pairing.
export interface PairingScreen {
  ask: (question: Question) => void;
  // Last, and once.
  over: (outcome: Outcome) => void;
}
