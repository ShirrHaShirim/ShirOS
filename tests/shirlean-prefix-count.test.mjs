import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PREFIX_EXAMPLES, PREFIX_LIMITS, prefixCount, comparePrefixes, replayPrefixes
} from '../src/shiros/apps/web/shirlean/prefix-count.mjs';

const copy=a=>JSON.parse(JSON.stringify(a));
const rejected=e=>e instanceof Error && ['certificate','input','limit'].includes(e.code);
const periods={decimal:1,two:1,decimal4:2,decimal8:4,six414:72};
const totals={decimal:[1,2],two:[1,2],decimal4:[2,4],decimal8:[3,6,8],six414:[2,24,138,303,376,404,414]};
const exponents={decimal:0,two:0,decimal4:2,decimal8:3,six414:4};

// Independent small-integer evaluator for complete suffix tables. Its callers
// only use n < 22 million, and never use the prefix formula to infer a reading.
function small(id,n) {
  let u=n, v=n, a=0, c=0;
  while (u%2===0) { u/=2; a++; }
  if (id==='six414') {
    while (v%3===0) v/=3;
    const i=[0,3,1,2,2,1,3,0][(u%16-1)/2];
    return 27*i+(v%27)**2%27;
  }
  if (id!=='two') while (v%5===0) { v/=5; c++; }
  if (id==='decimal4') c+=(u-1)/2;
  if (id==='decimal8') c+=Math.floor(u/4);
  return (a+c)%2;
}
function signature(id,x,B,n) {
  let text='';
  for (let z=1;z<=n;z++) text+=String.fromCharCode(33+small(id,x+B*z));
  return text;
}
function val(x,p) {
  let n=0;
  while (x%p===0) { x/=p; n++; }
  return n;
}
function asText(id,v) {
  return id==='six414'?'('+['1','r','r²','r³'][Math.floor(v/27)]+', '+(v%27)+')':v?'-1':'1';
}
test('SM90.21 and SM95.9–10,14–15 exact group counts and first layers from all regular continuations',()=>{
  for (const {id,base,active} of PREFIX_EXAMPLES) {
    const expected=totals[id], first=expected.length;
    const seen=new Map();
    for (let L=1;L<=first;L++) {
      const table=prefixCount(id,L);
      const B=base**L;
      const labels=new Map();
      let singular=0;
      for (let x=0;x<B;x++) {
        if (active.some(p=>x%(p**L)===0)) { singular++; continue; }
        const key=active.map(p=>{
          const c=L-val(x,p);
          const s=p===2?exponents[id]:p===3?3:0;
          return c<s?p+':'+c:'';
        }).filter(Boolean).join(',')||'empty';
        if (!labels.has(key)) labels.set(key,new Set());
        labels.get(key).add(signature(id,x,B,periods[id]));
      }
      const total=Array.from(labels.values()).reduce((n,set)=>n+set.size,0);
      assert.equal(table.B,String(B));
      assert.equal(table.singular,String(singular));
      assert.equal(total,expected[L-1],id+' L='+L);
      assert.equal(table.regular,total);
      assert.equal(table.total,String(singular+total));
      assert.equal(table.stable,expected.at(-1));
      assert.equal(table.first,first);
      assert.equal(table.groups.reduce((n,g)=>n+g.count,0),total);
      assert.equal(table.groups.reduce((n,g)=>n+g.stable,0),table.stable);
      for (const g of table.groups) {
        assert.equal(g.count,labels.get(g.key)?.size??0,g.key);
        if (g.count===g.stable && !seen.has(g.key)) seen.set(g.key,L);
        assert.equal(g.count===g.stable,L>=g.first);
      }
      if (first===L) for (const g of table.groups) assert.equal(g.first,seen.get(g.key));
    }
    const last=prefixCount(id,PREFIX_LIMITS.levels);
    assert.equal(last.regular,expected.at(-1));
    const L=BigInt(PREFIX_LIMITS.levels);
    const singular=id==='two'?5n**L:BigInt(base===6?3:5)**L+2n**L-1n;
    assert.equal(last.singular,String(singular));
    assert.equal(last.total,String(singular+BigInt(last.stable)));
    assert.equal(last.B,String(BigInt(base)**L));
  }
  const g=prefixCount('six414',6).groups;
  assert.equal(g.length,12);
  assert.deepEqual(g.filter(a=>a.count<a.stable).map(a=>[a.key,a.count,a.stable]),[['3:1',62,72]]);
  assert.deepEqual(g.map(a=>a.stable),[36,72,72,36,72,72,2,6,4,12,8,22]);
  assert.equal(prefixCount('six414',7).total,'2728');
});

