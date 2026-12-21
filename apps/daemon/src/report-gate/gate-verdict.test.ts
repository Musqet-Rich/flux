import { expect, test } from 'vitest';

import { gateVerdict } from './gate-verdict.ts';

// What passes the report gate (ADR 0063 § 4.1): any report at all.

test('a turn with no report is blocked with the one fixed message', () => {
  expect(gateVerdict({ reports: 0 }).block).toMatch(/^Before you stop: call flux_report/u);
});

test('one report or more passes', () => {
  expect(gateVerdict({ reports: 1 })).toEqual({});
  expect(gateVerdict({ reports: 3 })).toEqual({});
});
