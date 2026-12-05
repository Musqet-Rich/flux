import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { QuerySlot } from '../src/pr-poller-query.ts';
import { prPollerQuery } from '../src/pr-poller-query.ts';
import { prPollerRef } from '../src/pr-poller-ref.ts';

// One answer captured by fixtures/github/capture.ts: GitHub's body, the query that was sent, and
// the query slots the poller's builder makes today for the same PRs, so a test reads the answer
// exactly as the poller would.

export interface GitHubFixture {
  body: string;
  capturedQuery: string;
  queries: string[];
  slots: QuerySlot[];
}

const dir = join(import.meta.dirname, 'fixtures/github');

export const githubFixture = (name: string): GitHubFixture => {
  const meta: unknown = JSON.parse(readFileSync(join(dir, `${name}.meta.json`), 'utf8'));
  const { refs, query } = meta as { refs: string[]; query: string };
  const batches = prPollerQuery(
    refs.flatMap((text) => {
      const [repo = '', number = ''] = text.split('#');
      const ref = prPollerRef.parse(repo, Number(number));
      return ref === null ? [] : [ref];
    }),
  );
  return {
    body: readFileSync(join(dir, `${name}.json`), 'utf8'),
    capturedQuery: query,
    queries: batches.map((batch) => batch.query),
    slots: batches.flatMap((batch) => batch.slots),
  };
};
