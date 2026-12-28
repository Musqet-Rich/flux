// The format of the release candidates of 3.0, in the `hello` of both ends. If the two differ they
// refuse each other, as before 3.0.0 anything may still change (2-messages-versions, 3.5). Raise it
// with a change that an older candidate would misread; the raised one starts with an empty log.
// The last candidates must not raise it. From 3.0.0 on nobody sends it, and this goes away.
export const rcFormat = 1;
