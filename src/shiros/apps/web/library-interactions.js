/* Navigate the visible list only. Filtering, authority checks and mutations
   still belong to the view that owns each record. */
(() => {
  "use strict";
  const I = window.ShirosI18n;
  I.register({
    "维护操作": "Maintenance controls",
    "返回任务区": "Back to tasks",
    "开始审阅": "Start reviewing",
    "核对原文和来源，再决定是否保留。": "Check the text and source before deciding what to keep.",
  });
  const groups = [
    ["memory", ".list-item"],
    ["library", ".list-item"],
    ["review", ".list-item"],
    ["files", ".file-row"],
  ];
  // Navigate actual neighbours, including an incomplete last row, grouped
  // folders or a grid reflowed by resizing the reader. Never wrap sideways.
  function adjacent(entries, current, key) {
    const here = current.getBoundingClientRect();
    const left = here.left + here.width / 2;
    const horizontal = key === "ArrowRight" || key === "ArrowLeft";
    const sign = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
    let closest, distance = Infinity, lateral = Infinity;
    for (const entry of entries) {
      if (entry === current) continue;
      const box = entry.getBoundingClientRect();
      const dx = box.left + box.width / 2 - left;
      const dy = box.top - here.top;
      if (horizontal && Math.abs(dy) > 1) continue;
      const step = (horizontal ? dx : dy) * sign;
      if (step < 1) continue;
      if (step < distance || (step === distance && Math.abs(dx) < lateral)) {
        closest = entry;
        distance = step;
        lateral = Math.abs(dx);
      }
    }
    return closest;
  }
  for (const [id, selector] of groups) {
    const list = document.getElementById(id + "-list");
    const search = document.getElementById(id + "-search");
    const rows = () => [...list.querySelectorAll(selector)].filter(row =>
      row.getClientRects().length && !row.disabled && !row.closest("[inert]"));
    const focus = (event, row) => {
      if (!row) return;
      event.preventDefault();
      row.focus({preventScroll:true});
      row.scrollIntoView({block:"nearest", inline:"nearest"});
    };
    const modified = event => event.defaultPrevented || event.isComposing ||
      event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey;
    search?.addEventListener("keydown", event => {
      if (event.key === "ArrowDown" && !modified(event)) focus(event, rows()[0]);
    });
    list.addEventListener("keydown", event => {
      if (modified(event) || !event.target.matches(selector)) return;
      if (event.key === "Escape" && search) {
        event.preventDefault();
        search.focus();
        return;
      }
      const grid = id === "files" && list.dataset.layout === "grid" ||
        id === "memory" && getComputedStyle(list).display === "grid";
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) &&
          !(grid && ["ArrowLeft", "ArrowRight"].includes(event.key))) return;
      const entries = rows();
      const index = entries.indexOf(event.target);
      if (index < 0) return;
      if (grid && event.key.startsWith("Arrow")) {
        const neighbour = adjacent(entries, event.target, event.key);
        if (neighbour) focus(event, neighbour);
        else if (event.key === "ArrowUp" && search) focus(event, search);
        else event.preventDefault();
        return;
      }
      if (index === 0 && event.key === "ArrowUp" && search) {
        event.preventDefault();
        search.focus();
        return;
      }
      const next = event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 :
        index + (event.key === "ArrowUp" ? -1 : 1);
      focus(event, entries[next]);
    });
  }

  // The view clears its detail panel after each decision. Keep the next action
  // outside that panel so it never competes with a pending edit or selection.
  const intro = document.createElement("div");
  intro.className = "review-intro";
  const hint = document.createElement("p");
  I.text(hint, I.message("核对原文和来源，再决定是否保留。"));
  const start = document.createElement("button");
  start.type = "button";
  start.className = "primary-button";
  I.text(start, I.message("开始审阅"));
  start.onclick = () => document.querySelector("#review-list .list-item")?.click();
  intro.append(hint, start);
  document.getElementById("review-detail").after(intro);

  // Avoid scrolling through a nested task list in order to reach its controls.
  const nav = document.querySelector("#knowledge-view .knowledge-tabs");
  const sidebar = document.querySelector("#knowledge-view .knowledge-sidebar");
  function jump(label, target) {
    const button = document.createElement("button");
    button.className = "secondary-button library-jump";
    button.type = "button";
    I.text(button, I.message(label));
    button.onclick = () => {
      const dest = target();
      dest.scrollIntoView({block:"start", inline:"nearest"});
      dest.focus({preventScroll:true});
    };
    return button;
  }
  const back = jump("返回任务区", () => nav.querySelector('[aria-selected="true"]'));
  sidebar.prepend(back);
  nav.after(jump("维护操作", () => back));
})();
