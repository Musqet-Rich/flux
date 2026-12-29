export const lineNumbers = {
  // How long a second box is waited for (2-messages-versions, 3.1).
  mostWait: 5000,
  // Of the boxes in dispute: so many at one time, those known longest first, and so many on one line. A
  // box that lies can name any number, and the relay lets one address in 30 times a minute. That is
  // enough for one line, and not for several in a minute: see `#isRefused` in `relay-line.ts`.
  mostAtOnce: 8,
  mostInDispute: 24,
};
