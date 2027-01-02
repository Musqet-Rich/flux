import { expect, test } from 'vitest';

import { managerHere } from './manager-here.ts';

test('root has no service, whichever system this is', () => {
  const programs = { systemctl: '/none/systemctl', loginctl: '/none/loginctl' };
  expect(() => managerHere(0, () => programs)).toThrow(
    'the service is yours and not of root. Type it without sudo.',
  );
});
