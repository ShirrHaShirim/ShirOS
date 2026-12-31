import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGIT_COLUMNS, DIGIT_LIMITS, proveDigits, replayDigits, readDigits,
  extendValuation, replayValuation
} from '../src/shiros/apps/web/shirlean/digit-proof.mjs';

const four = {U:'单',L:'左',R:'右',J:'内'};
const flat = {U:0,L:0,R:0,J:0};
const clone = x => JSON.parse(JSON.stringify(x));
const byCode = code => e => e instanceof Error && e.code === code;
function rejectChanges(record,verify,changes) {
  for (const change of changes) {
    const copy = clone(record);
    change(copy);
    assert.throws(() => verify(copy), e => ['input','limit','certificate'].includes(e.code), String(change));
  }
}
function direct(o,d,i) {
  return d === 1 ? o.U : i === 0 ? o.L : i === d-1 ? o.R : o.J;
}
function allMaps() {
  const list = [];
  function expand(s,highest) {
    if (s.length === 4) { list.push(s); return; }
    for (let k = 0; k <= highest+1; k++) expand(s+k,Math.max(highest,k));
  }
  expand('0',0);
  return list;
}

test('SM83.21 all 15 output partitions, checked bounds and legal endings with padding', () => {
  assert.deepEqual(DIGIT_COLUMNS,['00','10','01','11']);
  const expected = {
    '0000':1,'0011':2,'0101':3,'0111':3,'0100':4,'0122':4,'0010':5,'0121':5,
    '0001':6,'0012':6,'0102':6,'0110':6,'0112':6,'0120':6,'0123':6
  };
  assert.deepEqual(allMaps(),Object.keys(expected).sort());
  for (const key of allMaps()) {
    // Numeric zero, boolean false and the string "0" must remain distinct.
    const [U,L,R,J] = [...key].map(k => [0,false,'0',-7][k]);
    const outputs = {U,L,R,J};
    const p = proveDigits(outputs);
    const result = replayDigits(JSON.stringify(p),outputs,p.machine);
    assert.equal(result.ok && result.equivalent && result.minimal,true,key);
    assert.equal(result.minimum,expected[key],key);
    assert.equal(result.reachable,expected[key]);
    assert.equal(p.lower.prefixes.length,result.minimum);
    assert.equal(p.lower.pairs.length,result.minimum*(result.minimum-1)/2);
    assert.equal(result.counterexample,null);
    for (let d = 1; d <= 25; d++) for (let i = 0; i < d; i++) {
      for (const padding of [0,3]) {
        const r = readDigits(p.machine,d,i,padding);
        assert.equal(r.output,direct(outputs,d,i),key+' at '+d+','+i);
        assert.equal(r.trace.length,r.bits.length+1);
        assert.equal(r.trace[0],p.machine.start);
        assert.equal(r.trace.at(-1),r.state);
      }
    }
  }
});

test('invalid endings are free, illegal prefixes remain live, high zeros matter', () => {
  const p = proveDigits(four);
  const machine = clone(p.optimal);
  const start = machine.start, c = machine.next[start][2];
  machine.output[start] = 'never required';
  machine.output[c] = 'also free';
  const q = proveDigits(four,machine);
  assert.equal(replayDigits(q,four,machine).equivalent,true);
  const r = readDigits(machine,2,1);
  assert.deepEqual(r.bits,['01','10']);
  assert.equal(r.output,four.R);
  assert.equal(r.trace[1],c);
  const badC = clone(machine);
  badC.next[c][1] = start;
  const wrong = proveDigits(four,badC);
  assert.equal(replayDigits(wrong).equivalent,false);
  assert.deepEqual(wrong.counterexample.bits,['01','10']);
  const e = machine.next[start][1];
  machine.next[e][0] = c;
  const high = proveDigits(four,machine);
  assert.deepEqual(high.counterexample.bits,['10','00']);
  assert.equal(replayDigits(high).equivalent,false);
  assert.equal(readDigits(machine,1,0).output,four.U);
  assert.notEqual(readDigits(machine,1,0,1).output,four.U);
});

