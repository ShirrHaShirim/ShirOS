// Numeric tokens in the finite-spectrum formats are canonical safe integers.
// Large signed costs travel as decimal strings. Reject duplicate members
// and lossy literals before JSON.parse could erase the difference.
export function requireData(test, message) {
  if (!test) throw new TypeError(message);
}

export function fields(value, expected, where) {
  requireData(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === expected.length && expected.every(k => Object.hasOwn(value,k)),
    where+' 的字段应为 '+expected.join('、')+'。');
}

export function sameData(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys=Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && sameData(a[k],b[k]));
}

export function spectrumData(input) {
  let room=120000;
  const maxLength=1048576;
  if (typeof input === 'string') {
    requireData(input.length<=maxLength,'JSON 文本过长。');
    const stack=[];
    for (let i=0; i<input.length; i++) {
      const ch=input[i];
      if (ch==='[' || ch==='{') {
        stack.push(ch==='{' ? new Set() : null);
        requireData(stack.length<=10,'JSON 嵌套过深。');
      } else if (ch===']' || ch==='}') {
        stack.pop();
      } else if (ch==='"') {
        const begin=i;
        while (++i<input.length && input[i]!=='"') if (input[i]==='\\') i++;
        requireData(i-begin<=512,'字符串过长。');
        let end=i+1;
        while (end<input.length && /\s/u.test(input[end])) end++;
        if (input[end]===':') {
          const names=stack.at(-1), key=JSON.parse(input.slice(begin,i+1));
          requireData(names && !names.has(key),'JSON 字段重复或位置错误。');
          names.add(key);
        }
      } else if (/[-\d.+]/.test(ch)) {
        const begin=i;
        while (/[-\d.+eE]/.test(input[i+1]||'')) i++;
        requireData(/^(?:0|-?[1-9]\d*)$/.test(input.slice(begin,i+1)),
          'JSON 数值须写成十进制整数。');
      }
    }
    try { input=JSON.parse(input); }
    catch { throw new TypeError('JSON 格式有误。'); }
  }
  let chars=0;
  function copy(value,depth) {
    requireData(--room>=0 && depth<=10,'数据项过多或嵌套过深。');
    if (value===null || typeof value==='boolean') return value;
    if (typeof value==='number') {
      requireData(Number.isSafeInteger(value) && !Object.is(value,-0),'需要精确的整数值。');
      return value;
    }
    if (typeof value==='string') {
      requireData(value.length<=128 && (chars+=value.length)<=maxLength,'字符串过长。');
      return value;
    }
    const array=Array.isArray(value);
    requireData(typeof value==='object' && (array || [Object.prototype,null].includes(Object.getPrototypeOf(value))),
      '需要普通 JSON 数据。');
    const keys=Reflect.ownKeys(value);
    requireData(array ? keys.length===value.length+1 && value.length<=room : keys.length<=12,
      '数组缺项、有额外字段或数据过大。');
    const out=array ? [] : {};
    for (let i=0; i<(array?value.length:keys.length); i++) {
      const key=array ? String(i) : keys[i];
      requireData(array || (typeof key==='string' && /^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(key)),
        '记录含有无效字段名。');
      const d=Object.getOwnPropertyDescriptor(value,key);
      requireData(d && d.enumerable && Object.hasOwn(d,'value'),'缺项或字段不是普通数据。');
      out[key]=copy(d.value,depth+1);
    }
    return out;
  }
  return copy(input,0);
}
