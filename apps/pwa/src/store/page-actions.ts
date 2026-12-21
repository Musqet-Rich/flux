import type { ManualActions } from './manual-actions.ts';
import { manualActions } from './manual-actions.ts';
import type { SpendActions } from './spend-actions.ts';
import { spendActions } from './spend-actions.ts';
import type { StoreInternals } from './store-state.ts';

// The calls of the box's own pages, off any session: Spend (ADR 0063 § 11) and Help (§ 10). One
// module, so the store takes them as one dependency.

export interface PageActions extends SpendActions, ManualActions {}

export const pageActions = (i: StoreInternals): PageActions => ({
  ...spendActions(i),
  ...manualActions(i),
});
