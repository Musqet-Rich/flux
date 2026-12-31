// The icons in the page that are hard to see, each in one line: with less than 3 to 1 between their
// colour and what is behind them, or made of points smaller than two pixels.
export const faintIcons = `(() => {
  const numbers = (colour) => colour.match(/[\\d.]+/g).map(Number);
  const light = (colour) => {
    const [r, g, b] = numbers(colour).map((one) => one / 255).map((one) => (one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // Plain and not to be seen through.
  const isWhole = (colour) => /^rgb\\(/.test(colour);
  const behind = (one) => {
    const colour = one === null ? 'rgb(255, 255, 255)' : getComputedStyle(one).backgroundColor;
    return isWhole(colour) ? colour : behind(one.parentElement);
  };
  const between = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const isOff = (one) => one.closest(':disabled, [aria-disabled="true"]') !== null;
  const icons = [...document.querySelectorAll('svg.icon')].filter((one) => one.checkVisibility() && !isOff(one));
  return icons.flatMap((one) => {
    const { stroke, strokeWidth } = getComputedStyle(one);
    const name = one.classList[1] + ' on ' + (one.closest('button, a')?.ariaLabel ?? one.parentElement.className);
    const contrast = between(stroke, behind(one));
    const point = parseFloat(strokeWidth) * one.getBoundingClientRect().width / 24;
    return [
      ...(contrast < 3 ? ['faint, ' + contrast.toFixed(1) + ' to 1: ' + name] : []),
      ...(one.matches('.icon-dots') && point < 2 ? ['points of ' + point.toFixed(1) + ' pixels: ' + name] : []),
    ];
  });
})()`;
