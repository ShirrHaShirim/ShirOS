/* Browse original images from the visible page. Only the selected file is read. */
(() => {
  "use strict";
  const I = window.ShirosI18n;
  I.register({
    "上一张": "Previous image", "下一张": "Next image", "原始大小": "Actual size",
    "适合窗口": "Fit to window", "正在读取图片…": "Loading image…",
    "无法打开这张图片。": "Could not open this image.", "版本历史": "Version history",
    "关闭图片预览": "Close image preview", "图片预览": "Image preview",
    "重试": "Retry", "下载": "Download",
  });

  function element(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function button(label, symbol) {
    const node = element("button", "gallery-control");
    node.type = "button";
    I.attribute(node, "aria-label", I.message(label));
    I.attribute(node, "title", I.message(label));
    if (symbol) node.textContent = symbol;
    else I.text(node, I.message(label));
    return node;
  }

  function open(item, request, options, mediaType, showVersions) {
    if (document.querySelector(".file-gallery-dialog[open]")) return;
    const candidates = (options.siblings || []).filter(entry => mediaType(entry.filename));
    let index = candidates.findIndex(entry => entry.id === item.id);
    const images = index < 0 ? [item] : candidates;
    if (index < 0) index = 0;

    const dialog = element("dialog", "file-gallery-dialog");
    I.attribute(dialog, "aria-label", I.message("图片预览"));
    const header = element("header", "gallery-header");
    const heading = element("h2");
    const close = button("关闭图片预览", "×");
    const previous = button("上一张", "‹");
    const next = button("下一张", "›");
    const zoom = button("原始大小");
    const download = button("下载");
    const versions = button("版本历史");
    const stage = element("div", "gallery-stage");
    const feedback = element("div", "gallery-feedback");
    const status = element("span", "gallery-status");
    status.setAttribute("role", "status");
    const retry = button("重试");
    const photo = element("img");
    photo.alt = "";
    feedback.append(status, retry);
    stage.append(photo, feedback);
    const footer = element("footer", "gallery-footer");
    const count = element("span", "gallery-count");
    count.setAttribute("aria-live", "polite");
    const dimensions = element("span", "gallery-dimensions");
    const pager = element("div", "gallery-pager");
    pager.append(previous, count, next);
    const tools = element("div", "gallery-tools");
    tools.append(dimensions, zoom, download, versions);
    footer.append(pager, tools);
    header.append(heading, close);
    dialog.append(header, stage, footer);
    document.body.append(dialog);

    let active, url;
    function release() {
      active?.abort();
      photo.removeAttribute("src");
      if (url) { URL.revokeObjectURL(url); url = null; }
    }
    function resize(full) {
      stage.classList.toggle("is-actual", full);
      I.text(zoom, I.message(full ? "适合窗口" : "原始大小"));
      I.attribute(zoom, "aria-label", I.message(full ? "适合窗口" : "原始大小"));
      I.attribute(zoom, "title", I.message(full ? "适合窗口" : "原始大小"));
      stage.scrollTo(0, 0);
    }
    async function display(at) {
      if (at < 0 || at >= images.length) return;
      release();
      const controller = active = new AbortController();
      const current = images[index = at];
      heading.textContent = current.filename;
      count.textContent = (index + 1) + " / " + images.length;
      previous.disabled = !index;
      next.disabled = index === images.length - 1;
      previous.hidden = next.hidden = images.length < 2;
      dimensions.textContent = "";
      zoom.disabled = download.disabled = photo.hidden = true;
      feedback.hidden = false;
      retry.hidden = true;
      I.text(status, I.message("正在读取图片…"));
      resize(false);
      stage.setAttribute("aria-busy", "true");
      try {
        const response = await request("files/read", {id: current.id, revision: current.revision}, controller.signal);
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob.slice(0, blob.size, mediaType(current.filename)));
        download.disabled = false;
        photo.src = url;
        await photo.decode();
        if (controller.signal.aborted) return;
        dimensions.textContent = photo.naturalWidth + " × " + photo.naturalHeight;
        zoom.disabled = photo.hidden = false;
        feedback.hidden = true;
      } catch {
        if (!controller.signal.aborted) {
          I.text(status, I.message("无法打开这张图片。"));
          retry.hidden = false;
        }
      } finally {
        if (!controller.signal.aborted) stage.removeAttribute("aria-busy");
      }
    }
    close.onclick = () => dialog.close();
    previous.onclick = () => display(index - 1);
    next.onclick = () => display(index + 1);
    retry.onclick = () => display(index);
    zoom.onclick = () => resize(!stage.classList.contains("is-actual"));
    photo.ondblclick = zoom.onclick;
    versions.onclick = () => showVersions(images[index], request, {
      mode: "versions",
      onRestored(updated) {
        images[index] = {...images[index], ...updated};
        if (mediaType(images[index].filename)) return display(index);
        dialog.close();
      },
    });
    download.onclick = () => {
      if (!url) return;
      const link = document.createElement("a");
      link.href = url;
      link.download = images[index].filename;
      link.click();
    };
    function onKeyDown(event) {
      // Disabling a boundary arrow or hiding Retry can return browser focus to body.
      if (!dialog.contains(event.target) &&
          (event.target !== document.body || [...document.querySelectorAll("dialog:modal")].at(-1) !== dialog)) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          stage.classList.contains("is-actual")) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        display(index + (event.key === "ArrowLeft" ? -1 : 1));
      }
    }
    document.addEventListener("keydown", onKeyDown);
    let touch;
    stage.addEventListener("touchstart", event => {
      touch = event.touches.length === 1 ? event.touches[0] : null;
    }, {passive: true});
    stage.addEventListener("touchcancel", () => { touch = null; }, {passive: true});
    stage.addEventListener("touchend", event => {
      const start = touch;
      touch = null;
      if (!start || event.touches.length || stage.classList.contains("is-actual") ||
          window.visualViewport?.scale > 1) return;
      const end = Array.from(event.changedTouches).find(point => point.identifier === start.identifier);
      if (!end) return;
      const dx = end.clientX - start.clientX, dy = end.clientY - start.clientY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5)
        display(index + (dx < 0 ? 1 : -1));
    }, {passive: true});
    dialog.addEventListener("close", () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
      dialog.remove();
      options.returnFocus?.focus({preventScroll: true});
    }, {once: true});
    dialog.showModal();
    return display(index);
  }

  window.ShirosFileGallery = {open};
})();
