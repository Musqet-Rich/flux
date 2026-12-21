import { expect, test } from 'vitest';

import { reportTool } from '../report-tool.ts';
import { gateVerdict } from './gate-verdict.ts';

// What passes the report gate (ADR 0063 § 4.1): any report at all.

test('a turn with no report is blocked with the one fixed message', () => {
  expect(gateVerdict({ reports: 0 }).block).toMatch(/^Before you stop: report to your manager/u);
});

test('one report or more passes', () => {
  expect(gateVerdict({ reports: 1 })).toEqual({});
  expect(gateVerdict({ reports: 3 })).toEqual({});
});

test('until the wake rules read reports, the message asks for flux_notify as flux_report does', () => {
  const block = String(gateVerdict({ reports: 0 }).block);
  expect(block).toContain('flux_report');
  expect(block).toContain('flux_notify');
  expect(reportTool.definition.description).toContain('keep ending your turn with flux_notify');
});
