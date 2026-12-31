/* Render validated inline raster images through the existing blob-only CSP. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShirosArtImages = api;
})(globalThis, function () {
  'use strict';
  const pending = new Map();
  let observer;

  function release(image) {
    const entry = pending.get(image);
    if (!entry) return;
    image.removeEventListener('load', entry.done);
    image.removeEventListener('error', entry.done);
    URL.revokeObjectURL(entry.url);
    pending.delete(image);
  }

  function watch() {
    if (observer || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(() => {
      for (const [image, entry] of pending) {
        if (image.isConnected) entry.mounted = true;
        else if (entry.mounted) release(image);
      }
    });
    observer.observe(document.documentElement, {childList: true, subtree: true});
  }

  function set(image, source) {
    release(image);
    if (typeof source !== 'string' || !source) {
      image.removeAttribute('src');
      return;
    }
    if (!source.startsWith('data:')) {
      image.src = source;
      return;
    }
    // SVG and arbitrary data payloads never become executable blob documents.
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(source);
    if (!match || source.length > 12_000_000) {
      image.removeAttribute('src');
      return;
    }
    let bytes;
    try {
      const binary = atob(match[2]);
      bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    } catch {
      image.removeAttribute('src');
      return;
    }
    const url = URL.createObjectURL(new Blob([bytes], {type: match[1]}));
    const done = () => release(image);
    pending.set(image, {url, done, mounted: image.isConnected});
    image.addEventListener('load', done, {once: true});
    image.addEventListener('error', done, {once: true});
    image.src = url;
    watch();
    // Callers build cards synchronously before attaching them to the document.
    queueMicrotask(() => {if (!image.isConnected) release(image);});
  }

  return {set, release};
});