test('machine size counts declared states independently of reachability', () => {
  const extra = {start:1,next:[[0,0,0,0],[1,1,1,1]],output:[1,0]};
  const p = proveDigits(flat,extra);
  const r = replayDigits(p,flat,extra);
  assert.equal(r.equivalent,true);
  assert.equal(r.minimum,1);
  assert.equal(r.reachable,1);
  assert.equal(r.states,2);
  assert.equal(r.minimal,false);
  const n = DIGIT_LIMITS.states;
  const cycle = {start:n-1,next:Array.from({length:n},(_,j) => Array(4).fill((j+1)%n)),output:Array(n).fill(0)};
  const proof = proveDigits(flat,cycle);
  const result = replayDigits(JSON.stringify(proof),flat,cycle);
  assert.equal(result.equivalent,true);
  assert.equal(result.reachable,n);
  assert.equal(result.minimal,false);
  assert.ok(result.covered > n);
});

test('first legal discrepancy after 120 zeros is recovered as an exact integer', () => {
  const k = 120, sink = k+1, bad = k+2;
  const machine = {
    start:0,
    next:Array.from({length:k+3},(_,j) => [j < k ? j+1 : sink,j === k ? bad : sink,sink,sink]),
    output:[...Array(k+2).fill(0),1]
  };
  const p = proveDigits(flat,machine);
  const r = replayDigits(JSON.stringify(p),flat,machine);
  assert.equal(r.ok,true);
  assert.equal(r.equivalent,false);
  assert.equal(r.minimal,false);
  assert.equal(r.covered,0);
  const {bits,d,i,actual,expected} = r.counterexample;
  assert.deepEqual(bits,[...Array(k).fill('00'),'10']);
  assert.equal(d,String(2n**BigInt(k)));
  assert.equal(i,'0');
  assert.equal(actual,1);
  assert.equal(expected,0);
  assert.equal(readDigits(machine,d,i).output,1);
  rejectChanges(p,replayDigits,[
    x => x.counterexample.bits.shift(), x => x.counterexample.bits.pop(),
    x => x.counterexample.bits[0]='20', x => x.counterexample.d='2',
    x => x.counterexample.i='1', x => x.counterexample.expected=1,
    x => x.counterexample.actual=0, x => x.counterexample.state=0,
    x => x.counterexample=null, x => x.cover.push([0,'S=']),
    x => x.equivalent=true, x => x.machine.output[bad]=0
  ]);
});

test('replay checks full closure and problem bindings, independently of row order', () => {
  const p = proveDigits(four);
  p.cover.reverse();
  p.optimalCover.reverse();
  p.lower.pairs.reverse();
  assert.equal(replayDigits(p,four,p.machine).minimal,true);
  assert.throws(() => replayDigits(p,flat),byCode('certificate'));
  assert.throws(() => replayDigits(p,four,proveDigits(flat).machine),byCode('certificate'));
  rejectChanges(p,replayDigits,[
    x => x.cover.pop(), x => x.cover.shift(), x => x.cover[2]=x.cover[1],
    x => x.cover.push([0,'H>']), x => x.cover[1][1]='C?',
    x => x.cover[1][0]=97, x => x.cover[1].push(true),
    x => x.optimalCover.pop(), x => x.optimal.output[1]='wrong',
    x => x.machine.next[0][1]=0, x => x.machine.output[1]='wrong',
    x => x.minimum--, x => x.format='other', x => x.counterexample={},
    x => x.equivalent=1, x => x.outputs.J='wrong', x => x.unchecked=true
  ]);
});

test('every lower pair must supply one common suffix with two legal, different outputs', () => {
  const p = proveDigits(four);
  const {prefixes,pairs} = p.lower;
  const pos = (a,b) => pairs.findIndex(pair => pair.a === a && pair.b === b);
  assert.deepEqual(prefixes[0],[]);
  assert.deepEqual(prefixes[1],['10']);
  rejectChanges(p,replayDigits,[
    x => x.lower.prefixes[1]=[], x => x.lower.prefixes.pop(),
    x => x.lower.pairs.pop(), x => x.lower.pairs[0]=x.lower.pairs[1],
    x => x.lower.pairs[0].a=-1, x => x.lower.pairs[0].b=0,
    x => x.lower.pairs[0].suffix=['11','01','12'],
    x => x.lower.pairs[0].left.d='0', x => x.lower.pairs[0].right.value='invented',
    x => x.lower.pairs[0].left.i='999', x => x.lower.pairs[0].otherSuffix=[],
    // Empty vs 10 followed by 00 gives (0,0) vs (1,0). One ending is illegal.
    x => Object.assign(x.lower.pairs[pos(0,1)],{
      suffix:['00'],left:{d:'0',i:'0',value:'左'},right:{d:'1',i:'0',value:'单'}}),
    // Both legal, but both outputs are L even with honest annotations.
    x => Object.assign(x.lower.pairs[pos(0,1)],{
      suffix:['00','10'],left:{d:'2',i:'0',value:'左'},right:{d:'5',i:'0',value:'左'}})
  ]);
  // A non-generated but mathematically valid suffix must be accepted.
  for (const pair of p.lower.pairs) pair.suffix.push('00');
  assert.equal(replayDigits(p).minimal,true);
});

