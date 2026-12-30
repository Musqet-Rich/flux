import { expect, test } from 'vitest';

import { unknownKinds } from './unknown-kinds.ts';

test('a program that makes up kinds can fill neither the log nor a line of it', () => {
  const logged: string[] = [];
  const unknown = unknownKinds((text) => {
    logged.push(text);
  });
  unknown('x'.repeat(1000));
  expect(logged).toEqual([`a message of a kind not known: ${'x'.repeat(60)}`]);
  for (let at = 0; at < 200; at += 1) unknown(`kind-${at}`);
  expect(logged).toHaveLength(100);
});
