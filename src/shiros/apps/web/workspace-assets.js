/* Workspaces use classic scripts in dependency order. Keep each loaded asset once per page. */
(() => {
  "use strict";

  const groups = {
    prose: ["prose-assets"],
    art: ["art-scripts"],
    music: ["art-scripts", "music-scripts"],
    kb: ["academic-styles", "academic-scripts"],
    files: ["file-preview-scripts", "file-library-scripts"],
    filePreview: ["file-preview-scripts"],
  };
  const assets = new Map();
  const templates = new Map();
  const ready = new Set();

  function loadAsset(source, anchor) {
    const style = source.tagName === "LINK";
    const url = style ? source.getAttribute("href") : source.getAttribute("src");
    if (!assets.has(url)) {
      const pending = new Promise((resolve, reject) => {
        const node = document.createElement(style ? "link" : "script");
        node.onload = () => resolve();
        node.onerror = () => {
          node.remove();
          reject(new Error("workspace.asset_unavailable"));
        };
        if (style) {
          node.rel = "stylesheet";
          node.href = url;
        } else {
          node.src = url;
        }
        anchor.before(node);
      }).catch(error => {
        assets.delete(url);
        throw error;
      });
      assets.set(url, pending);
    }
    return assets.get(url);
  }

  function loadTemplate(id) {
    if (!templates.has(id)) {
      const pending = (async () => {
        const anchor = document.getElementById(id);
        for (const source of anchor.content.children) await loadAsset(source, anchor);
      })().catch(error => {
        templates.delete(id);
        throw error;
      });
      templates.set(id, pending);
    }
    return templates.get(id);
  }

  window.ShirosWorkspaceAssets = {
    needed: view => Object.hasOwn(groups, view) && !ready.has(view),
    async load(view) {
      if (ready.has(view)) return;
      await Promise.all(groups[view].map(loadTemplate));
      if (!ready.has(view) && window.ShirosI18n?.language === "en") {
        // Static controls may already be mounted when their translations arrive.
        window.ShirosI18n.refresh();
      }
      ready.add(view);
    },
  };
})();
