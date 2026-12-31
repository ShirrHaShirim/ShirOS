const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  let changed;
  const context = {module: {exports: {}}, Blob, URL, atob, Uint8Array, Map, queueMicrotask,
    document: {documentElement: {}},
    MutationObserver: class {constructor(callback) {changed = callback;} observe() {}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/shiros/apps/web/art-images.js'), 'utf8'), context);
  class Image extends EventTarget {
    src = '';
    isConnected = true;
    removeAttribute(name) {if (name === 'src') this.src = '';}
  }
  return {api: context.module.exports, image: new Image(), changed: () => changed()};
}

const bytes = Buffer.from('RIFF\x04\x00\x00\x00WEBP', 'binary');
const inline = 'data:image/webp;base64,' + bytes.toString('base64');

test('inline raster bytes load through a blob URL and retain their MIME type', async () => {
  const {api, image} = setup();
  api.set(image, inline);
  assert.ok(image.src.startsWith('blob:'));
  const url = image.src, response = await fetch(url);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  image.dispatchEvent(new Event('load'));
  await assert.rejects(fetch(url));
});

test('SVG, non-image payloads, and malformed base64 are not rendered', () => {
  const {api, image} = setup();
  for (const invalid of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/png;base64,@@@@', 'data:image/png;base64,A']) {
    api.set(image, invalid);
    assert.equal(image.src, '');
  }
});

test('changing an image releases only the previously generated object URL', async () => {
  const {api, image} = setup();
  api.set(image, inline);
  const old = image.src;
  api.set(image, '/assets/music-avatars/person.png');
  assert.equal(image.src, '/assets/music-avatars/person.png');
  await assert.rejects(fetch(old));
  const external = URL.createObjectURL(new Blob([bytes]));
  api.set(image, external);
  api.release(image);
  assert.equal((await fetch(external)).status, 200);
  URL.revokeObjectURL(external);
});

test('failed image decodes release their object URL', async () => {
  const {api, image} = setup();
  api.set(image, inline);
  const url = image.src;
  image.dispatchEvent(new Event('error'));
  await assert.rejects(fetch(url));
});

test('removing a lazy image before it loads releases its pending URL', async () => {
  const {api, image, changed} = setup();
  api.set(image, inline);
  const url = image.src;
  image.isConnected = false;
  changed();
  await assert.rejects(fetch(url));
});

test('cards can attach synchronously, while discarded drafts release their URLs', async () => {
  const {api, image, changed} = setup();
  image.isConnected = false;
  api.set(image, inline);
  const url = image.src;
  image.isConnected = true;
  await Promise.resolve();
  changed();
  assert.equal((await fetch(url)).status, 200);
  api.release(image);
  image.isConnected = false;
  api.set(image, inline);
  const discarded = image.src;
  await Promise.resolve();
  await assert.rejects(fetch(discarded));
});
