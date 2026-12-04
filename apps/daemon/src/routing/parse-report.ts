import { reportKey } from './report-key.ts';

// A routed child's report (ADR 0042 § 6): a `flux_notify` summary written as
// `status: … / needs: … / next: …`. The daemon reads `needs:` from the summary only, so this is
// the one place that decides what a child asked for. Keys may come in any order and any case,
// separated by ` / ` or line breaks; a key counts only at the start of the summary or right after
// a `/` or a line break, so `a / b` or `see needs: below` inside a value stays part of it.
//
// Anything else is unparseable and returns null, which § 6 routes as waking: when unsure, wake.
// That covers a missing or repeated key, an empty value, and text before the first key.

export interface Report {
  status: string;
  needs: string;
  next: string;
  // `needs:` is exactly `none` (any case, nothing else), the only value that asks for nothing.
  needsNone: boolean;
}

type Field = 'status' | 'needs' | 'next';

const keyPattern = new RegExp(reportKey, 'giu');

const isField = (v: string): v is Field => v === 'status' || v === 'needs' || v === 'next';

export const parseReport = (summary: string): Report | null => {
  const text = summary.replaceAll('\r\n', '\n').trim();
  const found = [...text.matchAll(keyPattern)];
  const first = found[0];
  if (first === undefined || first.index !== 0) return null;
  const values = new Map<Field, string>();
  for (const [i, match] of found.entries()) {
    const key = (match[2] ?? '').toLowerCase();
    if (!isField(key) || values.has(key)) return null;
    const start = match.index + match[0].length;
    const end = found[i + 1]?.index ?? text.length;
    // A value ends where the next key's separator begins.
    const value = text.slice(start, end).trim();
    if (value === '') return null;
    values.set(key, value);
  }
  const status = values.get('status');
  const needs = values.get('needs');
  const next = values.get('next');
  if (status === undefined || needs === undefined || next === undefined) return null;
  return { status, needs, next, needsNone: needs.toLowerCase() === 'none' };
};
