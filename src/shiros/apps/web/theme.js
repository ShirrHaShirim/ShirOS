/* Local appearance & custom palette engine; syncs compatible theme id with workspace preferences. */
(() => {
  'use strict';
  const I = window.ShirosI18n, ui = I.message;
  I.register({
    '藏书票': 'Ex libris',
    '蓝晒': 'Cyanotype',
    '拼版': 'Letterpress',
    '原色': 'Signature',
    '扁平': 'Flat',
    '新拟物': 'Neumorphic',
    '主题风格': 'Theme style',
    '显示模式': 'Display mode',
    '浅色': 'Light',
    '深色': 'Dark',
    '配色': 'Color palette',
    '自定义颜色': 'Custom colors',
    '主题色': 'Accent color',
    '背景色': 'Background color',
    '恢复默认配色': 'Reset colors',
    '自定义': 'Custom',
    '主题与调色': 'Theme & colors',
    '外观与主题': 'Appearance & theme',
    '后退': 'Back',
    '前进': 'Forward',
    '后退 (Alt+←)': 'Back (Alt+←)',
    '前进 (Alt+→)': 'Forward (Alt+→)',
    '浏览历史': 'Navigation history',
    '当前位置': 'Current location',
    '切换侧栏': 'Toggle sidebar',
    '扁平 · 浅色': 'Flat · Light',
    '扁平 · 深色': 'Flat · Dark',
    '新拟物 · 浅色': 'Neumorphic · Light',
    '新拟物 · 深色': 'Neumorphic · Dark',
  });

  const STORAGE_KEY = 'shiros-appearance-v2';
  const LEGACY_KEY = 'shiros-theme';

  const STYLES = {
    folio: '藏书票', cyanotype: '蓝晒', studio: '拼版', flat: '扁平', neumorphic: '新拟物',
  };
  // [accent, canvas] for each print's signature palette. Additional inks are shared.
  const PRINTS = {
    folio: { light: ['#243fc0', '#f8f7f1'], dark: ['#a6baff', '#181920'] },
    cyanotype: { light: ['#1639ca', '#edf4ff'], dark: ['#91d7ff', '#081c46'] },
    studio: { light: ['#a02c2e', '#f6f0df'], dark: ['#ffac83', '#24201f'] },
  };
  const PRESETS = {
    lapis: {
      label: '蓝色',
      light: { accent: '#315a99', flatCanvas: '#f8f8f6', neuCanvas: '#e8ebee' },
      dark:  { accent: '#95b6ed', flatCanvas: '#16181c', neuCanvas: '#24282e' },
    },
    forest: {
      label: '绿色',
      light: { accent: '#2b6a52', flatCanvas: '#f4f7f5', neuCanvas: '#edf2ef' },
      dark:  { accent: '#58a889', flatCanvas: '#121816', neuCanvas: '#1a221f' },
    },
    crimson: {
      label: '红色',
      light: { accent: '#963d4e', flatCanvas: '#f8f4f2', neuCanvas: '#f2ecea' },
      dark:  { accent: '#d47486', flatCanvas: '#191416', neuCanvas: '#231c1f' },
    },
    amber: {
      label: '橙色',
      light: { accent: '#a86220', flatCanvas: '#f8f5ef', neuCanvas: '#f2ede5' },
      dark:  { accent: '#deb841', flatCanvas: '#181612', neuCanvas: '#221f1a' },
    },
    plum: {
      label: '紫色',
      light: { accent: '#6d4c88', flatCanvas: '#f6f4f9', neuCanvas: '#efeef4' },
      dark:  { accent: '#a784c4', flatCanvas: '#16141b', neuCanvas: '#201c27' },
    },
    ink: {
      label: '灰色',
      light: { accent: '#2f353d', flatCanvas: '#f5f6f8', neuCanvas: '#eff1f4' },
      dark:  { accent: '#d5dbe3', flatCanvas: '#141517', neuCanvas: '#1d1f23' },
    },
  };

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function hexToRgb(hex) {
    const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : (clean.length === 6 ? clean : '3563a6');
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex([r, g, b]) {
    return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }

  function mixRgb(c1, c2, weight = 0.5) {
    const w = clamp(weight, 0, 1);
    return [
      c1[0] * (1 - w) + c2[0] * w,
      c1[1] * (1 - w) + c2[1] * w,
      c1[2] * (1 - w) + c2[2] * w,
    ];
  }

  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h * 360, s * 100, l * 100];
  }

  function hslToRgb([h, s, l]) {
    h = ((h % 360) + 360) % 360 / 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
  }

  function relativeLuminance([r, g, b]) {
    const chan = c => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
  }

  function isValidHex(v) {
    return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
  }

  function defaultColors(style, mode, presetKey) {
    if (presetKey === 'lapis' && PRINTS[style]) {
      const [accent, canvas] = PRINTS[style][mode];
      return { accent, canvas };
    }
    const p = PRESETS[presetKey] || PRESETS.lapis;
    const variant = mode === 'dark' ? p.dark : p.light;
    return {
      accent: variant.accent,
      canvas: style === 'neumorphic' ? variant.neuCanvas : variant.flatCanvas,
    };
  }

  function stateFromLegacy(legacyId) {
    if (legacyId === 'neumorphic') {
      const d = defaultColors('neumorphic', 'light', 'lapis');
      return { style: 'neumorphic', mode: 'light', preset: 'lapis', accent: d.accent, canvas: d.canvas, custom: false };
    }
    if (legacyId === 'graphite') {
      const d = defaultColors('flat', 'dark', 'lapis');
      return { style: 'flat', mode: 'dark', preset: 'lapis', accent: d.accent, canvas: d.canvas, custom: false };
    }
    const d = defaultColors('folio', 'light', 'lapis');
    return { style: 'folio', mode: 'light', preset: 'lapis', accent: d.accent, canvas: d.canvas, custom: false };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return stateFromLegacy('white');
    const style = Object.hasOwn(STYLES, raw.style) ? raw.style : 'folio';
    const mode = raw.mode === 'dark' ? 'dark' : 'light';
    const preset = Object.hasOwn(PRESETS, raw.preset) ? raw.preset : 'lapis';
    const defaults = defaultColors(style, mode, preset);
    const custom = Boolean(raw.custom);
    const accent = custom && isValidHex(raw.accent) ? raw.accent.toLowerCase() : defaults.accent;
    const canvas = custom && isValidHex(raw.canvas) ? raw.canvas.toLowerCase() : defaults.canvas;
    const other = mode === 'dark' ? 'light' : 'dark';
    const canvases = custom ? { [mode]: canvas } : {};
    if (custom && isValidHex(raw.canvases?.[other])) canvases[other] = raw.canvases[other];
    return { style, mode, preset, accent, canvas, custom, canvases };
  }

  function legacyThemeId(state) {
    if (state.style === 'neumorphic') return 'neumorphic';
    return state.mode === 'dark' ? 'graphite' : 'white';
  }

  let state = stateFromLegacy('white');
  try {
    const savedV2 = localStorage.getItem(STORAGE_KEY);
    if (savedV2) {
      state = normalizeState(JSON.parse(savedV2));
    } else {
      const savedLegacy = localStorage.getItem(LEGACY_KEY);
      if (savedLegacy) state = stateFromLegacy(savedLegacy);
    }
  } catch (_) {}

  function computeTokens(current) {
    const isNeu = current.style === 'neumorphic';
    const isDark = current.mode === 'dark';
    const accentRgb = hexToRgb(current.accent);
    const [accentH, accentS, accentL] = rgbToHsl(accentRgb);
    let canvasRgb = hexToRgb(current.canvas);
    let [canvasH, canvasS, canvasL] = rgbToHsl(canvasRgb);

    if (isNeu) {
      // Neumorphism requires headroom above and below canvas luminance for dual shadows
      canvasL = isDark ? clamp(canvasL, 11, 24) : clamp(canvasL, 84, 94);
      canvasRgb = hslToRgb([canvasH, canvasS, canvasL]);
    } else {
      canvasL = isDark ? clamp(canvasL, 6, 22) : clamp(canvasL, 88, 100);
      canvasRgb = hslToRgb([canvasH, canvasS, canvasL]);
    }

    const canvasHex = rgbToHex(canvasRgb);
    let paperRgb, softRgb, sidebarRgb, lineRgb, inkRgb, mutedRgb, sidebarInkRgb;

    if (isDark) {
      inkRgb = hslToRgb([accentH, Math.min(18, accentS * 0.25), 93]);
      mutedRgb = hslToRgb([accentH, Math.min(14, accentS * 0.2), 72]);
      sidebarInkRgb = hslToRgb([accentH, Math.min(16, accentS * 0.22), 82]);
      if (isNeu) {
        paperRgb = mixRgb(canvasRgb, [255, 255, 255], 0.04);
        sidebarRgb = canvasRgb;
        softRgb = hslToRgb([canvasH, canvasS, Math.max(6, canvasL - 3.2)]);
        lineRgb = mixRgb(canvasRgb, inkRgb, 0.12);
      } else {
        paperRgb = hslToRgb([canvasH, canvasS, Math.min(30, canvasL + 4.2)]);
        softRgb = hslToRgb([canvasH, canvasS, Math.min(34, canvasL + 7.5)]);
        sidebarRgb = hslToRgb([canvasH, canvasS, Math.min(28, canvasL + 2.2)]);
        lineRgb = mixRgb(paperRgb, inkRgb, 0.14);
      }
    } else {
      inkRgb = hslToRgb([accentH, Math.min(24, accentS * 0.35), 16]);
      mutedRgb = hslToRgb([accentH, Math.min(15, accentS * 0.25), 39]);
      sidebarInkRgb = hslToRgb([accentH, Math.min(20, accentS * 0.3), 32]);
      if (isNeu) {
        paperRgb = mixRgb(canvasRgb, [255, 255, 255], 0.40);
        sidebarRgb = canvasRgb;
        softRgb = hslToRgb([canvasH, canvasS, Math.max(74, canvasL - 4)]);
        lineRgb = mixRgb(canvasRgb, inkRgb, 0.11);
      } else {
        paperRgb = mixRgb(canvasRgb, [255, 255, 255], 0.82);
        softRgb = mixRgb(canvasRgb, accentRgb, 0.045);
        sidebarRgb = mixRgb(canvasRgb, [255, 255, 255], 0.42);
        lineRgb = mixRgb(canvasRgb, inkRgb, 0.12);
      }
    }

    const accentDarkRgb = isDark
      ? hslToRgb([accentH, accentS, clamp(accentL - 12, 18, 82)])
      : hslToRgb([accentH, accentS, clamp(accentL - 11, 14, 75)]);
    const accentSoftRgb = mixRgb(paperRgb, accentRgb, isDark ? 0.20 : 0.12);
    const surfaces = [paperRgb, canvasRgb, softRgb, accentSoftRgb];
    const action = textInk(accentRgb, surfaces, true);
    const accentLum = relativeLuminance(hexToRgb(action));
    const darkInkLum = relativeLuminance([18, 22, 31]);
    const accentContrast = (accentLum + 0.05) / (darkInkLum + 0.05) > 1.05 / (accentLum + 0.05) ? '#12161f' : '#ffffff';

    const coverARgb = mixRgb(paperRgb, accentRgb, isDark ? 0.22 : 0.16);
    const coverBRgb = mixRgb(paperRgb, accentRgb, isDark ? 0.55 : 0.48);
    const dangerHex = isDark ? '#ee8c8c' : '#b44148';

    // Neumorphic directional shadow colors derived from actual surface color
    const neuDarkRgb = isDark
      ? hslToRgb([canvasH, clamp(canvasS + 5, 0, 100), Math.max(2, canvasL - 9.5)])
      : hslToRgb([canvasH, clamp(canvasS + 5, 0, 100), Math.max(66, canvasL - 12.5)]);
    const neuLightRgb = isDark
      ? hslToRgb([canvasH, Math.max(0, canvasS - 2), Math.min(44, canvasL + 8.5)])
      : hslToRgb([canvasH, Math.max(0, canvasS - 4), Math.min(100, canvasL + 9.5)]);

    const neuDarkHex = rgbToHex(neuDarkRgb);
    const neuLightHex = rgbToHex(neuLightRgb);

    const shadow = isNeu
      ? `5px 6px 14px ${neuDarkHex}b8, -4px -4px 12px ${neuLightHex}ba`
      : (isDark ? '0 8px 24px rgba(0, 0, 0, 0.32)' : '0 4px 16px rgba(18, 28, 45, 0.05)');
    const neuSmall = isNeu
      ? `2px 3px 5px ${neuDarkHex}b5, -2px -2px 4px ${neuLightHex}c9`
      : shadow;
    const neuInset = isNeu
      ? `inset 2px 2px 5px ${neuDarkHex}bd, inset -2px -2px 4px ${neuLightHex}c2`
      : 'none';
    const neuBorder = isNeu
      ? (isDark ? 'rgba(255, 255, 255, 0.075)' : 'rgba(255, 255, 255, 0.72)')
      : rgbToHex(lineRgb);

    // Constrain the foreground on each surface, keeping custom fill colours intact.
    function textInk(foreground, surfaces, includeTints = false) {
      const target = isDark ? [255,255,255] : [0,0,0];
      let color = foreground;
      for (let i = 0; i < 24; i++) {
        const fg = relativeLuminance(color) + 0.05;
        const samples = includeTints ? [...surfaces, mixRgb(paperRgb, color, isDark ? 0.21 : 0.16)] : surfaces;
        if (samples.every(s => {
          const bg = relativeLuminance(s) + 0.05;
          return Math.max(fg, bg) / Math.min(fg, bg) >= 4.56;
        })) break;
        color = mixRgb(color, target, 0.1);
      }
      return rgbToHex(color);
    }
    return {
      '--action-ink': action,
      '--accent-raw': current.accent,
      '--canvas': canvasHex,
      '--paper': rgbToHex(paperRgb),
      '--soft': rgbToHex(softRgb),
      '--sidebar': rgbToHex(sidebarRgb),
      '--sidebar-ink': rgbToHex(sidebarInkRgb),
      '--ink': rgbToHex(inkRgb),
      '--muted': textInk(mutedRgb, [paperRgb,canvasRgb,softRgb]),
      '--line': rgbToHex(lineRgb),
      '--accent': action,
      '--accent-dark': textInk(accentDarkRgb, surfaces),
      '--accent-soft': rgbToHex(accentSoftRgb),
      '--accent-contrast': accentContrast,
      '--cover-a': rgbToHex(coverARgb),
      '--cover-b': rgbToHex(coverBRgb),
      '--danger': dangerHex,
      '--green': action,
      '--green-dark': textInk(accentDarkRgb, surfaces),
      '--green-soft': rgbToHex(accentSoftRgb),
      '--surface': rgbToHex(paperRgb),
      '--border': rgbToHex(lineRgb),
      '--neu-dark': neuDarkHex,
      '--neu-light': neuLightHex,
      '--shadow': shadow,
      '--neu-small': neuSmall,
      '--neu-inset': neuInset,
      '--neu-border': neuBorder,
      '--radius': ({studio:'3px', cyanotype:'4px', neumorphic:'12px'})[current.style] || '7px',
    };
  }

  function applyState(next, persistLocal = true) {
    state = normalizeState(next);
    const root = document.documentElement;
    const legacy = legacyThemeId(state);
    root.dataset.theme = legacy;
    root.dataset.themeStyle = state.style;
    root.dataset.colorMode = state.mode;
    root.dataset.colorPreset = state.custom ? 'custom' : state.preset;
    root.style.colorScheme = state.mode;

    const tokens = computeTokens(state);
    for (const [prop, val] of Object.entries(tokens)) {
      root.style.setProperty(prop, val);
    }

    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) metaScheme.setAttribute('content', state.mode);

    if (persistLocal) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        localStorage.setItem(LEGACY_KEY, legacy);
      } catch (_) {}
    }
    syncTopbarBadge();
    document.dispatchEvent(new CustomEvent('shiros-appearance-changed', { detail: { ...state, legacy } }));
  }

  function syncTopbarBadge() {
    const labelNode = document.getElementById('topbar-theme-label');
    const dotNode = document.querySelector('.topbar-theme-dot');
    if (labelNode) {
      I.text(labelNode, ui(STYLES[state.style]));
    }
    if (dotNode) {
      dotNode.style.background = state.accent;
    }
  }

  // Apply immediately on script load to prevent FOUC
  applyState(state, false);

  let changed = 0, writes = Promise.resolve();
  async function preference(value = {}) {
    const response = await fetch('/ui-api/preferences/theme', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '',
      },
      body: JSON.stringify(value),
    });
    if (!response.ok) throw new Error(ui('主题偏好未保存，请重试。'));
    return response.json();
  }

  function saveToServer(statusNode) {
    changed++;
    const legacy = legacyThemeId(state);
    if (statusNode) I.text(statusNode, ui('正在保存主题…'));
    writes = writes.catch(() => {}).then(() => preference({ theme: legacy }));
    writes.then(
      () => { if (statusNode) I.text(statusNode, ui('主题已保存')); },
      error => { if (statusNode) I.text(statusNode, error.message); }
    );
  }

  function renderAppearanceControls(container, statusNode) {
    const host = document.createElement('div');
    host.className = 'appearance-studio';

    // 1. Theme style
    const styleGroup = document.createElement('div');
    styleGroup.className = 'appearance-group';
    const styleTitle = document.createElement('div');
    styleTitle.className = 'appearance-group-label';
    I.text(styleTitle, ui('主题风格'));
    const choices = document.createElement('div');
    choices.className = 'theme-choices';
    choices.setAttribute('role', 'radiogroup');
    I.attribute(choices, 'aria-label', ui('主题风格'));

    const styleDefs = Object.entries(STYLES);
    const styleButtons = new Map();
    for (const [id, name] of styleDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.palette = id;
      btn.dataset.themeStyleChoice = id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(state.style === id));
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch theme-swatch-' + id;
      const previewCard = document.createElement('span');
      previewCard.className = 'theme-swatch-card';
      const previewPill = document.createElement('span');
      previewPill.className = 'theme-swatch-pill';
      swatch.append(previewCard, previewPill);
      const label = document.createElement('strong');
      I.text(label, ui(name));
      btn.append(swatch, label);
      btn.addEventListener('click', () => {
        const nextColors = state.custom
          ? { accent: state.accent, canvas: state.canvas }
          : defaultColors(id, state.mode, state.preset);
        applyState({ ...state, style: id, ...nextColors });
        refreshUI();
        saveToServer(statusNode);
      });
      styleButtons.set(id, btn);
      choices.append(btn);
    }
    styleGroup.append(styleTitle, choices);

    // 2. Light / Dark Mode Switch
    const modeGroup = document.createElement('div');
    modeGroup.className = 'appearance-group appearance-row-inline';
    const modeTitle = document.createElement('div');
    modeTitle.className = 'appearance-group-label';
    I.text(modeTitle, ui('显示模式'));
    const modeSeg = document.createElement('div');
    modeSeg.className = 'appearance-segmented';
    modeSeg.setAttribute('role', 'radiogroup');
    I.attribute(modeSeg, 'aria-label', ui('显示模式'));
    const modeButtons = new Map();
    for (const [id, labelText, iconGlyph] of [['light', '浅色', '☀'], ['dark', '深色', '☾']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.colorModeChoice = id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(state.mode === id));
      const icon = document.createElement('span');
      icon.className = 'appearance-mode-icon';
      icon.textContent = iconGlyph;
      icon.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      I.text(text, ui(labelText));
      btn.append(icon, text);
      btn.addEventListener('click', () => {
        const nextColors = defaultColors(state.style, id, state.preset);
        applyState({
          ...state,
          mode: id,
          accent: state.custom ? state.accent : nextColors.accent,
          canvas: (state.custom && state.canvases[id]) || nextColors.canvas,
        });
        refreshUI();
        saveToServer(statusNode);
      });
      modeButtons.set(id, btn);
      modeSeg.append(btn);
    }
    modeGroup.append(modeTitle, modeSeg);

    // 3. Curated Color Presets
    const presetGroup = document.createElement('div');
    presetGroup.className = 'appearance-group';
    const presetTitle = document.createElement('div');
    presetTitle.className = 'appearance-group-label';
    I.text(presetTitle, ui('配色'));
    const presetGrid = document.createElement('div');
    presetGrid.className = 'appearance-presets';
    presetGrid.setAttribute('role', 'radiogroup');
    I.attribute(presetGrid, 'aria-label', ui('配色'));
    const presetButtons = new Map();
    for (const [key, def] of Object.entries(PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'appearance-preset-chip';
      btn.dataset.colorPreset = key;
      btn.setAttribute('role', 'radio');
      const dot = document.createElement('span');
      dot.className = 'appearance-preset-dot';
      dot.style.background = def.light.accent;
      const name = document.createElement('span');
      I.text(name, ui(def.label));
      btn.append(dot, name);
      btn.addEventListener('click', () => {
        const nextColors = defaultColors(state.style, state.mode, key);
        applyState({
          ...state,
          preset: key,
          custom: false,
          accent: nextColors.accent,
          canvas: nextColors.canvas,
        });
        refreshUI();
        saveToServer(statusNode);
      });
      presetButtons.set(key, btn);
      presetGrid.append(btn);
    }
    presetGroup.append(presetTitle, presetGrid);

    // 4. Custom Color Pickers (Accent & Surface/Canvas)
    const customGroup = document.createElement('div');
    customGroup.className = 'appearance-group';
    const customHeader = document.createElement('div');
    customHeader.className = 'appearance-custom-header';
    const customTitle = document.createElement('div');
    customTitle.className = 'appearance-group-label';
    I.text(customTitle, ui('自定义颜色'));
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'appearance-reset-btn';
    I.text(resetBtn, ui('恢复默认配色'));
    customHeader.append(customTitle, resetBtn);

    const pickersRow = document.createElement('div');
    pickersRow.className = 'appearance-pickers';

    function makeColorControl(labelText, propKey) {
      const wrap = document.createElement('label');
      wrap.className = 'appearance-color-control';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'appearance-color-name';
      I.text(titleSpan, ui(labelText));
      const right = document.createElement('span');
      right.className = 'appearance-color-well';
      const hexCode = document.createElement('code');
      hexCode.className = 'appearance-color-hex';
      const input = document.createElement('input');
      input.type = 'color';
      input.className = 'appearance-color-input';
      input.dataset.colorProp = propKey;
      I.attribute(input, 'aria-label', ui(labelText));
      input.addEventListener('input', () => {
        applyState({
          ...state,
          custom: true,
          [propKey]: input.value.toLowerCase(),
        });
        refreshUI();
      });
      input.addEventListener('change', () => {
        saveToServer(statusNode);
      });
      right.append(hexCode, input);
      wrap.append(titleSpan, right);
      return { wrap, input, hexCode };
    }

    const accentCtrl = makeColorControl('主题色', 'accent');
    const canvasCtrl = makeColorControl('背景色', 'canvas');
    pickersRow.append(accentCtrl.wrap, canvasCtrl.wrap);

    resetBtn.addEventListener('click', () => {
      const nextColors = defaultColors(state.style, state.mode, state.preset);
      applyState({
        ...state,
        custom: false,
        accent: nextColors.accent,
        canvas: nextColors.canvas,
      });
      refreshUI();
      saveToServer(statusNode);
    });

    customGroup.append(customHeader, pickersRow);
    host.append(styleGroup, modeGroup, presetGroup, customGroup);
    container.append(host);

    function refreshUI() {
      for (const [id, btn] of styleButtons) {
        btn.setAttribute('aria-checked', String(state.style === id));
      }
      for (const [id, btn] of modeButtons) {
        btn.setAttribute('aria-checked', String(state.mode === id));
      }
      for (const [key, btn] of presetButtons) {
        const def = PRESETS[key];
        const dot = btn.querySelector('.appearance-preset-dot');
        if (dot) dot.style.background = defaultColors(state.style, state.mode, key).accent;
        if (key === 'lapis') I.text(btn.lastChild, ui(PRINTS[state.style] ? '原色' : def.label));
        btn.setAttribute('aria-checked', String(!state.custom && state.preset === key));
      }
      accentCtrl.input.value = state.accent;
      accentCtrl.hexCode.textContent = state.accent.toUpperCase();
      canvasCtrl.input.value = state.canvas;
      canvasCtrl.hexCode.textContent = state.canvas.toUpperCase();
      resetBtn.hidden = !state.custom;
      for (const group of [choices, modeSeg, presetGrid]) {
        const active = group.querySelector('[aria-checked=true]') || group.firstElementChild;
        for (const option of group.children) option.tabIndex = option === active ? 0 : -1;
      }
    }

    host.addEventListener('keydown', event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const option = event.target.closest('[role=radio]');
      if (!option) return;
      const items = Array.from(option.parentElement.children);
      const i = items.indexOf(option);
      const next = {Home:0, End:items.length-1, ArrowLeft:i-1, ArrowUp:i-1, ArrowRight:i+1, ArrowDown:i+1}[event.key];
      if (typeof next !== 'number') return;
      event.preventDefault();
      const item = items[(next + items.length) % items.length];
      item.click();
      item.focus();
    });
    refreshUI();
    host.addEventListener('refresh-appearance', refreshUI);
    return host;
  }

  document.addEventListener('shiros-appearance-changed', () => {
    document.querySelectorAll('.appearance-studio').forEach(host => host.dispatchEvent(new Event('refresh-appearance')));
  });
  let hideTheme = null;
  function toggleQuickPopover(anchor) {
    if (hideTheme) { hideTheme(); return; }
    const pop = document.createElement('div');
    pop.className = 'topbar-theme-popover';
    pop.setAttribute('role', 'dialog');
    I.attribute(pop, 'aria-label', ui('外观与主题'));
    const head = document.createElement('div');
    head.className = 'topbar-theme-popover-head';
    const title = document.createElement('strong');
    I.text(title, ui('外观与主题'));
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'topbar-popover-close';
    closeBtn.textContent = '×';
    I.attribute(closeBtn, 'aria-label', ui('关闭'));
    const status = document.createElement('small');
    status.className = 'topbar-theme-status';
    status.setAttribute('role', 'status');
    head.append(title, status, closeBtn);
    pop.append(head);
    renderAppearanceControls(pop, status);
    document.body.append(pop);
    pop.id = 'theme-quick-options';
    anchor?.setAttribute('aria-controls', pop.id);
    anchor?.setAttribute('aria-expanded', 'true');

    const position = () => {
      if (!anchor || !pop.isConnected) return;
      const r = anchor.getBoundingClientRect();
      const w = pop.offsetWidth || 340;
      pop.style.maxHeight = Math.max(120, innerHeight - r.bottom - 20) + 'px';
      const h = pop.offsetHeight;
      pop.style.left = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)) + 'px';
      pop.style.top = Math.max(12, Math.min(r.bottom + 8, innerHeight - h - 12)) + 'px';
    };
    position();

    const close = () => {
      pop.remove();
      hideTheme = null;
      anchor?.removeAttribute('aria-controls');
      anchor?.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onOutside, true);
      watcher.disconnect();
      window.removeEventListener('resize', position);
    };
    const onOutside = (e) => {
      if (!pop.contains(e.target) && (!anchor || !anchor.contains(e.target))) close();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        anchor?.focus();
      }
    };
    closeBtn.onclick = () => { close(); anchor?.focus(); };
    hideTheme = close;
    const watcher = new ResizeObserver(position);
    watcher.observe(pop);
    document.addEventListener('focusin', onOutside, true);
    pop.querySelector('[aria-checked=true]')?.focus({preventScroll:true});
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', position);
  }

  document.addEventListener('DOMContentLoaded', () => {
    syncTopbarBadge();
    const trigger = document.getElementById('desktop-settings-open');
    const topThemeBtn = document.getElementById('topbar-theme-open');
    const topSettingsBtn = document.getElementById('topbar-settings-open');

    if (topThemeBtn) {
      topThemeBtn.setAttribute('aria-haspopup', 'dialog');
      topThemeBtn.setAttribute('aria-expanded', 'false');
      topThemeBtn.addEventListener('click', () => toggleQuickPopover(topThemeBtn));
    }
    if (topSettingsBtn) {
      topSettingsBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('shiros-desktop-settings'));
      });
    }

    if (document.documentElement.hasAttribute('data-private-appearance')) {
      const fromNative = new URLSearchParams(location.search).get('appearance') === 'native';
      let themeRequest = 0;
      async function followAppearance() {
        const request = ++themeRequest;
        const local = !fromNative && localStorage.getItem(STORAGE_KEY);
        if (local) {
          try { applyState(JSON.parse(local), false); return; } catch (_) {}
        }
        try {
          const source = !fromNative && sessionStorage.getItem('shiros-token') ? 'web' : 'desktop';
          const response = await fetch('/private-appearance?source=' + source, {cache:'no-store'});
          if (!response.ok) return;
          const saved = await response.json();
          if (request !== themeRequest) return;
          const fallback = fromNative ? 'white' : localStorage.getItem(LEGACY_KEY);
          applyState(saved.mode ? {...saved, preset:Object.keys(PRESETS)[saved.hue]}
            : stateFromLegacy(fallback), false);
        } catch (_) {}
      }
      followAppearance();
      window.addEventListener('focus', followAppearance);
      window.addEventListener('storage', event => {
        if (event.key === STORAGE_KEY || event.key === LEGACY_KEY || event.key === null) followAppearance();
      });
      return;
    }

    // The originating workspace already persisted the preference. Other
    // windows and tabs only repaint and never write the change back.
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        applyState(JSON.parse(event.newValue), false);
        changed++;
      } catch (_) {}
    });
    const hadLocalV2 = Boolean(localStorage.getItem(STORAGE_KEY));
    preference()
      .then(saved => {
        if (changed) return;
        if (saved.saved && !hadLocalV2) {
          applyState(stateFromLegacy(saved.theme));
        } else if (!saved.saved && legacyThemeId(state) !== 'white') {
          writes = preference({ theme: legacyThemeId(state) });
        }
      })
      .catch(() => {
        if (trigger) I.attribute(trigger, 'title', ui('主题偏好读取失败，当前只使用本机缓存'));
      });

    document.addEventListener('shiros-theme-render', event => {
      renderAppearanceControls(event.detail.container, event.detail.status);
    });
  });

  window.ShirosTheme = {
    getState: () => ({ ...state }),
    setState: (next) => { applyState({ ...state, ...next }); saveToServer(); },
    presets: PRESETS,
  };
})();
