/* Knowledge graph layout and interaction. All coordinates live in graph space until paint. */
(() => {
  'use strict';

  const TAU = 2 * Math.PI;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function hash(s) {
    let h = 2166136261;
    for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return h >>> 0;
  }

  function network(options) {
    const nodes = options.nodes.map((data, i) => ({
      id: String(data.id),
      data,
      i,
      adjacent: new Set(),
      seed: hash(data.id),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      ax: 0,
      ay: 0,
      degree: 0,
      group: i,
    }));
    const ids = new Map(nodes.map((n) => [n.id, n]));
    const edges = [],
      springs = [],
      pairs = new Set();
    for (const raw of options.edges) {
      const from = raw.source ?? raw.source_entry_id,
        to = raw.target ?? raw.target_entry_id;
      const a = ids.get(String(from?.id ?? from)),
        b = ids.get(String(to?.id ?? to));
      if (!a || !b) continue;
      edges.push({ a, b, bidirectional: Boolean(raw.bidirectional) });
      if (a === b) continue;
      const key = Math.min(a.i, b.i) * nodes.length + Math.max(a.i, b.i);
      if (pairs.has(key)) continue;
      pairs.add(key);
      springs.push([a, b]);
      a.adjacent.add(b);
      b.adjacent.add(a);
    }
    for (const n of nodes) n.degree = n.adjacent.size;
    return { nodes, ids, edges, springs };
  }

  // Deterministic modularity moves seed dense, genuinely connected pockets.
  // A coarse spring layout places them before the individual links relax.
  function seedGlobal(nodes, springs, aspect) {
    const ordered = nodes.slice().sort((a, b) => a.seed - b.seed);
    const weights = nodes.map((n) => n.degree);
    const total = Math.max(2, springs.length * 2);
    for (let step = 0; step < 12; step++) {
      let changed = 0;
      for (const n of ordered) {
        if (!n.degree) continue;
        const counts = new Map();
        for (const v of n.adjacent) {
          if ((v.data.project_id || '') === (n.data.project_id || ''))
            counts.set(v.group, (counts.get(v.group) || 0) + 1);
        }
        weights[n.group] -= n.degree;
        let best = n.group;
        let score = (counts.get(best) || 0) - (n.degree * weights[best]) / total;
        for (const [g, k] of counts) {
          const next = k - (n.degree * weights[g]) / total;
          if (next > score + 0.0001) {
            best = g;
            score = next;
          }
        }
        if (n.group !== best) changed++;
        n.group = best;
        weights[best] += n.degree;
      }
      if (!changed) break;
    }

    const groups = new Map();
    for (const n of ordered) {
      const key = n.degree ? n.group : 'isolates-' + (n.data.project_id || '');
      if (!groups.has(key)) groups.set(key, { members: [], links: new Map(), key });
      const g = groups.get(key);
      n.cluster = g;
      g.members.push(n);
    }
    const clusters = [...groups.values()].sort((a, b) => b.members.length - a.members.length);
    const totalRadius = Math.sqrt(nodes.length) * 49;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const a = i * GOLDEN;
      const r = Math.sqrt(i / clusters.length) * totalRadius;
      Object.assign(c, {
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        r: Math.sqrt(c.members.length) * 23,
        vx: 0,
        vy: 0,
      });
    }
    for (const [a, b] of springs) {
      if (a.cluster === b.cluster) continue;
      a.cluster.links.set(b.cluster, (a.cluster.links.get(b.cluster) || 0) + 1);
    }
    for (let k = 0; k < 56; k++) {
      for (let i = 0; i < clusters.length; i++) {
        const a = clusters[i];
        a.vx -= a.x * 0.003;
        a.vy -= a.y * 0.003;
        for (let j = 0; j < i; j++) {
          const b = clusters[j],
            dx = a.x - b.x,
            dy = a.y - b.y,
            d = Math.hypot(dx, dy) || 0.1;
          const gap = a.r + b.r + 70;
          const repulse = (Math.max(0, gap - d) * 0.13 + 570 / (d + 25)) / d;
          a.vx += dx * repulse;
          a.vy += dy * repulse;
          b.vx -= dx * repulse;
          b.vy -= dy * repulse;
        }
        for (const [b, weight] of a.links) {
          const dx = b.x - a.x,
            dy = b.y - a.y,
            d = Math.hypot(dx, dy) || 0.1;
          const force = (Math.max(0, d - a.r - b.r - 70) * Math.min(0.023, 0.003 * Math.sqrt(weight))) / d;
          a.vx += dx * force;
          a.vy += dy * force;
          b.vx -= dx * force;
          b.vy -= dy * force;
        }
      }
      for (const c of clusters) {
        c.vx *= 0.61;
        c.vy *= 0.61;
        c.x += c.vx;
        c.y += c.vy;
      }
    }
    // Keep each subject's communities within a common area. Between-subject
    // edges still join their actual endpoints, independently of this layout.
    const subjects = new Map();
    for (const g of clusters) {
      const id = g.members[0].data.project_id || '';
      if (!subjects.has(id)) subjects.set(id, { size: 0, clusters: [] });
      const subject = subjects.get(id);
      subject.size += g.members.length;
      subject.clusters.push(g);
    }
    if (subjects.size > 1) {
      // Pack larger subjects first; concentric candidate positions are only a
      // search space. Individual nodes are never assigned to a decorative ring.
      const packed = [];
      for (const subject of [...subjects.values()].sort((a, b) => b.size - a.size)) {
        let cx = 0,
          cy = 0;
        for (const g of subject.clusters) {
          cx += g.x * g.members.length;
          cy += g.y * g.members.length;
        }
        cx /= subject.size;
        cy /= subject.size;
        // Repack small sibling chapters locally; the original coarse coordinates
        // convey the connection-driven orientation between these communities.
        let radius = 0;
        for (const g of subject.clusters) {
          g.x -= cx;
          g.y -= cy;
          radius = Math.max(radius, Math.hypot(g.x, g.y) + g.r);
        }
        const targetRadius = Math.max(34, Math.sqrt(subject.size) * 32);
        const factor = Math.min(1, targetRadius / Math.max(radius, 1));
        for (const g of subject.clusters) {
          g.x *= factor;
          g.y *= factor;
        }
        const r = targetRadius + 48;
        let x = 0,
          y = 0;
        if (packed.length) {
          let best = Infinity;
          for (const p of packed)
            for (let k = 0; k < 30; k++) {
              const angle = (TAU * k) / 30 + 0.23;
              const px = p.x + Math.cos(angle) * (p.r + r + 8),
                py = p.y + Math.sin(angle) * (p.r + r + 8);
              if (packed.some((q) => Math.hypot(px - q.x, py - q.y) < q.r + r - 1)) continue;
              const score = (px / aspect) ** 2 + py ** 2;
              if (score < best) {
                best = score;
                x = px;
                y = py;
              }
            }
        }
        packed.push({ x, y, r });
        for (const g of subject.clusters) {
          g.x += x;
          g.y += y;
        }
      }
    }
    for (const g of clusters) {
      g.members.sort((a, b) => b.degree - a.degree || a.seed - b.seed);
      const turn = (g.members[0].seed / 0x100000000) * TAU;
      g.members.forEach((n, i) => {
        const r = Math.sqrt(i) * 23,
          a = turn + i * GOLDEN + (n.seed % 31) * 0.008;
        n.x = g.x + Math.cos(a) * r;
        n.y = g.y + Math.sin(a) * r;
      });
    }
  }

  function seedLocal(nodes, focus) {
    if (!nodes.length) return;
    const root = focus || nodes.reduce((a, b) => (a.degree > b.degree ? a : b));
    const ordered = [],
      visited = new Set([root]),
      queue = [root];
    for (let i = 0; i < queue.length; i++) {
      for (const n of queue[i].adjacent) {
        if (!visited.has(n)) {
          visited.add(n);
          queue.push(n);
          ordered.push(n);
        }
      }
    }
    for (const n of nodes) if (!visited.has(n)) ordered.push(n);
    for (let i = 0; i < ordered.length; i++) {
      const n = ordered[i];
      const theta = i * GOLDEN - 0.55 + (n.seed % 67) * 0.004;
      const r = 92 + 22 * Math.sqrt(i) + (n.seed % 19);
      n.x = Math.cos(theta) * r;
      n.y = Math.sin(theta) * r;
    }
  }

  function relax(nodes, springs, focus, local, grabbed) {
    const cell = local ? 134 : 55;
    const grid = new Map();
    for (const n of nodes) {
      const cx = Math.floor(n.x / cell),
        cy = Math.floor(n.y / cell);
      const key = cx + cy * 100000;
      n.ax = ((n.cluster?.x || 0) - n.x) * (local ? 0.007 : 0.078);
      n.ay = ((n.cluster?.y || 0) - n.y) * (local ? 0.007 : 0.078);
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let x = cx - 1; x <= cx + 1; x++) {
          const bucket = grid.get(x + y * 100000);
          if (!bucket) continue;
          for (const b of bucket) {
            let dx = n.x - b.x,
              dy = n.y - b.y;
            if (dx === 0 && dy === 0) {
              dx = 0.3;
              dy = 0.2;
            }
            const dd = dx * dx + dy * dy;
            if (dd > cell * cell * 2) continue;
            const f = Math.min(1.6, (local ? 4500 : 1050) / (Math.max(40, dd) * Math.sqrt(dd)));
            n.ax += dx * f;
            n.ay += dy * f;
            b.ax -= dx * f;
            b.ay -= dy * f;
          }
        }
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(n);
    }
    for (const [a, b] of springs) {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy) || 0.01;
      const cross = !local && a.cluster !== b.cluster;
      const rest = local ? 106 : cross ? 160 : 42;
      const strength = cross ? (a.data.project_id === b.data.project_id ? 0.004 : 0.0005) : 0.065;
      const f = ((d - rest) / d) * strength;
      const fa = f / Math.sqrt(a.degree),
        fb = f / Math.sqrt(b.degree);
      a.ax += dx * fa;
      a.ay += dy * fa;
      b.ax -= dx * fb;
      b.ay -= dy * fb;
    }
    for (const n of nodes) {
      if (n === grabbed || (local && n === focus)) {
        n.vx = n.vy = 0;
        continue;
      }
      n.vx = clamp((n.vx + n.ax) * 0.67, -17, 17);
      n.vy = clamp((n.vy + n.ay) * 0.67, -17, 17);
      n.x += n.vx;
      n.y += n.vy;
    }
  }

  function mount(canvas, initial) {
    const ctx = canvas.getContext('2d');
    const options = { nodes: [], edges: [], showLabels: true, showArrows: false, ...initial };
    const { nodes, ids, edges, springs } = network(options);
    const lecturePath = (options.lecturePath || []).map(id => ids.get(id));
    const lectureNodes = new Set(lecturePath.filter(Boolean));
    const local = options.mode === 'ego' || options.mode === 'local';
    const focus = ids.get(String(options.focusId));
    let selected = ids.get(String(options.selectedId)) || (local ? focus : null);
    const useLocalLayout = (local && nodes.length < 180) || nodes.length <= 10;
    if (useLocalLayout) seedLocal(nodes, focus);
    else if (nodes.length)
      seedGlobal(nodes, springs, clamp((canvas.clientWidth || 1) / (canvas.clientHeight || 1), 0.7, 2));
    // Start from settled geometry even on a reduced-motion display.
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (let i = 0; i < (nodes.length > 450 ? 7 : 32); i++)
      relax(nodes, springs, focus, useLocalLayout, null);

    let width = 0,
      height = 0,
      dpr = 1,
      fitScale = 1,
      zoom = 1;
    let tx = 0,
      ty = 0,
      hovered = null,
      grabbed = null,
      frame = 0,
      remaining = reduced ? 0 : 39;
    let userMoved = false,
      disposed = false,
      hold = false;
    const labelCache = new Map();
    const byImportance = nodes.slice().sort((a, b) => b.degree - a.degree || a.seed - b.seed);
    const leads = [],
      projectSeen = new Set();
    for (const n of byImportance) {
      if (n.degree && !projectSeen.has(n.data.project_id)) {
        projectSeen.add(n.data.project_id);
        leads.push(n);
      }
    }
    const groups = [
      ['definition', 'concept'],
      ['theorem', 'proposition', 'lemma', 'corollary', 'claim'],
      ['convention', 'axiom'],
      ['paper', 'reading_note', 'method'],
      ['problem', 'conjecture', 'idea'],
      ['example', 'counterexample'],
    ];
    const subjects = new Map();
    for (const n of nodes) {
      const name = n.data.project_name || '';
      if (!name) continue;
      if (!subjects.has(name)) subjects.set(name, []);
      subjects.get(name).push(n);
    }
    const largeSubjects = [...subjects]
      .filter(([, items]) => items.length >= Math.max(12, nodes.length * 0.012))
      .sort((a, b) => b[1].length - a[1].length);
    let palette, dark;
    function readTheme() {
      dark = document.documentElement.dataset.colorMode === 'dark';
      palette = dark
        ? {
            groups: ['#9ab9cc', '#b4a1d7', '#ccacc4', '#8fb7af', '#d2aa80', '#9caac4'],
            node: '#a5a7b5',
            line: '#898b9e',
            text: '#d1d2dc',
            highlight: '#c6b2f4',
            paper: '#202127',
          }
        : {
            groups: ['#688ca6', '#8c83aa', '#a0849c', '#709988', '#b19270', '#8196ab'],
            node: '#9397a1',
            line: '#9ba0b0',
            text: '#494d5d',
            highlight: '#7256a5',
            paper: '#fafafa',
          };
    }
    readTheme();
    const themeObserver = new MutationObserver(() => {
      readTheme();
      invalidate();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-mode', 'data-theme'],
    });
    const gestures = new AbortController(),
      signal = gestures.signal;
    const listen = (event, handler, extra = {}) =>
      canvas.addEventListener(event, handler, { signal, ...extra });
    const points = new Map();
    const oldTouch = canvas.style.touchAction,
      oldCursor = canvas.style.cursor;
    const addedTab = !canvas.hasAttribute('tabindex'),
      addedLabel = !canvas.hasAttribute('aria-label');
    if (addedTab) canvas.tabIndex = 0;
    if (addedLabel)
      canvas.setAttribute(
        'aria-label',
        '知识图谱。方向键平移，加减号缩放，Home 适配画布，Enter 阅读选中条目。',
      );
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';

    function scale() {
      return fitScale * zoom;
    }
    function refit(notify = true) {
      let x1 = Infinity,
        y1 = Infinity,
        x2 = -Infinity,
        y2 = -Infinity;
      for (const n of nodes) {
        x1 = Math.min(x1, n.x);
        x2 = Math.max(x2, n.x);
        y1 = Math.min(y1, n.y);
        y2 = Math.max(y2, n.y);
      }
      if (!nodes.length) x1 = x2 = y1 = y2 = 0;
      const roomX = Math.min(100, width * 0.13),
        topInset = Math.max(68, Math.min(92, height * 0.16)),
        bottomInset = Math.min(56, height * 0.12);
      const cx = local && focus ? focus.x : (x1 + x2) / 2,
        cy = local && focus ? focus.y : (y1 + y2) / 2;
      const sx = (width - 2 * roomX) / Math.max(1, 2 * Math.max(cx - x1, x2 - cx)),
        sy = (height - topInset - bottomInset) / Math.max(1, 2 * Math.max(cy - y1, y2 - cy));
      fitScale = clamp(Math.min(sx, sy), 0.005, useLocalLayout ? 1.5 : 2.2);
      zoom = 1;
      tx = width / 2 - cx * fitScale;
      ty = topInset + (height - topInset - bottomInset) / 2 - cy * fitScale;
      if (notify) options.onZoom?.(zoom);
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const nextWidth = Math.max(1, rect.width),
        nextHeight = Math.max(1, rect.height);
      const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
      if (width === nextWidth && height === nextHeight && ratio === dpr) return;
      tx += (nextWidth - width) / 2;
      ty += (nextHeight - height) / 2;
      width = nextWidth;
      height = nextHeight;
      dpr = ratio;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      if (!userMoved) refit();
      invalidate();
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    function fit() {
      userMoved = false;
      refit();
      invalidate();
    }
    function zoomAt(factor, x = width / 2, y = height / 2) {
      if (!(factor > 0)) return;
      const next = clamp(zoom * factor, 0.16, 40),
        ratio = next / zoom;
      tx = x - (x - tx) * ratio;
      ty = y - (y - ty) * ratio;
      zoom = next;
      userMoved = true;
      options.onZoom?.(zoom);
      invalidate();
    }

    function dot(n) {
      const base = useLocalLayout
        ? 5.1 + 1.55 * Math.sqrt(n.degree)
        : 1.38 + Math.min(5, 0.49 * Math.sqrt(n.degree));
      const density = useLocalLayout
        ? 1
        : clamp(Math.sqrt((width * height) / Math.max(1, nodes.length)) / 18, 0.52, 1);
      return clamp(base * density * Math.pow(zoom, 0.39), useLocalLayout ? 2.8 : 0.68, 19);
    }
    function color(n) {
      const custom = n.data.color || options.colorFor?.(n.data);
      if (custom) return custom;
      const g = groups.findIndex((types) => types.includes(n.data.kind));
      return palette.groups[g] || palette.node;
    }

    function drawArrow(a, b, r, ink, size = 6) {
      const dx = b.sx - a.sx,
        dy = b.sy - a.sy,
        length = Math.hypot(dx, dy);
      if (length < r + 11) return;
      const ux = dx / length,
        uy = dy / length;
      const x = b.sx - ux * (r + 2),
        y = b.sy - uy * (r + 2);
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - ux * size - uy * size * 0.43, y - uy * size + ux * size * 0.43);
      ctx.lineTo(x - ux * size + uy * size * 0.43, y - uy * size - ux * size * 0.43);
      ctx.closePath();
      ctx.fill();
    }

    function label(n, maxWidth) {
      const key = n.id + '|' + maxWidth;
      if (labelCache.has(key)) return labelCache.get(key);
      const title = String(n.data.label || n.data.title || n.data.code || n.id)
        .replace(/\s+/g, ' ')
        .trim();
      let text = title;
      if (ctx.measureText(title).width > maxWidth) {
        const chars = Array.from(title);
        let low = 0,
          high = chars.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= maxWidth) low = mid;
          else high = mid - 1;
        }
        text = chars.slice(0, low).join('') + '…';
      }
      const value = [text, ctx.measureText(text).width];
      labelCache.set(key, value);
      return value;
    }

    function drawSubjectLabels(used) {
      ctx.font = '600 12px system-ui, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const [name, members] of largeSubjects.slice(0, width < 500 ? 5 : 8)) {
        let x = 0,
          y = 0;
        for (const n of members) {
          x += n.sx;
          y += n.sy;
        }
        x /= members.length;
        y /= members.length;
        let dx2 = 0,
          dy2 = 0;
        for (const n of members) {
          dx2 += (n.sx - x) ** 2;
          dy2 += (n.sy - y) ** 2;
        }
        const rx = Math.sqrt(dx2 / members.length) * 2.15 + 7,
          ry = Math.sqrt(dy2 / members.length) * 2.15 + 12;
        if (rx > width * 0.36 || ry > height * 0.4) continue;
        const maxWidth = width < 500 ? 116 : 188;
        const [text, tw] = label({ id: 'subject:' + name, data: { label: name } }, maxWidth);
        const w = tw + 11,
          h = 16;
        const places = [
          [x - w / 2, y - ry - h],
          [x - w / 2, y + ry],
          [x + rx, y - h / 2],
          [x - rx - w, y - h / 2],
          [x + rx * 0.6, y - ry * 0.65 - h],
          [x - rx * 0.6 - w, y + ry * 0.65],
        ];
        let best = null,
          score = Infinity;
        for (const [px, py] of places) {
          if (px < 4 || py < 4 || px + w > width - 4 || py + h > height - 4) continue;
          if (
            used.some((b) => px < b.x + b.w + 6 && px + w + 6 > b.x && py < b.y + b.h + 3 && py + h + 3 > b.y)
          )
            continue;
          let covered = 0;
          for (const n of nodes) {
            if (
              n.visible &&
              n.sx + n.radius > px - 2 &&
              n.sx - n.radius < px + w + 2 &&
              n.sy + n.radius > py - 2 &&
              n.sy - n.radius < py + h + 2
            )
              covered++;
          }
          if (covered < score) {
            score = covered;
            best = [px, py];
          }
          if (!covered) break;
        }
        if (!best || score > 4) continue;
        const [px, py] = best;
        ctx.strokeStyle = palette.paper;
        ctx.lineWidth = 4;
        ctx.strokeText(text, px + 10, py + h / 2);
        ctx.fillStyle = palette.text;
        ctx.fillText(text, px + 10, py + h / 2);
        ctx.beginPath();
        ctx.fillStyle = color(members[0]);
        ctx.arc(px + 3, py + h / 2, 2.5, 0, TAU);
        ctx.fill();
        used.push({ x: px, y: py, w, h });
      }
    }

    function drawLabels(active) {
      const neighbors = active ? [...active.adjacent].sort((a, b) => b.degree - a.degree) : [];
      const list = [active, selected, ...lectureNodes, ...neighbors, ...(local ? [] : leads), ...byImportance],
        seen = new Set(),
        used = [];
      const overview =
        !local && !lectureNodes.size &&
        nodes.length >= 120 &&
        largeSubjects.length >= 2 &&
        !active &&
        zoom < 1.8 &&
        options.showLabels !== false;
      if (overview) {
        ctx.globalAlpha = clamp((1.85 - zoom) / 0.45, 0.12, 1);
        drawSubjectLabels(used);
        ctx.globalAlpha = 1;
        if (zoom < 1.28 && used.length >= 2) return;
      }
      const budget =
        options.showLabels === false
          ? active
            ? 1
            : 0
          : clamp(
              Math.ceil(((width * height) / (useLocalLayout ? 15500 : 63000)) * Math.pow(zoom, 0.85)),
              4,
              useLocalLayout ? 55 : 100,
            );
      ctx.font = (useLocalLayout ? '13px' : '12px') + ' system-ui, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const n of list) {
        if (!n || seen.has(n) || used.length >= budget) continue;
        seen.add(n);
        const chosen = n === active || n === selected || (options.showLabels && lectureNodes.has(n));
        if (!n.visible || (options.showLabels === false && !chosen)) continue;
        if (active && !chosen && !active.adjacent.has(n) && !useLocalLayout) continue;
        if (
          !useLocalLayout &&
          !chosen &&
          !active &&
          ((n.degree < 2 && zoom < 2) || (n.degree < 5 && zoom < 0.7))
        )
          continue;
        const [text, w] = label(
          n,
          chosen
            ? Math.max(12, Math.min(240, width - 24))
            : useLocalLayout
              ? nodes.length <= 12
                ? 184
                : 138
              : 105,
        );
        const r = n.radius + 4,
          gap = 9,
          h = 15,
          minLabelY = 58;
        const placements = [
          [n.sx - w / 2, n.sy + r + 2],
          [n.sx - w / 2, n.sy - r - h - 2],
          [n.sx + r + 2, n.sy - h / 2],
          [n.sx - r - w - 2, n.sy - h / 2],
        ];
        if (local && focus && n !== focus) {
          const dx = n.sx - focus.sx,
            dy = n.sy - focus.sy;
          const side = Math.abs(dx) > 1.4 * Math.abs(dy) ? (dx > 0 ? 2 : 3) : dy > 0 ? 0 : 1;
          placements.unshift(...placements.splice(side, 1));
        }
        for (let [x, y] of placements) {
          if (chosen) x = clamp(x, 3, Math.max(3, width - w - 3));
          if (x < 2 || y < minLabelY || x + w > width - 2 || y + h > height - 2) continue;
          if (
            used.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + b.h + 3 && y + h + 3 > b.y)
          )
            continue;
          // Keep titles off nearby nodes as well as off one another at readable scales.
          if (
            nodes.length < 200 &&
            nodes.some(
              (v) =>
                v !== n &&
                v.visible &&
                v.sx + v.radius > x &&
                v.sx - v.radius < x + w &&
                v.sy + v.radius > y &&
                v.sy - v.radius < y + h,
            )
          )
            continue;
          ctx.strokeStyle = palette.paper;
          ctx.lineWidth = 3.5;
          ctx.globalAlpha = 0.85;
          ctx.strokeText(text, x, y + h / 2);
          ctx.globalAlpha = chosen ? 1 : overview ? 0.88 * clamp((zoom - 1.22) / 0.33, 0.1, 1) : 0.88;
          ctx.fillStyle = chosen ? palette.highlight : palette.text;
          ctx.fillText(text, x, y + h / 2);
          used.push({ x, y, w, h });
          break;
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawLecturePath() {
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.92;
      for (let i = 1; i < lecturePath.length; i++) {
        const a = lecturePath[i - 1], b = lecturePath[i];
        if (!a || !b || a === b) continue;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
        if (options.showArrows) drawArrow(a, b, b.radius, palette.highlight);
      }
      for (const node of lectureNodes) {
        if (!node.visible) continue;
        ctx.beginPath();
        ctx.arc(node.sx, node.sy, node.radius + 3, 0, TAU);
        ctx.stroke();
      }
    }

    function paint() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const s = scale(),
        active = hovered || selected;
      for (const n of nodes) {
        n.sx = n.x * s + tx;
        n.sy = n.y * s + ty;
        n.radius = dot(n);
        n.visible = n.sx >= -18 && n.sx <= width + 18 && n.sy >= -18 && n.sy <= height + 18;
      }
      ctx.lineCap = 'round';
      ctx.strokeStyle = palette.line;
      ctx.lineWidth = useLocalLayout ? 1.05 : 0.72;
      ctx.globalAlpha = active ? (useLocalLayout ? 0.33 : 0.15) : useLocalLayout ? 0.62 : 0.4;
      ctx.beginPath();
      for (const [a, b] of springs) {
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (active) {
        ctx.beginPath();
        ctx.strokeStyle = palette.highlight;
        ctx.globalAlpha = useLocalLayout ? 0.69 : 0.7;
        ctx.lineWidth = 1.25;
        for (const b of active.adjacent) {
          ctx.moveTo(active.sx, active.sy);
          ctx.lineTo(b.sx, b.sy);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (options.showArrows) {
        for (const { a, b, bidirectional } of edges) {
          if (!b.visible || a === b || (active && a !== active && b !== active)) continue;
          const compact = !active && !useLocalLayout && zoom < 2;
          if (compact && (Math.max(a.degree, b.degree) < 5 || Math.hypot(b.sx - a.sx, b.sy - a.sy) < 40))
            continue;
          const ink = active ? palette.highlight : palette.line;
          drawArrow(a, b, b.radius, ink, compact ? 3.5 : 6);
          if (bidirectional && a.visible) drawArrow(b, a, a.radius, ink, compact ? 3.5 : 6);
        }
      }
      for (const n of nodes) {
        if (!n.visible || n === active || n === selected) continue;
        ctx.globalAlpha = !active || active.adjacent.has(n) ? 0.96 : useLocalLayout ? 0.48 : 0.36;
        if (lectureNodes.size && !lectureNodes.has(n)) ctx.globalAlpha *= 0.4;
        ctx.fillStyle = color(n);
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.radius, 0, TAU);
        ctx.fill();
      }
      if (lectureNodes.size) drawLecturePath();
      for (const n of new Set([selected, active])) {
        if (!n?.visible) continue;
        ctx.fillStyle = palette.highlight;
        ctx.globalAlpha = 0.13;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.radius + 5.5, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, n.radius + 0.5, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      drawLabels(active);
    }
    function invalidate() {
      if (!disposed && !frame) frame = requestAnimationFrame(redraw);
    }
    function redraw() {
      frame = 0;
      if (disposed) return;
      if (remaining > 0 && !hold && !grabbed) {
        relax(nodes, springs, focus, useLocalLayout, null);
        remaining--;
        if (!remaining && !userMoved) refit(false);
      }
      paint();
      if (remaining > 0 && !hold && !grabbed) invalidate();
    }

    function position(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    function hitTest(p, touch = false) {
      let nearest = null,
        distance = Infinity;
      for (const n of nodes) {
        if (!n.visible) continue;
        const d = Math.hypot(p.x - n.sx, p.y - n.sy);
        if (d < Math.max(n.radius + 4, touch ? 15 : 7) && d < distance) {
          nearest = n;
          distance = d;
        }
      }
      return nearest;
    }
    function hover(n) {
      if (hovered === n) return;
      hovered = n;
      options.onHover?.(n?.id ?? null);
      canvas.style.cursor = n ? 'pointer' : 'grab';
      canvas.title = n ? [n.data.code, n.data.title].filter(Boolean).join(' · ') : '';
      invalidate();
    }
    function select(id, config = {}) {
      selected = ids.get(String(id)) || null;
      if (selected && config?.center) {
        userMoved = true;
        tx = width / 2 - selected.x * scale();
        ty = height / 2 - selected.y * scale();
      }
      invalidate();
    }

    let action = null,
      pinch = null,
      lastTap = null;
    function pair() {
      const [a, b] = points.values();
      return {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    }
    listen('pointerdown', (e) => {
      if (e.button !== 0) return;
      const p = position(e);
      points.set(e.pointerId, p);
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      hold = true;
      if (points.size >= 2) {
        pinch = pair();
        action = null;
        grabbed = null;
        lastTap = null;
        hover(null);
        return;
      }
      action = { start: p, prior: p, node: hitTest(p, e.pointerType === 'touch'), moved: false };
    });
    listen('pointermove', (e) => {
      const p = position(e);
      if (!points.has(e.pointerId)) {
        if (!points.size && e.pointerType !== 'touch') hover(hitTest(p));
        return;
      }
      points.set(e.pointerId, p);
      if (points.size >= 2 && pinch) {
        const next = pair();
        zoomAt(next.distance / pinch.distance, pinch.x, pinch.y);
        tx += next.x - pinch.x;
        ty += next.y - pinch.y;
        pinch = next;
        invalidate();
        return;
      }
      if (!action) return;
      if (!action.moved && Math.hypot(p.x - action.start.x, p.y - action.start.y) < 4) return;
      action.moved = true;
      userMoved = true;
      canvas.style.cursor = 'grabbing';
      if (action.node) {
        grabbed = action.node;
        grabbed.x += (p.x - action.prior.x) / scale();
        grabbed.y += (p.y - action.prior.y) / scale();
        grabbed.vx = grabbed.vy = 0;
      } else {
        tx += p.x - action.prior.x;
        ty += p.y - action.prior.y;
      }
      action.prior = p;
      invalidate();
    });
    function endPointer(e, cancelled = false) {
      if (!points.has(e.pointerId)) return;
      const p = position(e);
      points.delete(e.pointerId);
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (pinch) {
        if (points.size < 2) pinch = null;
        action = null;
      }
      if (!cancelled && action && !action.moved) {
        const n = action.node;
        const double =
          n &&
          lastTap?.id === n.id &&
          performance.now() - lastTap.time < 370 &&
          Math.hypot(lastTap.x - p.x, lastTap.y - p.y) < 9;
        select(n?.id);
        if (double) {
          lastTap = null;
          options.onOpen?.(n.id);
        } else {
          lastTap = n ? { id: n.id, time: performance.now(), ...p } : null;
          options.onSelect?.(n?.id ?? null);
        }
      }
      if (grabbed && !reduced) remaining = 24;
      action = null;
      grabbed = null;
      hold = points.size > 0;
      canvas.style.cursor = 'grab';
      hover(e.pointerType === 'touch' || cancelled ? null : hitTest(p));
      invalidate();
    }
    listen('pointerup', (e) => endPointer(e));
    listen('pointercancel', (e) => endPointer(e, true));
    listen('lostpointercapture', (e) => endPointer(e, true));
    listen('pointerleave', () => {
      if (!points.size) hover(null);
    });
    listen(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = position(e);
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1);
        zoomAt(Math.exp(clamp(-delta * 0.0018, -0.9, 0.9)), p.x, p.y);
        hover(null);
      },
      { passive: false },
    );
    listen('keydown', (e) => {
      const step = e.shiftKey ? 100 : 35;
      switch (e.key) {
        case '+':
        case '=':
          zoomAt(1.25);
          break;
        case '-':
        case '_':
          zoomAt(0.8);
          break;
        case 'Home':
        case '0':
          fit();
          break;
        case 'ArrowUp':
          ty += step;
          userMoved = true;
          break;
        case 'ArrowDown':
          ty -= step;
          userMoved = true;
          break;
        case 'ArrowLeft':
          tx += step;
          userMoved = true;
          break;
        case 'ArrowRight':
          tx -= step;
          userMoved = true;
          break;
        case 'Enter':
          if (selected) options.onOpen?.(selected.id);
          break;
        case 'Escape':
          select(null);
          hover(null);
          options.onSelect?.(null);
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
      invalidate();
    });
    resize();
    return {
      fit,
      zoomBy: zoomAt,
      select,
      setOptions(next = {}) {
        Object.assign(options, next);
        if (Object.hasOwn(next, 'selectedId')) select(next.selectedId);
        invalidate();
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(frame);
        gestures.abort();
        resizeObserver.disconnect();
        themeObserver.disconnect();
        canvas.style.touchAction = oldTouch;
        canvas.style.cursor = oldCursor;
        canvas.removeAttribute('title');
        if (addedTab) canvas.removeAttribute('tabindex');
        if (addedLabel) canvas.removeAttribute('aria-label');
      },
    };
  }
  window.ShirosGraphCanvas = { mount };
})();
