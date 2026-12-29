export const lineNumbers = {
  // How long a second box is waited for (2-messages-versions, 3.1).
  mostWait: 5000,
  // From the call to a box until both lists are exchanged. If no box gets that far, the next line
  // gives each twice the time, up to so much: a very long list on a slow line has to come through.
  mostUntilUp: 20_000,
  mostUntilUpAtAll: 300_000,
  // So many boxes may use up that time on one line. Then the next line asks the others first.
  mostLate: 3,
  // Of the boxes in dispute: so many at one time, those known longest first, and so many on one line. A
  // box that lies can name any number, and the relay lets one address in 30 times a minute. That is
  // enough for one line, and not for several in a minute: see `#isRefused` in `other-boxes.ts`.
  mostAtOnce: 8,
  mostInDispute: 24,
};
