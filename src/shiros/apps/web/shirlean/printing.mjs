import {isTwistSource,formatTwist} from './twist-source.mjs';
import {isAxisGoal,readAxisTarget} from './single-axis-goal.mjs';
import {budget} from './proof-lines-data.mjs';
import {isZeroRecoverySource,formatZeroRecovery} from './zero-recovery-source.mjs';
import {isFaceComparisonSource,formatFaceComparisonSource,isFaceSpectrumSource,formatFaceSpectrumSource} from './face-spectrum-source.mjs';
import {isJudgmentSource} from './judgment-source.mjs';
import {formatJudgments} from './judgment-view.mjs';
import {isSpectrumTableSource,formatSpectrumTableSource} from './spectrum-table-source.mjs';
import {isWordLevelSource,formatWordLevelSource} from './word-level-source.mjs';
import {isAllAxesSource,formatAllAxesSource} from './all-axes-source.mjs';
import {isCommonCandidateSource,formatCommonCandidateSource} from './common-candidate-source.mjs';
import {formatFiniteExpSource} from './orbit-presentation-source.mjs';
import {isFiniteExpSource,isOrbitPresentationSource,formatOrbitPresentationSource} from './orbit-presentation-source.mjs';
import {isOrbitInputSource,formatOrbitInputSource} from './orbit-input-source.mjs';
import {isOrbitSource,formatOrbitSource} from './orbit-source.mjs';
// Default surface language uses ordinary keyboard input. Legacy mathematical
// notation is parsed first, then printed from its trees, never text-replaced.
import {parse} from './syntax.mjs';
import {isFiniteAxisSource,formatFiniteAxisSource} from './finite-axis-source.mjs';
import {isRecordSource,formatRecordSource} from './record-source.mjs';
import {isCoSource,formatCoSource} from './co-syntax.mjs';
import {limit,LIMITS} from './core.mjs';

import {axisArg,call,conclusion,equation,product,unary} from './notation.mjs';

const array = xs => '[' + xs.join(', ') + ']';

function term(t) {
  if (t.kind === 'length') return String(t.value);
  if (t.kind === 'name') return t.name;
  if (t.kind === 'call') return call(t.name,...(t.named
    ? t.args.map(([key,arg]) => key+'='+term(arg)) : t.args.map(term)));
  if (t.kind === 'M') return product(term(t.y),t.k,term(t.x));
  return unary(t.kind,term(t.arg),t.count);
}

function state(s) {
  const args = [term(s.x)];
  const sameAxis = s.sides.every(t => t.k === s.sides[0].k);
  if (s.same) {
    if (sameAxis) args.push(...axisArg(s.sides[0].k));
    args.push('same=' + term(s.sides[0].y));
  }
  for (const side of s.sides) {
    const key = side.side === 'L' ? 'left' : 'right', refs = array(side.targets);
    const val = s.same && (sameAxis || side.k === 1)
      ? refs : call('side',...(s.same ? [] : [term(side.y)]),refs,...axisArg(side.k));
    args.push(key + '=' + val);
  }
  return s.name + ' = ' + call('node',...args);
}

function proof(p) {
  if (p.rule === 'ref') return p.name;
  if (p.rule === 'lemma') return call(p.name,...p.args.map(([x,t]) => x+'='+term(t)));
  const args = p.args.map(a => a.rule ? proof(a) : term(a));
  return call(p.rule,...args,...axisArg(p.k));
}

export function statement(s) {
  switch (s.kind) {
    case 'import': return 'import ' + s.name;
    case 'cell': return 'let ' + s.names.join(', ') + (s.names.length === 1 ? ' = cell()' : ' = cells()');
    case 'bridge': case 'arrow': return 'let ' + s.name + ' = ' + call(s.kind,term(s.s),term(s.t));
    case 'let': return 'let ' + s.name + ' = ' + term(s.a);
    case 'assume': return 'assume ' + equation(term(s.a),term(s.b));
    case 'check': return 'check ' + term(s.a);
    case 'have': return 'have ' + s.name + ' = ' + proof(s.proof);
    case 'scan':return call('scan',...s.params)+' {';
    case 'solve':return call('solve',...s.params)+' {';
    case 'require': case 'show': case 'prove': {
      const {op,a,b,c,k} = s.goal;
      return s.kind + ' ' + conclusion(op,term(a),b && term(b),c && term(c),k) +
        (s.proof ? ' by ' + proof(s.proof) : '');
    }
    case 'classifyArrow': case 'findArrow': case 'noArrow': return (s.name?'let '+s.name+' = ':'')+call(s.kind,term(s.a),term(s.b));
    case 'classify': case 'compare': case 'separate': return call(s.kind,term(s.a),term(s.b));
    case 'family': return 'family ' + call(s.name,...s.params) + ' ' + call(s.varying?'varying':'along',...s.ruler) + ' {';
    case 'def': case 'theorem': return s.kind + ' ' + call(s.name,...s.params) + ' {';
    case 'return': return 'return ' + term(s.a);
    case 'apply': return 'apply ' + call(s.name,...s.args.map(([x,t]) => x+'='+term(t)));
    case 'cylinder': return call('cylinder',term(s.a),term(s.b),array(s.cells.map(term)),...axisArg(s.k));
    case 'standard': return 'standard ' + (s.k === 1 ? s.name : call(s.name,...axisArg(s.k))) + ' {';
    case 'tree': return 'tree ' + s.name + ' {';
    case 'state': return state(s);
    case 'end': return '}';
    default: throw new Error('Unknown statement');
  }
}

export function formatSource(source) {
  if (isAxisGoal(source)) { readAxisTarget(source,budget()); return source; }
  if (isJudgmentSource(source)) return formatJudgments(source);
  if (isTwistSource(source)) return formatTwist(source);
  if (isZeroRecoverySource(source)) return formatZeroRecovery(source);
  if (isFaceComparisonSource(source)) return formatFaceComparisonSource(source);
  if (isFaceSpectrumSource(source)) return formatFaceSpectrumSource(source);
  if (isSpectrumTableSource(source)) return formatSpectrumTableSource(source);
  if (isWordLevelSource(source)) return formatWordLevelSource(source);
  if (isAllAxesSource(source)) return formatAllAxesSource(source);
  if (isCommonCandidateSource(source)) return formatCommonCandidateSource(source);
  if (isFiniteExpSource(source)) return formatFiniteExpSource(source);
  if (isOrbitPresentationSource(source)) return formatOrbitPresentationSource(source);
  if (isOrbitInputSource(source)) return formatOrbitInputSource(source);
  if (isOrbitSource(source)) return formatOrbitSource(source);
  if (isFiniteAxisSource(source)) return formatFiniteAxisSource(source);
  if (isRecordSource(source)) return formatRecordSource(source);
  if(isCoSource(source))return formatCoSource(source);
  const lines = source.split(/\r\n?|\n/u), output = [];
  let previous = 0, indent = '';
  for (const s of parse(source)) {
    while (previous < s.line-1) output.push(lines[previous++]);
    if (s.kind === 'end') indent = '';
    const comments = lines.slice(s.line-1,s.last).map(x => x.match(/(?:#|--|\/\/)(.*)$/u)?.[1])
      .filter(x => x !== undefined);
    let code = indent + statement(s);
    if (comments.length) code += '  //' + comments.join(' ');
    output.push(code);
    if (['def','theorem','family','tree','standard','solve','scan'].includes(s.kind)) indent = '    ';
    previous = s.last;
  }
  const result = output.concat(lines.slice(previous)).join('\n');
  if (result.length > LIMITS.source) limit('转换后的源码过长');
  return result;
}
