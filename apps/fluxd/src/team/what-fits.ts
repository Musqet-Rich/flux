// About what `flux_read` answers with, so that a wake never takes a large part of a context. A report that
// is longer by itself, as another version may write one, goes alone, or nothing would ever come again.
const room = 40_000;
const mostOthers = 20;
const mostOrders = 20;

export interface Fitting<R, O> {
  // The oldest first.
  readonly orders: readonly O[];
  readonly reports: readonly R[];
  readonly needsSomebody: (report: R) => boolean;
  readonly isCause: (report: R) => boolean;
  readonly orderText: (order: O) => string;
  readonly reportText: (report: R) => string;
}

export interface Fits<R, O> {
  readonly orders: readonly { readonly of: O; readonly text: string }[];
  readonly reports: readonly { readonly of: R; readonly text: string }[];
  // What waits for the next one.
  readonly more: { readonly orders: number; readonly reports: number };
}

// What goes into one wake: the orders that came to nothing, then the reports that need somebody, then 20
// of the others (6-director, 3.3): the causes before those that only inform, or a manager could be woken
// without what it is woken for. None is cut and none is passed over: the first that does not fit, and
// all behind it, wait for the next wake.
export const whatFits = <R, O>(all: Fitting<R, O>): Fits<R, O> => {
  let left = room;
  const take = <T>(from: readonly T[], textOf: (one: T) => string): { of: T; text: string }[] => {
    const taken = [];
    for (const one of from) {
      const text = textOf(one);
      if (text.length > left && left < room) {
        left = 0;
        break;
      }
      left -= text.length;
      taken.push({ of: one, text });
    }
    return taken;
  };
  const orders = take(all.orders.slice(0, mostOrders), all.orderText);
  const kindOf = (one: R): 'first' | 'causes' | 'informs' => {
    if (all.needsSomebody(one)) return 'first';
    return all.isCause(one) ? 'causes' : 'informs';
  };
  const { first = [], causes = [], informs = [] } = Object.groupBy(all.reports, kindOf);
  const reports = [
    ...take(first, all.reportText),
    ...take([...causes, ...informs].slice(0, mostOthers), all.reportText),
  ];
  const more = {
    orders: all.orders.length - orders.length,
    reports: all.reports.length - reports.length,
  };
  return { orders, reports, more };
};
