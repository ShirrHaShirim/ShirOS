import {el,button} from './inspection.mjs';
import {LIMITS} from './core.mjs';

const highlight = /(#[^\n]*|--[^\n]*|\/\/[^\n]*)|(^[ \t]*(?:cell|arrow|assume|import|let|have|require|check|prove|def|return|theorem|family|commonCandidate|witness|producer|faceSpectrum|faceComparison|state|tail|root|read|spectrumTable|left|right|forbid|wordLevel|branches|initialNonbasic|word|pair|allAxes|select|test|same|different|congruent|basicRepresentatives|orbitPresentation|presentation|orbitInput|orbit|table|root|phase|rank|row|sequence|prefix|block|step|eliminate|decide|source|target|name|comparison|endpoints|strict|admit|show|end|apply|standard|tree|law|corule|spectrum|use|main|箭胞|箭|假设|记|检查|证明|分离|比较|定理|结论|结束|代入|比较筒|标准逆|逆树)(?=\s|$))|(\b(?:cell|cells|solve|scan|arrow|bridge|findArrow|classifyArrow|hasArrow|noArrow|along|varying|classify|source|target|identity|compose|frame|reverse|parallel|boundary|formed|separate|compare|node|side|cylinder|refl|given|auto|trans|symm|mapSource|mapTarget|mapIdentity|mapCompose|(?:source|target)(?:Identity|Globular|Compose)|[stI])(?=\s*\()|[\p{L}_][\p{L}\p{Mn}\p{Nd}_]*(?=\s*\()|[∘@]_?[₀-₉0-9]*|:=|<=|==|->|=>|[∥≢≡→⇒↓=]|!=|\|\|)|(\b(?:k|g|start|step|layer|candidates|n|axis|times|dim|left|right|same)(?==)|\b(?:by|at|via|both|sep|graded|lazy|cut|heads|mains|closed|full|ordinary|universal|conditions|minimum|member|exact|complete)\b|\b[0-9]+\b)/gu;
function color(line, raw) {
  let i = 0;
  for (const hit of raw.matchAll(highlight)) {
    if (hit.index > i) line.append(raw.slice(i,hit.index));
    line.append(el('span',hit[1] ? 'comment' : hit[2] ? 'keyword' : hit[3] ? 'operator' : 'param',hit[0]));
    i = hit.index + hit[0].length;
  }
  if (i < raw.length) line.append(raw.slice(i));
  if (!raw) line.append('\u200b');
}

export function editor(onEdit,onRun,onSave) {
  const panel = el('div','editor');
  const strip = el('div','symbols'), position = el('span','position');
  const surface = el('div','source'), gutter = el('div','gutter');
  const layer = el('div','layers'), mirror = el('pre','paint'), input = el('textarea','input');
  input.id = 'shirlean-source';
  input.setAttribute('aria-label','ShirLean 源稿');
  input.setAttribute('autocapitalize','off');
  input.autocomplete = 'off'; input.spellcheck = false; input.wrap = 'off';
  input.maxLength = LIMITS.source;
  input.placeholder = 'let A, B = cells()\nlet f = arrow(A, B)\nprove source(f) == A';
  gutter.setAttribute('aria-hidden','true');
  mirror.setAttribute('aria-hidden','true');
  layer.append(mirror,input);
  surface.append(gutter,layer);
  let selected = 0, error = 0;
  function sync() {
    mirror.scrollLeft = input.scrollLeft;
    mirror.scrollTop = input.scrollTop;
    gutter.scrollTop = input.scrollTop;
  }
  function mark(line) {
    if (selected === line) return;
    for (const base of [gutter,mirror]) {
      base.children[selected-1]?.classList.remove('sl-here');
      base.children[line-1]?.classList.add('sl-here');
    }
    selected = line;
  }
  function track() {
    const left = input.value.slice(0,input.selectionStart);
    const n = left.split('\n').length;
    mark(n);
    position.textContent = n + ' 行  ' + (left.length - left.lastIndexOf('\n')) + ' 列';
  }
  function paint() {
    const lines = input.value.split('\n'), code = document.createDocumentFragment();
    const nums = document.createDocumentFragment();
    lines.forEach((raw,i) => {
      const row = el('span','code-line'), num = el('span','number',i+1);
      if (i+1 === error) {row.classList.add('sl-bad');num.classList.add('sl-bad');}
      color(row, raw);
      code.append(row);
      nums.append(num);
    });
    selected = 0;
    mirror.replaceChildren(code);
    gutter.replaceChildren(nums);
    track(); sync();
  }
  function changed() { error = 0; paint(); onEdit(input.value); }
  function jump(line,column=1,focus=false) {
    const list = input.value.split('\n');
    if (!list[line-1] && list[line-1] !== '') return;
    const at = list.slice(0,line-1).reduce((n,x) => n+x.length+1,0)
      + Math.min(list[line-1].length,Math.max(0,column-1));
    input.setSelectionRange(at,at);
    const height = parseFloat(getComputedStyle(input).lineHeight);
    const top = (line-1)*height;
    if (top < input.scrollTop || top + height + 24 > input.scrollTop + input.clientHeight)
      input.scrollTop = Math.max(0,top-input.clientHeight/3);
    if (focus) input.focus({preventScroll:true});
    track(); sync();
  }
  function insert(value,selectAt,selectSize=0) {
    input.focus({preventScroll:true});
    const start = input.selectionStart, end = input.selectionEnd;
    if (input.value.length + value.length - (end-start) > LIMITS.source) return;
    // Preserve the native textarea undo stack where supported.
    if (!document.execCommand('insertText',false,value)) {
      input.setRangeText(value,start,end,'end');
      changed();
    }
    if (selectAt !== undefined) input.setSelectionRange(start+selectAt,start+selectAt+selectSize);
    track();
  }
  const snippets = [
    ['cell','声明名字','let x = cell()','x'],
    ['arrow','声明带边界的箭胞','let f = arrow(A, B)','f'],
    ['source','源'],['target','靶'],['identity','恒等提升'],
    ['compose','沿指定轴复合','compose(y, x, axis=2)','y'],
    ['prove','证明同余','prove a == b','a'],
    ['theorem','独立定理','theorem lift(x) {\n    show source(identity(x)) == x\n}','lift']
  ];
  for (const [symbol,desc,template,param] of snippets) {
    const b = button(symbol,() => {
      const selected = input.value.slice(input.selectionStart,input.selectionEnd);
      if (template) insert(template,template.indexOf(param),param.length);
      else insert(symbol+'('+(selected || 'x')+')',symbol.length+1,selected.length || 1);
    },'symbol',template || symbol + '(x) · ' + desc);
    b.setAttribute('aria-label',desc + ' ' + symbol);
    b.onmousedown = e => e.preventDefault();
    strip.append(b);
  }
  strip.append(position);
  panel.append(strip,surface);
  input.addEventListener('input',changed);
  input.addEventListener('scroll',sync,{passive:true});
  for (const type of ['select','keyup','pointerup','focus','click']) input.addEventListener(type,track);
  input.addEventListener('keydown',event => {
    if (event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault(); onRun();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault(); onSave();
    } else if (event.key === 'Tab' && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      const col = input.selectionStart - input.value.lastIndexOf('\n',input.selectionStart-1)-1;
      insert(' '.repeat(4-(col % 4)));
    } else if (event.key === 'Enter' && !event.shiftKey) {
      const left = input.value.slice(0,input.selectionStart).split('\n').at(-1);
      const indent = left.match(/^[ \t]*/)[0];
      const extra = /[{([]\s*$/.test(left) ? '    ' : '';
      if (extra || indent) {
        event.preventDefault();
        insert('\n'+indent+extra);
      }
    } else if ((event.ctrlKey || event.metaKey) && event.key === '/') {
      event.preventDefault();
      const start = input.value.slice(0,input.selectionStart).lastIndexOf('\n')+1;
      const last = input.value.indexOf('\n', Math.max(input.selectionStart,input.selectionEnd-1));
      const end = last < 0 ? input.value.length : last;
      const lines = input.value.slice(start,end).split('\n');
      const uncomment = lines.every(l => !l.trim() || /^\s*\/\//.test(l));
      const value = lines.map(l => uncomment ? l.replace(/^(\s*)\/\/ ?/,'$1') : l.replace(/^(\s*)/,'$1// ')).join('\n');
      input.setSelectionRange(start,end);
      insert(value,0,value.length);
    }
  });
  return {panel,input,jump,
    load(text) { input.value = text; input.setSelectionRange(0,0); input.scrollTop = input.scrollLeft = 0; error = 0; paint(); },
    error(issue) { error = issue?.line || 0; paint(); if (error) jump(error,issue.column || 1); }
  };
}
