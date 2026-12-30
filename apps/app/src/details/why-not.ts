import { AskError } from '../connection/ask-error.ts';
import type { WhyNot } from '../hooks/useReading.ts';

// Why a box did not give what it was asked for.
export const whyNot = (error: unknown): WhyNot =>
  error instanceof AskError
    ? { code: error.code, text: error.message }
    : { code: 'unknown', text: '' };
