/* Continuous text reading: render nearby chunks and fetch the rest on scroll. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShirosTextScroll = api;
})(globalThis, function () {
  'use strict';
  function endOfChunk(text, start, size = 4000) {
    if (!Number.isInteger(size) || size < 2) throw new RangeError('Invalid chunk size');
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const newline = text.lastIndexOf('\n', end - 1);
      if (newline >= start + size / 2) end = newline + 1;
      const previous = text.charCodeAt(end - 1), next = text.charCodeAt(end);
      if (previous >= 0xD800 && previous <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--;
    }
    return end;
  }
  function mount(container, options) {
    let buffer = String(options.text || ''), offset = 0, nextOffset = options.nextOffset || 0;
    let more = !!options.hasMore, busy = false, disposed = false, failed = false;
    const scrollRoot = options.scrollRoot || container;
    const sentinel = document.createElement('div');
    sentinel.className = 'text-scroll-sentinel';
    sentinel.setAttribute('aria-hidden', 'true');
    container.classList.add('lazy-text');
    container.tabIndex = 0;
    container.append(sentinel);
    function finish() {
      sentinel.remove(); observer.disconnect();
      scrollRoot.removeEventListener('scroll', advance);
      container.dataset.complete = 'true'; options.onComplete?.();
    }
    function append() {
      const end = endOfChunk(buffer, offset);
      const chunk = document.createElement('div');
      chunk.className = 'text-chunk'; chunk.textContent = buffer.slice(offset, end);
      sentinel.before(chunk); offset = end;
      container.dataset.loadedChars = String(Number(container.dataset.loadedChars || 0) + chunk.textContent.length);
      if (offset === buffer.length && !more) { finish(); }
    }
    function nearby() {
      if (!container.isConnected || !container.getClientRects().length) return false;
      const box = scrollRoot.getBoundingClientRect(), end = sentinel.getBoundingClientRect();
      return end.top <= box.bottom + 600;
    }
    async function advance() {
      if (disposed || busy || failed || !sentinel.isConnected || !nearby()) return;
      busy = true;
      try {
        if (offset >= buffer.length && more) {
          container.setAttribute('aria-busy', 'true');
          const result = await options.loadMore(nextOffset);
          if (disposed) return;
          if (result.has_more && result.next_offset <= nextOffset) throw new Error('No text progress');
          buffer = result.text; offset = 0; nextOffset = result.next_offset; more = result.has_more;
        }
        if (offset < buffer.length) append();
        else if (!more) { finish(); }
      } catch (error) {
        if (!disposed && error.name !== 'AbortError') {
          failed = true;
          const retry = document.createElement('button'); retry.type = 'button';
          retry.className = 'secondary-button'; retry.textContent = options.retryLabel || 'Retry';
          retry.onclick = () => { retry.remove(); failed = false; advance(); };
          sentinel.before(retry); options.onError?.(error);
        }
      } finally {
        busy = false; container.removeAttribute('aria-busy');
        if (!disposed && !failed && sentinel.isConnected) requestAnimationFrame(advance);
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) advance();
    }, {root: scrollRoot, rootMargin: '600px'});
    scrollRoot.addEventListener('scroll', advance, {passive: true});
    const dispose = () => {
      disposed = true; observer.disconnect(); scrollRoot.removeEventListener('scroll', advance);
      options.signal?.removeEventListener('abort', dispose);
    };
    container.disposeText = dispose;
    options.signal?.addEventListener('abort', dispose, {once: true});
    if (options.signal?.aborted) { dispose(); return; }
    if (buffer.length) append();
    if (sentinel.parentNode) observer.observe(sentinel);
  }
  if (typeof document !== 'undefined') new MutationObserver(records => {
    for (const record of records) for (const node of record.removedNodes) {
      if (node.nodeType !== 1 || node.isConnected) continue;
      node.disposeText?.(); node.querySelectorAll('.lazy-text').forEach(child => child.disposeText?.());
    }
  }).observe(document.documentElement, {subtree: true, childList: true});
  return {endOfChunk, mount};
});