test('SM90.18–20 all pairs at levels one and two, including zeros and inactive factors',()=>{
  for (const {id,base} of PREFIX_EXAMPLES) for (let L=1;L<=2;L++) {
    const B=base**L;
    const sig=Array.from({length:B},(_,x)=>signature(id,x,B,512));
    assert.equal(new Set(sig).size,Number(prefixCount(id,L).total));
    for (let x=0;x<B;x++) for (let y=x;y<B;y++) {
      const record=comparePrefixes(id,L,x,y);
      const replay=replayPrefixes(record,id,L,x,y);
      assert.equal(replay.ok,true);
      assert.equal(record.equal,sig[x]===sig[y]);
      if (record.equal) {
        assert.equal(record.witness,null);
        if (record.period!==null) assert.equal(replay.checked,periods[id]);
        else assert.equal(x,y);
      } else {
        const {z,d1,d2,value1,value2}=record.witness;
        assert.ok(BigInt(z)>0n);
        assert.equal(BigInt(d1),BigInt(x)+BigInt(z)*BigInt(B));
        assert.equal(BigInt(d2),BigInt(y)+BigInt(z)*BigInt(B));
        assert.notEqual(value1,value2);
        if (Number(d2)<22000000) {
          assert.equal(value1,asText(id,small(id,Number(d1))));
          assert.equal(value2,asText(id,small(id,Number(d2))));
        }
      }
    }
  }
});

test('SM95.13–15 both collision pairs, noncollision and contrast at equal initial readings',()=>{
  for (const L of [3,4,8,128]) {
    const D=2n**BigInt(L-3)*3n**BigInt(L-2);
    for (const [a,b] of [[5,59],[13,67]]) {
      const record=comparePrefixes('six414',L,D*BigInt(a),D*BigInt(b));
      assert.equal(record.reason,'same-label');
      assert.equal(record.period,72);
      assert.equal(record.left.value,record.right.value);
      assert.deepEqual(record.left.T,record.right.T);
      assert.deepEqual(replayPrefixes(JSON.stringify(record)),{ok:true,equal:true,period:72,checked:72,method:'period'});
    }
    assert.equal(comparePrefixes('six414',L,5n*D,13n*D).equal,false);
  }
  const change=comparePrefixes('decimal4',2,'01','06');
  assert.equal(change.reason,'residue');
  assert.equal(change.left.value,change.right.value);
  assert.notDeepEqual(change.left.T,change.right.T);
  assert.equal(comparePrefixes('two',1,1,5).equal,true);
  assert.equal(comparePrefixes('decimal',1,1,5).equal,false);
  for (const {id,sample} of PREFIX_EXAMPLES) {
    const record=comparePrefixes(id,...sample);
    assert.equal(replayPrefixes(JSON.stringify(record),id,...sample).ok,true);
  }
});

