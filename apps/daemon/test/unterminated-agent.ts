#!/usr/bin/env node
// A stand-in agent whose last line has no newline after it: it writes `{"last":true}` when its
// stdin ends, then leaves. A reader that hands on only LF-terminated lines never sees it.
// Flags are accepted and ignored.
process.stdin.resume();
process.stdin.on('end', () => {
  process.stdout.write('{"last":true}');
});
