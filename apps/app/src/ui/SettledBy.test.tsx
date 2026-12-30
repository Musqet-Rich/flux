// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { DetailsPage } from '../../test/details-page.ts';
import { detailsPage } from '../../test/details-page.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

// With what is said of the session itself unfolded, and with a Director.
const atDetails = (): DetailsPage => {
  const one = detailsPage({}, { isRoomy: true });
  one.box(() => {
    one.parts.panel.change({ folds: ['Session'] });
    one.seam.line.entries(madeValue(20, 'setting', { name: 'director', value: idOf('boss') }));
  });
  return one;
};
const lists = ({ box, seam }: DetailsPage, ...rows: SessionRow[]): void => {
  box(() => {
    for (const row of rows) seam.line.live('session', row);
  });
};

test('the details say who settled one of a team, and who brought it back', () => {
  const one = atDetails();
  const lead = madeRow('lead', { reportsTo: 'director' });
  lists(one, madeRow('boss'), lead);
  const settledBy = (by: string | null, place: 'settled' | 'normal' = 'settled'): void => {
    one.goesOn({}, { reportsTo: idOf('lead'), place: { place, turn: 'turn-1', at: 1, by } });
  };
  settledBy(idOf('lead'));
  expect(one.text()).toContain('Settled by“lead”');
  settledBy(null);
  expect(one.text()).toContain('Settled byYou');
  settledBy(idOf('lead'), 'normal');
  expect(one.text()).toContain('Brought back by“lead”');
  settledBy(null, 'normal');
  expect(one.text()).not.toContain('Brought back');
  lists(one, { ...lead, place: { place: 'settled', turn: 'turn-1', at: 1 } });
  expect(one.text()).toContain('Reports tolead (settled)');
});
