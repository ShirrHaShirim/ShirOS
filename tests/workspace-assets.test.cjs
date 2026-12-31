const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(
  path.join(__dirname, "../src/shiros/apps/web/workspace-assets.js"), "utf8",
);

function fixture(groups, failOnce) {
  const requests = [];
  const nodes = new Map();
  for (const [id, urls] of Object.entries(groups)) {
    nodes.set(id, {
      content: {
        children: urls.map(url => ({
          tagName: url.endsWith(".css") ? "LINK" : "SCRIPT",
          getAttribute: () => url,
        })),
      },
      before(node) {
        const url = node.src || node.href;
        requests.push(url);
        queueMicrotask(() => {
          if (url === failOnce) {
            failOnce = null;
            node.onerror();
          } else {
            node.onload();
          }
        });
      },
    });
  }
  const window = {};
  vm.runInNewContext(script, {
    window,
    document: {
      getElementById: id => nodes.get(id),
      createElement: () => ({ remove() {} }),
    },
  });
  return { assets: window.ShirosWorkspaceAssets, requests };
}

test("concurrent navigation shares scripts and preserves their dependency order", async () => {
  const { assets, requests } = fixture({
    "art-scripts": ["schema.js", "art.js"],
    "music-scripts": ["music.js"],
  });
  assert.deepEqual(requests, []);
  await Promise.all([assets.load("art"), assets.load("music"), assets.load("art")]);
  assert.deepEqual(requests.filter(url => url !== "music.js"), ["schema.js", "art.js"]);
  assert.equal(requests.filter(url => url === "music.js").length, 1);
  assert.equal(assets.needed("art"), false);
  assert.equal(assets.needed("music"), false);
});

test("a stylesheet failure retries in cascade order without executing scripts twice", async () => {
  const { assets, requests } = fixture({
    "academic-styles": ["base.css", "shell.css", "reader.css"],
    "academic-scripts": ["kb.js"],
  }, "shell.css");
  await assert.rejects(assets.load("kb"), /asset_unavailable/);
  assert.equal(assets.needed("kb"), true);
  await assets.load("kb");
  assert.deepEqual(requests.filter(url => url.endsWith(".css")),
    ["base.css", "shell.css", "shell.css", "reader.css"]);
  assert.equal(requests.filter(url => url === "kb.js").length, 1);
  assert.equal(assets.needed("kb"), false);
});
