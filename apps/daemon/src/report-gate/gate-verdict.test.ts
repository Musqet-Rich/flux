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

test('the message asks for flux_report alone, as its description says a report wakes', () => {
  const block = String(gateVerdict({ reports: 0 }).block);
  expect(block).toContain('flux_report');
  expect(block).not.toContain('flux_notify');
  expect(reportTool.definition.description).toContain('wakes your manager');
  expect(reportTool.definition.description).not.toContain('flux_notify');
});
