import { list } from '../agent/list.ts';
import { record } from '../agent/record.ts';
import { cutText } from '../cut-text.ts';

export interface SeenTest {
  // Somebody else's words.
  readonly name: string;
  readonly how: 'running' | 'passed' | 'failed' | 'skipped';
}

const running = new Set<unknown>(['PENDING', 'EXPECTED']);
const passed = new Set<unknown>(['SUCCESS', 'NEUTRAL']);

const howOf = ({
  status,
  conclusion,
  state,
}: Readonly<Record<string, unknown>>): SeenTest['how'] => {
  // One of GitHub's own runs has a conclusion once it is completed. Any other has only a state.
  const isUnderWay = typeof status === 'string' && status !== 'COMPLETED';
  const said = conclusion ?? state;
  if (isUnderWay || typeof said !== 'string' || running.has(said)) return 'running';
  if (said === 'SKIPPED') return 'skipped';
  return passed.has(said) ? 'passed' : 'failed';
};

const nameOf = ({ name, context }: Readonly<Record<string, unknown>>): string => {
  const said = [name, context].find((one) => typeof one === 'string' && one !== '');
  return typeof said === 'string' ? cutText(said, 300) : 'one without a name';
};

// What tests the last commit of a pull request, one by one. `hasMore`: GitHub has more of them than it
// was asked for.
export const seenTests = (contexts: unknown): { tests: SeenTest[]; hasMore: boolean } => {
  const { nodes, totalCount } = record(contexts);
  const tests = list(nodes)
    .map((one) => record(one))
    .map((one) => ({ name: nameOf(one), how: howOf(one) }));
  return { tests, hasMore: typeof totalCount === 'number' && totalCount > tests.length };
};
