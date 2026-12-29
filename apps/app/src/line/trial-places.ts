// The place where a browser is tried. The name of each try in it begins with its time.
const name = 'flux.trial';

// A try takes a moment. One this old belongs to a page that was closed in the middle of it.
const mostTime = 60_000;
const isLeft = (place: IDBValidKey): boolean =>
  typeof place !== 'string' || !(Math.abs(Date.now() - Number(place.split(' ')[0])) < mostTime);

// What closed pages have left. One that another tab is at now stays.
const clearLeft = (places: readonly IDBValidKey[], kept: IDBObjectStore): void => {
  for (const one of places.filter((each) => isLeft(each))) kept.delete(one);
};

export const trialPlaces: { name: typeof name; clearLeft: typeof clearLeft } = { name, clearLeft };
