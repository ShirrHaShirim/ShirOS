/* Reveal scrollbars during scrolling without changing the pane's geometry. */
(() => {
  'use strict';
  const timers = new WeakMap();
  const idleDelay = 600;
  document.addEventListener('scroll', event => {
    const node = event.target === document ? document.documentElement : event.target;
    if (!(node instanceof Element)) return;
    node.classList.add('shiros-scroll-active');
    clearTimeout(timers.get(node));
    timers.set(node, setTimeout(() => {
      node.classList.remove('shiros-scroll-active');
      timers.delete(node);
    }, idleDelay));
  }, {capture: true, passive: true});
})();
