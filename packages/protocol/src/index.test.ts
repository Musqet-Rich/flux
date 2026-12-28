import { expect, test } from 'vitest';

import * as protocol from './index.ts';

test('exports exactly the public names', () => {
  expect(Object.keys(protocol).toSorted()).toEqual(['protocolVersion']);
});