test('bounded plain inputs, no getters, sparse rows or automatic numeric coercion', () => {
  const {states,label,bits,depth,json,decimal,witnessBits} = DIGIT_LIMITS;
  const broken = proveDigits(flat);
  const read = (d,i,pad) => readDigits(broken.machine,d,i,pad);
  let getterCalls = 0;
  const accessor = {get U() { getterCalls++; return 0; },L:0,R:0,J:0};
  assert.throws(() => proveDigits(accessor),byCode('input'));
  assert.equal(getterCalls,0);
  assert.throws(() => proveDigits({...four,L:Number.MAX_SAFE_INTEGER+1}),byCode('input'));
  assert.throws(() => proveDigits({...four,U:null}),byCode('input'));
  assert.throws(() => proveDigits({...four,J:''}),byCode('input'));
  assert.throws(() => proveDigits({...four,U:'X'.repeat(label+1)}),byCode('limit'));
  assert.throws(() => proveDigits(flat,{start:0,next:[Array(4)],output:[0]}),byCode('input'));
  assert.throws(() => proveDigits(flat,{start:0,next:Array(states+1).fill([0,0,0,0]),
    output:Array(states+1).fill(0)}),byCode('limit'));
  assert.throws(() => proveDigits(flat,{start:0,next:[[0,1,0,0]],output:[0]}),byCode('input'));
  assert.throws(() => proveDigits(flat,{start:0,next:[[0,0,0]],output:[0]}),byCode('input'));
  assert.throws(() => proveDigits('{"U":0,"L":1,"R":2,"J":1.00000000000000001}'),byCode('input'));
  assert.throws(() => proveDigits('{"U":0,"L":1,"R":2,"J":0,"\\u004a":1}'),byCode('input'));
  const odd = {U:'\\"J":1e9',L:'[]}',R:'1.20',J:'\u0000'};
  assert.equal(replayDigits(JSON.stringify(proveDigits(odd)),odd).minimum,6);
  assert.throws(() => replayDigits('bad json'),byCode('input'));
  assert.throws(() => replayDigits(' '.repeat(json+1)),byCode('limit'));
  let nested = null;
  for (let k = 0; k <= depth; k++) nested = [nested];
  assert.throws(() => replayDigits(nested),byCode('limit'));
  assert.throws(() => replayDigits('{"__proto__":{"U":"U"}}'),byCode('input'));
  assert.throws(() => read('1'.repeat(decimal+1),0),byCode('limit'));
  assert.throws(() => read(1,0,bits),byCode('limit'));
  for (const a of [0,1,-1,NaN,Infinity,'02',2n,'+2','2e2','0x10',' 10','2.0',2**53])
    assert.throws(() => read(a,1),byCode('input'));
  assert.throws(() => read(1,0,0.5),byCode('input'));
  broken.lower.prefixes[0] = Array(witnessBits+1).fill('00');
  assert.throws(() => replayDigits(broken),byCode('limit'));
});

test('valuation extension uses the same positive high part for both prefixes', () => {
  const input = {p:3,B:'256',x:'1',x2:4,y:200,y2:255};
  const r = extendValuation(input);
  assert.deepEqual(replayValuation(JSON.stringify(r),input),{ok:true,separated:true,reason:null,t:'1',z:'11'});
  assert.deepEqual(r.left,{d:'2817',i:'200',valuation:'2'});
  assert.deepEqual(r.right,{d:'2820',i:'255',valuation:'1'});
  assert.throws(() => replayValuation(r,{...input,x:2}),byCode('certificate'));
  rejectChanges(r,replayValuation,[
    a => a.separated=false, a => a.t='0', a => a.z='0', a => a.z='12',
    a => a.reason='stable', a => a.left.d='0', a => a.right.valuation='2',
    a => a.input.B='128', a => a.input.u='1', a => a.left.i='199',
    a => a.input.p=3, a => a.right=null,
    // A second representative modulo 27 is disallowed by the canonical certificate format.
    a => { a.z='38'; a.left.d=String(1+256*38); a.right.d=String(4+256*38); }
  ]);
});

