/* Preview, inline-edit, version-history & Lean 4 verification for file-library entries. */
(() => {
  "use strict";

  const images = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif",
    ico: "image/x-icon", svg: "image/svg+xml",
  };
  const textExts = new Set([
    "md", "markdown", "mdown", "txt", "lean", "tex", "bib", "json", "yaml", "yml",
    "csv", "tsv", "py", "js", "cjs", "mjs", "ts", "css", "html", "xml", "toml", "ini", "log",
  ]);
  const clientLabels = {
    local: "本机", chatgpt: "ChatGPT", "gemini-desktop": "Gemini",
    "claude-desktop": "Claude", codex: "Codex", antigravity: "Antigravity",
    opencode: "OpenCode", "deepseek-harness": "DeepSeek Harness", zcode: "ZCode",
  };
  const suffix = filename => (filename.match(/\.([^.]+)$/)?.[1] || "").toLowerCase();
  const markdown = filename => /\.(md|markdown|mdown)$/i.test(filename);
  const isLean = filename => /\.lean$/i.test(filename);
  const workspaceFor = filename => isLean(filename) ? "Lean" : suffix(filename) === "py" ? "Python" : null;
  const isText = filename => textExts.has(suffix(filename));
  const supports = filename => isText(filename) || Object.hasOwn(images, suffix(filename));

  function inline(parent, value, onLink) {
    const pattern = /`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|!?\[([^\[\]\n]+)\]\(\s*(?:<([^<>\n]+)>|((?:[^()\s\\]|\([^()\s]*\)|\\[()\\])+))(?:\s+"[^"\n]*")?\s*\)/g;
    let offset = 0;
    for (const match of value.matchAll(pattern)) {
      parent.append(value.slice(offset, match.index));
      const token = match[0];
      if (match[1] !== undefined) {
        const href = (match[2] || match[3]).replace(/\\([()\\])/g, "$1");
        const external = /^https?:\/\//i.test(href);
        const link = external ? document.createElement("a") : previewButton("", "file-path-button");
        link.title = href;
        inline(link, match[1]);
        if (external) {
          link.href = href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
        } else link.onclick = () => onLink(href, link);
        parent.append(link);
        offset = match.index + token.length;
        continue;
      }
      const bold = token.startsWith("**");
      const inset = bold ? 2 : 1;
      const element = document.createElement(bold ? "strong" : token.startsWith("`") ? "code" : "em");
      if (token.startsWith("`")) element.textContent = token.slice(inset, -inset);
      else inline(element, token.slice(inset, -inset), onLink);
      parent.append(element);
      offset = match.index + token.length;
    }
    parent.append(value.slice(offset));
  }

  function renderMarkdown(source, target, onLink) {
    const lines = source.split(/\r?\n/);
    let paragraph = [], list = null, fence = null, code = [];
    function block(tag, value) {
      const node = document.createElement(tag);
      inline(node, value, onLink);
      target.append(node);
      return node;
    }
    function flushParagraph() {
      if (paragraph.length) block("p", paragraph.join("\n"));
      paragraph = [];
    }
    function flushCode() {
      const pre = document.createElement("pre");
      const content = document.createElement("code");
      content.textContent = code.join("\n");
      pre.append(content);
      target.append(pre);
      code = [];
      fence = null;
    }
    const cells = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(value => value.replace(/\\\|/g, "|").trim());
    const tableSeparator = line => Boolean(line && line.includes("|")) && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(line);
    function tableRow(table, tag, row) {
      const tr = table.insertRow();
      for (const value of row) {
        const cell = document.createElement(tag);
        inline(cell, value, onLink);
        tr.append(cell);
      }
    }
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fence) {
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
          flushCode();
        else code.push(line);
        continue;
      }
      if (line.includes("|") && tableSeparator(lines[index + 1])) {
        flushParagraph();
        list = null;
        const table = document.createElement("table");
        const headings = cells(line);
        tableRow(table.createTHead(), "th", headings);
        const rows = table.createTBody();
        index += 1;
        while (lines[index + 1]?.includes("|") && lines[index + 1].trim()) {
          const row = cells(lines[++index]);
          tableRow(rows, "td", headings.map((_, column) => row[column] || ""));
        }
        target.append(table);
        continue;
      }
      const heading = line.match(/^ {0,3}(#{1,6})\s+(.+)$/);
      const item = line.match(/^ {0,3}([-+*]|\d+[.)])\s+(.+)$/);
      const quote = line.match(/^ {0,3}> ?(.*)$/);
      if (item) {
        flushParagraph();
        const tag = /^\d/.test(item[1]) ? "ol" : "ul";
        if (!list || list.localName !== tag) {
          list = document.createElement(tag);
          if (tag === "ol") list.start = Number.parseInt(item[1], 10);
          target.append(list);
        }
        const li = document.createElement("li");
        inline(li, item[2], onLink);
        list.append(li);
        continue;
      }
      list = null;
      if (marker || heading || quote || !line.trim()) {
        flushParagraph();
        if (marker) fence = marker[1];
        else if (heading) block("h" + heading[1].length, heading[2]);
        else if (quote) block("blockquote", quote[1]);
      } else paragraph.push(line);
    }
    if (fence) flushCode();
    flushParagraph();
  }

  function previewButton(label, className = "secondary-button") {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.className = className;
    return element;
  }

  function initialMode(filename) {
    if (markdown(filename)) return "render";
    return suffix(filename) === "json" ? "pretty" : "raw";
  }

  function editorContent(original, edited) {
    const endings = original.match(/\r\n|\r|\n/g);
    if (!endings || endings.every(eol => eol === endings[0])) {
      return edited.replace(/\n/g, endings?.[0] || "\n");
    }
    // A textarea exposes all line endings as LF. Keep the original endings of
    // matching trailing lines even when earlier lines were inserted or removed.
    const before = original.split(/\r\n|\r|\n/), after = edited.split("\n");
    let oldTail = before.length, newTail = after.length;
    while (oldTail && newTail && before[oldTail - 1] === after[newTail - 1]) {
      oldTail--;
      newTail--;
    }
    return after.map((line, i) => {
      if (i === after.length - 1) return line;
      const index = i >= newTail - 1 ? oldTail + i - newTail : i;
      return line + (endings[index] || endings[0]);
    }).join("");
  }

  function prettyJson(raw) {
    try { JSON.parse(raw); } catch { return null; }
    // Read the original tokens verbatim. Only the whitespace around tokens changes.
    const tokens = /"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g;
    const output = [];
    let depth = 0, previous = "";
    let size = 0;
    for (const match of raw.matchAll(tokens)) {
      const token = match[0];
      const close = token === "]" || token === "}";
      const afterOpen = previous === "[" || previous === "{";
      if (close) depth--;
      let space = "";
      if ((close && !afterOpen) || (!close && (afterOpen || previous === ","))) {
        space = "\n" + "  ".repeat(Math.min(depth, 32));
      } else if (previous === ":") space = " ";
      size += space.length + token.length;
      if (size > 12 * 1024 * 1024) return undefined;
      output.push(space + token);
      if (token === "[" || token === "{") depth++;
      previous = token;
    }
    return output.join("");
  }

  async function open(item, request, options = {}, parentDialog = null) {
    if (!parentDialog?.open && document.querySelector(".file-preview-dialog[open]")) return;
    const mediaType = filename => Object.hasOwn(images, suffix(filename)) ? images[suffix(filename)] : null;
    if (mediaType(item.filename) && options.mode !== "versions") {
      return window.ShirosFileGallery.open(item, request, options, mediaType,
        (entry, api, settings) => open(entry, api, settings, parentDialog));
    }
    const l = (zh, en) => window.ShirosI18n?.language === "en" ? en : zh;
    const limit = 2 * 1024 * 1024;
    const dialog = document.createElement("dialog");
    dialog.className = "file-preview-dialog";
    let file = { ...item };
    let currentRevision = file.revision || 1;
    let mode = options.mode === "versions" ? "versions" : initialMode(file.filename);
    let source = null, draft = null, leanResult = null;
    let busy = false, writing = false;
    let returnMode = initialMode(file.filename);
    let listOffset = 0;
    const controller = new AbortController();
    const header = document.createElement("header");
    const title = document.createElement("h2");
    const controls = document.createElement("div");
    controls.className = "file-preview-controls";
    const close = previewButton(parentDialog && options.mode !== "versions"
      ? l("返回原文", "Back to document") : l("关闭", "Close"));
    const body = document.createElement("div");
    body.className = "file-preview-body";
    const notice = document.createElement("p");
    notice.className = "file-preview-notice";
    notice.setAttribute("role", "alert");
    header.append(title, controls);
    dialog.append(header, notice, body);
    document.body.append(dialog);

    dialog.addEventListener("click", event => {
      if (busy && (writing || event.target !== close)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    const dirty = () => draft && (draft.text !== draft.initial || draft.summary !== "");
    const allowDiscard = () => !dirty() || confirm(l("放弃未保存的编辑？", "Discard your unsaved edits?"));
    close.onclick = () => { if (!writing && allowDiscard()) dialog.close(); };
    dialog.addEventListener("cancel", event => { if (writing || !allowDiscard()) event.preventDefault(); });
    function beforeUnload(event) {
      if (writing || dirty()) { event.preventDefault(); event.returnValue = ""; }
    }
    window.addEventListener("beforeunload", beforeUnload);
    dialog.addEventListener("close", () => {
      window.removeEventListener("beforeunload", beforeUnload);
      controller.abort();
      dialog.remove();
      if (dialog.returnValue === "workspace") {
        // A Markdown link can open a nested preview over its source document.
        if (parentDialog?.open) parentDialog.close("workspace");
      } else options.returnFocus?.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();

    function button(label, action, className) {
      const btn = previewButton(label, className);
      btn.onclick = action;
      return btn;
    }
    const json = async (path, args) => (await request(path, args, controller.signal)).json();
    const changed = () => document.dispatchEvent(new CustomEvent("shiros-files-changed"));
    function scrollToHeading(fragment) {
      const seen = new Set();
      for (const heading of body.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
        const label = heading.textContent.trim();
        const base = label.toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s/g, "-");
        let slug = base, duplicate = 0;
        while (seen.has(slug)) slug = base + "-" + ++duplicate;
        seen.add(slug);
        if (fragment === slug || fragment === label) {
          heading.scrollIntoView({ block: "start" });
          return;
        }
      }
      notice.textContent = l("未找到文内标题", "Heading not found") + " · " + fragment;
    }
    async function followLink(href, trigger) {
      const hash = href.indexOf("#");
      const path = hash < 0 ? href : href.slice(0, hash);
      const unsupported = l("此链接不指向文件库内的相对路径。", "This link is not a relative file-library path.");
      let parts, fragment;
      try {
        parts = path.split("/").map(decodeURIComponent);
        fragment = hash < 0 ? "" : decodeURIComponent(href.slice(hash + 1));
      } catch { throw new Error(unsupported); }
      if (!path && fragment) return scrollToHeading(fragment);
      if (!path || path.startsWith("/") || parts.some(part => /[\\/:?\x00-\x1f]/.test(part))) throw new Error(unsupported);
      const name = parts.pop();
      const missing = l("文件库中找不到此路径", "Path not found in the file library") + " · " + path;
      if (!name || name === "." || name === "..") throw new Error(missing);
      const page = (folderId, offset = 0) => json("files/list", { folder_id: folderId, offset, limit: 100 });
      let folderId = file.folder_id ?? null;
      let listing = await page(folderId);
      for (const part of parts) {
        if (!part || part === ".") continue;
        if (part === "..") {
          if (!folderId) throw new Error(missing);
          folderId = listing.folder.parent_id;
        } else {
          const child = listing.folders.find(folder => folder.name === part);
          if (!child) throw new Error(missing);
          folderId = child.id;
        }
        listing = await page(folderId);
      }
      let offset = 0;
      const matches = new Map();
      while (true) {
        for (const entry of listing.items) if (entry.filename === name) matches.set(entry.id, entry);
        if (matches.size > 1) throw new Error(l("此目录内有多个同名文件", "Multiple files have this name in the folder") + " · " + name);
        offset += listing.items.length;
        if (offset >= listing.total || !listing.items.length) break;
        listing = await page(folderId, offset);
      }
      const target = matches.values().next().value;
      if (!target) throw new Error(missing);
      if (!supports(target.filename)) throw new Error(l("此格式暂不支持预览", "This file type has no preview") + " · " + name);
      if (!dialog.open) return;
      if (target.id === file.id && target.revision === currentRevision) {
        if (fragment) scrollToHeading(fragment);
        else body.scrollTop = 0;
        return;
      }
      await open(target, request, { fragment, returnFocus: trigger }, dialog);
    }
    async function run(action, mutation = false) {
      if (busy || !dialog.open) return;
      busy = true;
      writing = mutation;
      notice.textContent = "";
      body.setAttribute("aria-busy", "true");
      const locked = [...dialog.querySelectorAll("button:not(:disabled), textarea, input")]
        .filter(control => mutation || control !== close);
      for (const control of locked) control.disabled = true;
      try {
        await action();
      } catch (error) {
        if (dialog.open) notice.textContent = error.code === "files.revision_conflict"
          ? l("文件已有更新。可在版本历史中查看新版。", "The file has changed. Open version history to review the latest revision.")
          : error.message;
      } finally {
        busy = writing = false;
        for (const control of locked) control.disabled = false;
        body.removeAttribute("aria-busy");
      }
    }
    function resetBody() {
      body.replaceChildren();
      body.classList.toggle("file-preview-markdown", mode === "render");
      body.classList.remove("file-preview-image");
      body.scrollTop = 0;
      notice.textContent = "";
    }
    function toolbar() {
      title.textContent = file.filename + "  (v" + currentRevision + ")";
      dialog.setAttribute("aria-label", file.filename);
      controls.replaceChildren();
      if (mode === "versions" || mode === "version") {
        if (isText(file.filename)) controls.append(button(draft ? l("返回编辑", "Back to editor") : l("返回预览", "Back to preview"),
          () => run(() => showCurrent(draft ? "edit" : returnMode))));
      } else {
        if (source !== null && mode !== "edit") {
          if (markdown(file.filename)) controls.append(button(mode === "render" ? l("查看源码", "View source") : l("渲染预览", "Preview"),
            () => { mode = mode === "render" ? "raw" : "render"; paintText(); }));
          if (suffix(file.filename) === "json") controls.append(button(mode === "pretty" ? l("查看原文", "View original") : l("排版", "Format view"),
            () => { mode = mode === "pretty" ? "raw" : "pretty"; paintText(); }));
          controls.append(button(l("编辑", "Edit"), () => {
            const initial = source.replace(/\r\n?/g, "\n");
            draft = { text: initial, initial, summary: "" };
            returnMode = mode;
            mode = "edit";
            paintText();
          }));
          const workspace = workspaceFor(file.filename);
          if (workspace) controls.append(
            button(l(`在 ${workspace} 工作台打开`, `Open in ${workspace} workspace`), () => run(async () => {
              if (!item.id || !Number.isInteger(currentRevision) || currentRevision < 1 || file.truncated)
                throw new Error(l("文件版本不完整，请重新打开文件。", "Incomplete file revision. Reopen the file."));
              await window.ShirosWorkspaceAssets.load("kb");
              if (!dialog.open) return;
              const method = `open${workspace}File`;
              if (typeof window.ShirosKB?.[method] !== "function" || !window[`ShirosKB${workspace}`]?.allowReplace)
                throw new Error(l("工作台加载失败，请重试。", "Unable to load the workspace. Try again."));
              const opened = await window.ShirosKB[method]({ ...file, id: item.id, revision: currentRevision }, source);
              if (opened !== false && dialog.open) dialog.close("workspace");
            })));
          if (isLean(file.filename)) controls.append(
            button(l("▶ Lean 验证", "Verify Lean"), () => run(runLeanVerify), "primary-button"));
        }
        controls.append(button(l("版本历史", "Version history"), () => run(() => {
          if (mode !== "edit") returnMode = mode;
          return showVersions(0);
        })));
      }
      controls.append(close);
    }
    async function readPage(revision, offset) {
      const page = await json("files/read-version", { id: item.id, revision, offset, limit: 65 });
      if (page.format !== "text" || typeof page.text !== "string")
        throw new Error(l("无法解码文件内容，可下载原文件。", "Unable to decode this file. Download the original to view it."));
      if (page.revision !== revision || page.offset !== offset ||
          (page.truncated && !(Number.isInteger(page.next_offset) && page.next_offset > offset)))
        throw new Error(l("版本读取不完整，请重试。", "Unable to read the complete revision. Try again."));
      return page;
    }
    async function showCurrent(nextMode) {
      mode = nextMode;
      if (!isText(file.filename)) return;
      if (file.size > limit) source = null;
      resetBody();
      toolbar();
      if (file.size > limit) {
        body.textContent = l("文本预览与编辑支持最多 2 MB，可下载后查看全文。", "Preview and editing support files up to 2 MB. Download this file to read it in full.");
        return;
      }
      if (source === null) {
        body.textContent = l("正在读取…", "Loading…");
        const response = await request("files/read", { id: item.id, revision: currentRevision }, controller.signal);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!dialog.open) return;
        if (workspaceFor(file.filename) && (file.truncated || response.status === 206 ||
            response.headers?.has("content-range") || (Number.isSafeInteger(file.size) && file.size !== bytes.length))) {
          body.replaceChildren();
          throw new Error(l("源码读取不完整，请重新打开文件。", "Incomplete source file. Reopen the file."));
        }
        file.size = bytes.length;
        if (bytes.length > limit) return showCurrent(nextMode);
        const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
          : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
        try {
          source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        } catch {
          body.replaceChildren();
          throw new Error(l("无法解码文件内容，可下载原文件。", "Unable to decode this file. Download the original to view it."));
        }
      }
      paintText();
    }
    async function showVersion(ver) {
      const page = await readPage(ver.revision, 0);
      if (!dialog.open) return;
      mode = "version";
      resetBody();
      toolbar();
      const pre = document.createElement("pre");
      pre.className = "file-preview-code";
      pre.textContent = page.text;
      const back = button(l("← 返回版本列表", "Back to versions"), () => run(() => showVersions(listOffset)));
      back.textContent += " · v" + ver.revision;
      let next = page.next_offset;
      const more = button(l("继续读取", "Read more"), () => run(async () => {
        const chunk = await readPage(ver.revision, next);
        pre.append(document.createTextNode(chunk.text));
        next = chunk.next_offset;
        more.hidden = next == null;
      }));
      more.hidden = next == null;
      body.append(back, pre, more);
    }
    async function restore(ver) {
      const prompt = l("将 v" + ver.revision + " 恢复为最新版本？", "Restore v" + ver.revision + " as the latest revision?");
      if (!confirm(prompt + (dirty() ? l(" 未保存的编辑将被放弃。", " Your unsaved edits will be discarded.") : ""))) return;
      const result = await json("files/restore-version", {
        id: item.id, target_revision: ver.revision, expected_revision: currentRevision,
      });
      file = { ...file, ...ver, ...result };
      currentRevision = result.revision;
      source = draft = leanResult = null;
      returnMode = initialMode(file.filename);
      body.replaceChildren();
      toolbar();
      changed();
      options.onRestored?.({ ...file });
      await showVersions(0);
    }
    async function showVersions(offset) {
      const res = await json("files/versions", { id: item.id, offset, limit: 50 });
      if (!dialog.open) return;
      listOffset = offset;
      mode = "versions";
      resetBody();
      toolbar();
      const wrap = document.createElement("div");
      wrap.className = "file-version-list";
      for (const ver of res.items || []) {
        const card = document.createElement("div");
        card.className = "file-version-card";
        const info = document.createElement("div");
        const writer = ver.actor_label && ver.actor_label !== "local" ? clientLabels[ver.actor_label] || ver.actor_label : l("本机", "Local");
        const origin = ver.origin === "model_generated" ? l("模型生成", "Model-generated") : l("原件/人工", "Original/manual");
        const strong = document.createElement("strong");
        strong.textContent = `v${ver.revision} · ${ver.filename} · ${writer} (${origin})`;
        const sub = document.createElement("p");
        sub.className = "file-dialog-hint";
        sub.textContent = `${new Date(ver.created_at).toLocaleString()} · ${ver.size} B · SHA256 ${String(ver.sha256 || "").slice(0, 12)}${ver.edit_summary ? " · " + ver.edit_summary : ""}`;
        info.append(strong, sub);
        const actions = document.createElement("div");
        actions.className = "file-preview-actions";
        if (isText(ver.filename)) actions.append(button(l("查看内容", "View content"), () => run(() => showVersion(ver))));
        if (ver.revision !== currentRevision) actions.append(button(l("恢复此版", "Restore"), () => run(() => restore(ver), true)));
        card.append(info, actions);
        wrap.append(card);
      }
      if (!res.items?.length) wrap.textContent = l("暂无版本记录。", "No revisions.");
      body.append(wrap);
      if (offset > 0) body.append(button(l("上一页", "Previous"), () => run(() => showVersions(offset - 50))));
      if (offset + 50 < res.total) body.append(button(l("下一页", "Next"), () => run(() => showVersions(offset + 50))));
    }
    function paintText() {
      resetBody();
      toolbar();
      if (mode === "edit") {
        const area = document.createElement("textarea");
        area.className = "file-editor-textarea";
        area.setAttribute("aria-label", l("正文内容", "File content"));
        area.spellcheck = false;
        area.value = draft.text;
        const bar = document.createElement("div");
        bar.className = "file-preview-actions";
        const summary = document.createElement("input");
        summary.type = "text";
        summary.maxLength = 500;
        summary.className = "file-text-input";
        summary.placeholder = l("变更说明（可选）", "Change summary (optional)");
        summary.setAttribute("aria-label", summary.placeholder);
        summary.value = draft.summary;
        summary.oninput = () => { draft.summary = summary.value; };
        const cancel = button(l("取消编辑", "Cancel edit"), () => {
          if (allowDiscard()) { draft = null; mode = returnMode; paintText(); }
        });
        const save = button(l("保存新版本", "Save revision"), () => run(async () => {
          const submitted = editorContent(source, draft.text);
          const result = await json("files/save-text", {
            id: item.id, filename: file.filename, content: submitted, expected_revision: currentRevision,
            summary: draft.summary.trim() || l("在线编辑", "Edited in workbench"),
          });
          source = submitted;
          file = { ...file, ...result };
          currentRevision = result.revision;
          draft = leanResult = null;
          changed();
          await showCurrent(returnMode);
        }, true), "primary-button");
        save.disabled = draft.text === draft.initial;
        area.oninput = () => { draft.text = area.value; save.disabled = draft.text === draft.initial; };
        bar.append(summary, cancel, save);
        body.append(area, bar);
        area.focus();
        return;
      }
      if (mode === "render" && markdown(file.filename)) renderMarkdown(source, body, (href, trigger) => run(() => followLink(href, trigger)));
      else {
        const pre = document.createElement("pre");
        pre.className = "file-preview-code";
        const display = mode === "pretty" ? prettyJson(source) : source;
        if (display === null) notice.textContent = l("JSON 语法无效，已显示原文。", "Invalid JSON. Showing the original.");
        if (display === undefined) notice.textContent = l("排版后内容过大，已显示原文。", "Formatted content is too large. Showing the original.");
        pre.textContent = display ?? source;
        body.append(pre);
      }
      if (leanResult) {
        const banner = document.createElement("div");
        banner.className = "lean-status-banner";
        banner.dataset.status = leanResult.status;
        banner.textContent = `Lean 4 · ${leanResult.status} (${leanResult.duration_ms} ms) · ${leanResult.toolchain || ""}`;
        body.append(banner);
        for (const d of leanResult.diagnostics || []) {
          const p = document.createElement("pre");
          p.className = "file-preview-code";
          p.textContent = `[${d.severity}] ${d.line}:${d.column} — ${d.message}`;
          body.append(p);
        }
      }
    }
    async function runLeanVerify() {
      notice.textContent = l("正在运行 Lean 4…", "Running Lean 4…");
      leanResult = await json("lean/verify", { file_id: item.id, code: source, title: file.filename, check_axioms: true, save_record: true });
      if (dialog.open) paintText();
    }
    toolbar();
    body.textContent = l("正在读取…", "Loading…");
    await run(async () => {
      if (mode === "versions") return showVersions(0);
      if (isText(file.filename)) {
        await showCurrent(mode);
        if (options.fragment && source !== null && dialog.open) scrollToHeading(options.fragment);
        if (options.verifyLean && source !== null && isLean(file.filename) && dialog.open) await runLeanVerify();
      } else {
        body.textContent = l("可下载原文件查看。", "Download the original file to view it.");
      }
    });
  }

  window.ShirosFilePreview = { supports, open };
})();
