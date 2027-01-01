import { contrast } from './contrast.ts';

// The icons in the page that are hard to see, each in one line: with less than 3 to 1 between their
// colour and what is behind them, filled with nothing or with what can be seen through, or made of points
// smaller than two pixels.
export const faintIcons = `(() => {
  const between = ${contrast};
  const numbers = (colour) => colour.match(/[\\d.]+/g).map(Number);
  // Plain and not to be seen through.
  const isWhole = (colour) => /^rgb\\(/.test(colour);
  const behind = (one) => {
    const colour = one === null ? 'rgb(255, 255, 255)' : getComputedStyle(one).backgroundColor;
    return isWhole(colour) ? colour : behind(one.parentElement);
  };
  // How much of it is seen, by it and all that it stands in.
  const share = (one) => one === null ? 1 : Number(getComputedStyle(one).opacity) * share(one.parentElement);
  const isOff = (one) => one.closest(':disabled, [aria-disabled="true"]') !== null;
  const icons = [...document.querySelectorAll('svg.icon')].filter((one) => one.checkVisibility() && !isOff(one));
  return icons.flatMap((one) => {
    const { fill } = getComputedStyle(one);
    const name = one.classList[1] + ' on ' + (one.closest('button, a')?.ariaLabel ?? one.parentElement.className);
    if (!isWhole(fill)) return ['not one whole colour, ' + fill + ': ' + name];
    const back = behind(one);
    const seen = share(one);
    const contrast = between(String(numbers(fill).map((part, at) => part * seen + numbers(back)[at] * (1 - seen))), back);
    // All of its points stand in one line, so that is as high as one of them.
    const point = one.firstChild.getBBox().height * one.getBoundingClientRect().width / one.viewBox.baseVal.width;
    return [
      ...(contrast < 3 ? ['faint, ' + contrast.toFixed(1) + ' to 1: ' + name] : []),
      ...(one.matches('.icon-dots') && point < 2 ? ['points of ' + point.toFixed(1) + ' pixels: ' + name] : []),
    ];
  });
})()`;