test('SM90.18 constructs long positive tails by congruences, including both orientations',()=>{
  const cases=[
    ['two',0n,2n**350n],
    ['decimal4',2n**128n,2n**128n*(1n+2n**250n)],
    ['decimal8',2n**128n,2n**128n*(1n+2n**250n)],
    ['decimal',5n**128n,5n**128n*(1n+5n**44n*2n)],
    ['six414',3n**128n,3n**128n*(1n+3n**65n*16n)],
    ['six414',2n**128n,2n**128n*(1n+2n**120n*27n)]
  ];
  for (const [id,a,b] of cases) for (const [x,y] of [[a,b],[b,a]]) {
    const r=comparePrefixes(id,128,x,y);
    assert.equal(r.reason,'singular');
    assert.ok(BigInt(r.witness.z)>8n,id+' must exercise CRT');
    assert.equal(replayPrefixes(JSON.stringify(r),id,128,x,y).method,'witness');
  }
  // An arbitrary sample of one million high segments cannot separate these.
  const r=comparePrefixes('two',128,0n,2n**350n);
  assert.ok(BigInt(r.witness.z)>=2n**222n);
  const same=comparePrefixes('two',128,0,0);
  assert.equal(same.left.value,null);
  assert.deepEqual(replayPrefixes(same),{ok:true,equal:true,checked:0,period:null,method:'identity'});
});

test('replay binds the question, recomputes metadata, and rejects a false all-tail claim',()=>{
  const diff=comparePrefixes('decimal4',2,1,6);
  for (const edit of [
    z=>z.format+='!',z=>z.base++,z=>z.B='99',z=>z.x='0',z=>z.y='1',
    z=>z.explanation='',z=>z.left.value='-1',z=>z.left.T[0].t++,
    z=>z.right.singular.push(5),z=>z.period=2,z=>z.reason='value',
    z=>z.witness.z='0',z=>z.witness.z='2',z=>z.witness.d1='100',
    z=>z.witness.d2='200',z=>z.witness.value1='-1',z=>z.witness.value2='1',
    z=>z.witness.z='1'.repeat(769),z=>z.surplus=false,
    z=>{z.equal=true;z.reason='same-label';z.period=2;z.witness=null;}
  ]) {
    const c=copy(diff);
    edit(c);
    assert.throws(()=>replayPrefixes(c),rejected,String(edit));
  }
  const same=comparePrefixes('six414',3,15,177);
  for (const edit of [z=>z.left.T[1].t++,z=>z.period=71,z=>z.right.value='1',z=>z.equal=false]) {
    const c=copy(same); edit(c); assert.throws(()=>replayPrefixes(c),rejected);
  }
  assert.throws(()=>replayPrefixes(same,'six414',3,15,175),rejected);
  assert.throws(()=>replayPrefixes(same,'six414'),rejected);
  const another=comparePrefixes('decimal',2,1,2);
  another.witness={z:'2',d1:'201',d2:'202',value1:'1',value2:'-1'};
  assert.equal(replayPrefixes(another).ok,true);
});

test('input bounds, plain-record replay, and cached tables isolated from callers',()=>{
  for (const n of [-1,-0,0,129,1.5,Number.MAX_SAFE_INTEGER+1,false,'1e2',' 2','2\n','','0x10',null,{},[]]) {
    assert.throws(()=>prefixCount('decimal',n),rejected);
  }
  for (const n of ['-1',-1,100,100n,'100','9'.repeat(129),1.75,NaN,Infinity,-0,0.1,false,{},null]) {
    assert.throws(()=>comparePrefixes('decimal',2,0,n),rejected);
  }
  assert.throws(()=>prefixCount('__proto__',2),rejected);
  assert.throws(()=>prefixCount('six414',0n),rejected);
  assert.equal(prefixCount('decimal','002').L,2);
  const record=comparePrefixes('two',1,1,3);
  const getter=copy(record);
  let ran=false;
  Object.defineProperty(getter,'x',{enumerable:true,get:()=>{ran=true;return '1';}});
  assert.throws(()=>replayPrefixes(getter),rejected);
  assert.equal(ran,false);
  for (const invalid of [null,{},'not json',' '.repeat(8193),JSON.stringify(record).replace('{','{"id":"two",'),
    {...record,[Symbol('bad')]:true},{...record,witness:Object.create({z:'1'})}]) {
    assert.throws(()=>replayPrefixes(invalid),rejected);
  }
  const a=prefixCount('six414',7);
  a.groups[0].label=''; a.groups[0].count=99; a.groups.length=1;
  const b=prefixCount('six414',7);
  assert.equal(b.groups.length,12);
  assert.equal(b.groups[0].count,36);
  assert.ok(b.groups[0].label);
});
