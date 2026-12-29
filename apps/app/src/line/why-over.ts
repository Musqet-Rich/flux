// Why a connection to a box has ended.
// - `unreachable`: there is no connection to the relay. Another box would not be reached either.
// - `away`: the box is not at the relay. `left`: it was, when it was called.
// - `lost`: anything else that ends a connection, such as silence or a frame that did not open.
// - `other_version`: the box or the relay is of another major version, or somebody in between says so.
// - `not_paired`: the box said no to a newcomer.
// - `removed`, `refused`: said by the box itself, inside the encrypted channel.
export type WhyOver =
  | { why: 'unreachable' | 'away' | 'left' | 'lost' | 'other_version' | 'removed' | 'not_paired' }
  | { why: 'refused'; see: string };