test('valuation saturation and equal first tracks forbid a separating continuation', () => {
  const a = {p:5,B:72,x:26,x2:1,y:71,y2:1};
  for (const u of [0,1,2,'2',3,4,null]) {
    const r = extendValuation({...a,u});
    assert.equal(r.separated,u === null || Number(u) > 2);
    assert.equal(replayValuation(r).t,'2');
    assert.equal(r.reason,r.separated ? null : 'stable');
  }
  const same = extendValuation({...a,x:1});
  assert.equal(replayValuation(same).reason,'same-prefix');
  assert.equal(same.t,null);
  assert.equal(same.z,null);
  const stopped = extendValuation({...a,u:2});
  rejectChanges(stopped,replayValuation,[
    x => x.left={}, x => x.reason='same-prefix', x => x.z='3', x => x.input.u='3',
    x => x.t=null, x => x.separated=true
  ]);
});

test('mixed weights, sign of the difference, p=2 with odd weight and three-digit primes', () => {
  const valuation = (n,p) => {
    let v = 0;
    while (n%p === 0) { n /= p; v++; }
    return v;
  };
  for (const [B,p] of [[1,3],[16,3],[20,7],[15,2],[24,101]]) {
    for (let x = 0; x < B; x++) for (let x2 = 0; x2 < B; x2++) {
      const input = {p,B,x,x2,y:B-1,y2:B-1};
      const r = extendValuation(input);
      assert.equal(replayValuation(r,input).separated,x !== x2);
      if (x === x2) continue;
      const d = x+B*Number(r.z), d2 = x2+B*Number(r.z);
      assert.ok(d >= B && d2 >= B);
      assert.equal(r.left.d,String(d));
      assert.equal(r.right.d,String(d2));
      assert.equal(valuation(d,p),valuation(d2,p)+1);
      assert.equal(valuation(d2,p),valuation(Math.abs(x-x2),p));
    }
  }
});

test('large decimal weights keep exact valuations, including a zero residue for z', () => {
  const input = {p:'3',B:String(2n**3200n),x:String(3n**1901n),x2:String(4n*3n**1900n),
    u:'9'.repeat(DIGIT_LIMITS.decimal)};
  const r = extendValuation(input);
  assert.equal(r.t,'1900');
  assert.equal(r.z,String(3n**1902n));
  assert.ok(r.left.d.length > DIGIT_LIMITS.decimal);
  assert.equal(replayValuation(JSON.stringify(r),input).separated,true);
  for (const p of [0,1,4,49,997*997]) assert.throws(() => extendValuation({...input,p}),byCode('input'));
  assert.throws(() => extendValuation({...input,p:DIGIT_LIMITS.prime+1}),byCode('limit'));
  assert.throws(() => extendValuation({...input,B:'9'}),byCode('input'));
  assert.throws(() => extendValuation({...input,y:input.B}),byCode('input'));
  assert.throws(() => extendValuation({...input,B:'1'.repeat(DIGIT_LIMITS.weightDigits+1)}),byCode('limit'));
  assert.throws(() => extendValuation({...input,u:-1}),byCode('input'));
});

test('all 1024 binary-output two-state tables agree with independent short-word enumeration', () => {
  // Compare both a constant task and the split i=0 vs i>0. The finite check
  // here only cross-checks this small family. The verifier uses full closure.
  const specifications = [flat,{U:0,L:0,R:1,J:1}];
  const words = [];
  for (let length = 1; length <= 4; length++) {
    for (let d = 1; d < 2**length; d++) for (let i = 0; i < d; i++) {
      const bits = Array.from({length},(_,j) => (d>>j&1)+2*(i>>j&1));
      words.push({d,i,bits});
    }
  }
  let n = 0;
  for (let table = 0; table < 256; table++) {
    const next = [0,1].map(s => [0,1,2,3].map(j => table>>(4*s+j)&1));
    for (let code = 0; code < 4; code++) {
      const output = [code&1,code>>1], machine = {start:0,next,output};
      for (const o of specifications) {
        const first = words.find(({d,i,bits}) => {
          let s = 0;
          for (const j of bits) s = next[s][j];
          return output[s] !== direct(o,d,i);
        });
        const r = replayDigits(proveDigits(o,machine),o,machine);
        assert.equal(r.equivalent,!first);
        if (first) assert.equal(r.counterexample.bits.length,first.bits.length);
        n++;
      }
    }
  }
  assert.equal(n,2048);
});
