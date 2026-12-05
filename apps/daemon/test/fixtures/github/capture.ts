// Captures one real `gh api graphql` answer to the PR poller's batched query (ADR 0045), so the
// parser is tested against GitHub's own shape (engineering.md § Testing: fixtures, never
// hand-edited). The query is built by the daemon's own builder for the PRs named, then the
// answer goes through the mechanical scrub (../../scrub-fixtures.ts), part of capturing.
// Usage: node capture.ts <outFile.json> <owner/name#number> ...
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { prPollerQuery } from '../../../src/pr-poller-query.ts';
import { prPollerRef } from '../../../src/pr-poller-ref.ts';

const [outFile = 'pr-batch.json', ...named] = process.argv.slice(2);
const metaFile = outFile.replace(/\.json$/u, '.meta.json');
const refs = named.flatMap((text) => {
  const [repo = '', number = ''] = text.split('#');
  const ref = prPollerRef.parse(repo, Number(number));
  return ref === null ? [] : [ref];
});
const [batch] = prPollerQuery(refs);
if (batch === undefined) {
  process.stderr.write('no pull requests named\n');
  process.exit(2);
}
// The exit status and stderr are kept beside the body: gh may print a body and still fail.
const run = spawnSync('gh', ['api', 'graphql', '--raw-field', `query=${batch.query}`], {
  encoding: 'utf8',
});
writeFileSync(outFile, run.stdout);
const meta = { refs: named, status: run.status, stderr: run.stderr, query: batch.query };
writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
const scrub = fileURLToPath(new URL('../../scrub-fixtures.ts', import.meta.url));
execFileSync('node', [scrub, outFile, metaFile], { stdio: 'inherit' });
