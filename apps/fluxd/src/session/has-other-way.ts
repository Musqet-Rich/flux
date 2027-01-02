// Whether the work of this box can go on although the account that is to pay cannot be used. The one
// place that is asked. It never can before Flux changes to another account by itself (5-accounts, 3.3).
//
// What that change has to bring along:
// 1. This has to know the box, its accounts and the time.
// 2. `push/account-notice.ts` asks whether the account that is to pay works again. Once the work goes on
//    with another one, it has to ask that of the one in use, or nobody hears that this one is out too.
// 3. With more than one out, the notice has to say the time of the one that is back first.
export const hasOtherWay = (): boolean => false;
