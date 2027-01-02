import type { Frame } from '@flux/protocol';

// The line of a member that is served, once both lists of members are exchanged.
export interface MemberLine {
  id: string;
  type: 'app' | 'full';
  // Who called.
  by: 'us' | 'them';
  // Seconds since it was heard.
  silent: () => number;
  // Nothing more goes out once the member is not served any more, or the line is gone.
  //
  // A frame has at most `longestMessage` bytes as JSON, and whoever has more to say splits it. A
  // longer one is not sent and throws a `MessageTooLongError`, which is for the caller to catch: the
  // line goes on, but what `Answering.frame` lets out ends it.
  //
  // `left` is called once, when the frame does not wait here any more. Never if the line ends before.
  send: (frame: Frame, left?: () => void) => void;
  close: () => void;
}

// Whoever answers a member.
export interface Answering {
  // What it throws ends the line, and the operator hears that something went wrong.
  frame: (frame: Frame) => void;
  // The line is gone, whoever ended it. Last, and once.
  gone: () => void;
}

export type Serve = (line: MemberLine) => Answering;
