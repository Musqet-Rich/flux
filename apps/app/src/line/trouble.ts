// Why there is no line, if it is more than a box or a network that is away. For the screen.
// - `none`: nothing is known to be wrong.
// - `removed`: this app is not in the network any more. Nothing is tried again.
// - `refused`: a box was told by somebody that this app was removed, and nobody it believes. The
//   operator settles it at the box `see` (3-security, 2.4).
// - `other_version`: this app and the box are too far apart, and one has to be updated. The relay
//   can make this up, so it is still tried again.
// - `no_box`: every box is named as removed by another, and none can be believed before the operator
//   has been asked.
export type Trouble =
  | { state: 'none' | 'removed' | 'other_version' | 'no_box' }
  | { state: 'refused'; see: string };
