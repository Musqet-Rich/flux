import type { ReactElement } from 'react';

// What a removal leaves to be done if the member was lost or stolen (3-security, 3.3). No box can say
// what that one did, so it is the same list each time.
export const AfterLoss = (): ReactElement => (
  <div className="after">
    <p>
      <b>What is left for you to do</b>
    </p>
    <ul>
      <li>
        It could run code on your boxes. That may still run there, and may have copied keys. If you
        do not trust a box any more, remove it and add it again.
      </li>
      <li>Look through your settings and sessions for changes that are not yours.</li>
      <li>If it was a box: sign it out of each agent account, and remove its Git keys.</li>
      <li>Change passwords and keys that were written in a chat.</li>
    </ul>
  </div>
);
