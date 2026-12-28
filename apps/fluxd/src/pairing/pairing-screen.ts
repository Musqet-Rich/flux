import type { MemberType, PairingEnd } from '@flux/protocol';

// What the operator is asked. The answer is for this question, and so for one key on one
// connection. It never changes: another newcomer is another question.
export interface Question {
  // Of the question, at random. What answers it, also over a wire: the same member may ask again on
  // another connection, with other digits.
  id: string;
  // The id of who asks.
  member: string;
  // The same six as on the screen of the newcomer, or it is somebody else.
  digits: string;
  // Fit to be shown. A label only, that may say anything: never show it close to the digits.
  name: string | undefined;
  // What it becomes.
  type: MemberType;
  // To be told first, if it does not say that it is what the link was made for: what it says it is,
  // or that it says nothing (3-security, 3.1). Only the digits show who it is.
  warning?: 'says_app' | 'says_box' | 'says_nothing';
}

// Why nobody was let in. Always the first reason. The operator is told, and nobody else.
export type WhyEnded =
  | Exclude<PairingEnd, 'used'>
  | 'newcomer_left'
  | 'refused'
  | 'cancelled'
  | 'removed'
  | 'in_dispute'
  | 'other_type'
  | 'not_stored';

export type Outcome = { type: 'joined'; id: string } | { type: 'ended'; why: WhyEnded };

// The screen or terminal that opened the pairing. When it goes away, whoever stands for it cancels:
// a newcomer may wait for ever, and nobody else can open a pairing meanwhile.
export interface PairingScreen {
  ask: (question: Question) => void;
  // Last, and once.
  over: (outcome: Outcome) => void;
}
