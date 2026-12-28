// Words that say what a header is for, and none of them a sign-in.
const plain = new Set(
  (
    'accept agent anthropic app application beta center charset client content correlation cost ' +
    'department encoding env environment feature id language length name parent project region ' +
    'request source state tag tags team trace traceparent tracestate type user-agent version x'
  ).split(' '),
);

const isPlain = (header: string): boolean =>
  plain.has(header) || header.split('-').every((word) => plain.has(word));

// Whether extra headers carry a sign-in, and so decide who pays. Judged by their names alone, one
// header a line. In doubt, yes: a question too many costs less than an account nobody sees.
export const carriesSignIn = (headers: string): boolean =>
  headers
    .split('\n')
    .filter((line) => line.trim() !== '')
    .some((line) => !isPlain((/^\s*([\w-]+)\s*:/u.exec(line)?.[1] ?? 'unreadable').toLowerCase()));
