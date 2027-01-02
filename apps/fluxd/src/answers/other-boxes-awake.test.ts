import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { person } from '../../test/people.ts';

test('an app is told which boxes are awake, when asked and whenever that changes', async () => {
  const { box, greeted, others } = await answersWorld();
  const [full, limited] = [await person(), await person()];
  await box.members.add({ key: full.key, type: 'full', name: undefined });
  await box.members.add({ key: limited.key, type: 'limited', name: undefined });
  const app = greeted();
  const known = { version: '3.1.0', features: ['boxes'] };
  others.say(full.id, { awake: true, last: 5, ...known });
  // That it was heard again is no news.
  others.say(full.id, { awake: true, last: 6, ...known });
  expect(app.live('boxes')).toEqual([{ box: full.id, awake: true, last: 5, ...known }]);
  others.say(full.id, { awake: false, last: 6, ...known });
  expect(app.live('boxes').at(-1)).toMatchObject({ awake: false, last: 6 });
  const [values] = app.parts('values.list', {});
  expect(values?.boxes).toEqual([
    { box: box.id, awake: true, last: 1_000_000 },
    { box: full.id, awake: false, last: 6, ...known },
    { box: limited.id, awake: false },
  ]);
  // What a box that is no member says of itself goes to nobody.
  box.members.remove(full.id);
  others.say(full.id, { awake: true });
  expect(app.live('boxes')).toHaveLength(2);
});
