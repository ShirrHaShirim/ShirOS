// C.2–11。按 1.1.45 枚举所有候选和所有比较筒，不依赖生成头部时的选法。
import test from 'node:test'
import assert from 'node:assert/strict'

// 三元列低位在前。这里的自然数只用于核算小实例。
const drop = (x,n=1) => Math.floor(x / 3**n)
const lift = (x,n=1) => x * 3**n
const height = x => x === 0 ? 0 : x.toString(3).length
function join(m,k,x,y) {
    if (drop(x,k) !== drop(y,k)) throw Error('接合面不相等')
    let ans = lift(drop(x,k),k)
    for (let j=0; j<k; j++) {
        const digit = drop(y,j) ? 2 : drop(x,j) || k-j > m ? 1 : 0
        ans += digit * 3**j
    }
    return ans
}
function everyHead(m,k,z,left=true) {
    const target = lift(drop(z,k),k)
    const slots = Array(2*k-1)
    const min = Array(2*k-1).fill(Infinity)
    let count=0
    function attach(u,j) {
        let a=drop(u,j), b=drop(target,j)
        for (let i=k-j-1; i>=1; i--) {
            a=join(m,i,lift(slots[2*(j+i)],i-1),a)
            b=join(m,i,b,lift(slots[2*(j+i)-1],i-1))
        }
        if (a!==b) return
        if (j>0) {
            // s=t=d，所以所有从 a 到 a 的胞恰好是下列三种。两位置可独选。
            for (let x=0;x<3;x++) for(let y=0;y<3;y++) {
                slots[2*j-1] = lift(a)+x
                slots[2*j] = lift(b)+y
                attach(u,j-1)
            }
            return
        }
        for (let t=0;t<3;t++) {
            slots[0] = lift(a)+t
            count++
            for (let p=0;p<slots.length;p++) min[p]=Math.min(min[p],height(slots[p]))
        }
    }
    // 第 k 重面已经给定，故反向候选可逐个列尽。
    for(let suffix=0;suffix<3**k;suffix++){
        const y=target+suffix
        const u=left?join(m,k,y,z):join(m,k,z,y)
        attach(u,k-1)
    }
    return {count,min}
}

function required(m,k,r) {
    if(m===0||k<=r)return null
    const b=Math.max(k-m,r)
    const slots=[b ? b+1 : 0]
    for(let j=1;j<k;j++) slots.push(Math.max(0,b+1-j),j<b?b+1-j:0)
    return slots
}

test('三元列模型的接合面、浅层分配和首补零',()=>{
    for(let m=0;m<=5;m++)for(let k=1;k<=5;k++){
        assert.equal(join(m,k,0,0)===0,k<=m)
        for(let x=0;x<120;x++){
            assert.equal(drop(lift(x,k),k),x)
            for(let y=x%7;y<120;y+=7){
                if(drop(x,k)!==drop(y,k)) continue
                const u=join(m,k,x,y)
                assert.equal(drop(u,k),drop(x,k))
                for(let j=1;j<k;j++) assert.equal(drop(u,j),join(m,k-j,drop(x,j),drop(y,j)))
            }
        }
    }
})

test('任一侧的任意候选与任意筒的逐位置最小返回深度',()=>{
    for(let k=1;k<=4;k++)for(let m=0;m<=4;m++){
        const small=k<4?Array.from({length:3**k},(_,i)=>i):[0,1,2,3,8,9,26,27]
        for(const z of [...small,3**k,3**(k+1),3**(k+1)+1]){
            for (const left of [true,false]){
                const a=everyHead(m,k,z,left)
                const want=required(m,k,height(z))
                const msg=JSON.stringify({m,k,z,left,count:a.count})
                if(want===null) assert.equal(a.count,0,msg)
                else{
                    assert.ok(a.count>0,msg)
                    assert.deepEqual(a.min,want,msg)
                }
            }
        }
    }
})

// 给定一条有限地址，按所有后缀求末端首次可能受阻的 m 的上界。
// 在端点之前已受阻的情况也由独立的较短前缀记录。
function threshold(path){
    let denied=0
    for(let n=1;n<path.length;n++) for(let i=0;i<n;i++){
        let hi=Infinity,h=path[i].k
        for(let t=i;t<n;t++){
            const p=path[t],j=Math.ceil(p.slot/2)
            hi=Math.min(hi,h-j-(p.slot%2===0?1:0))
            h+=1-j
        }
        denied=Math.max(denied,Math.min(hi,h-path[n].k))
    }
    return denied
}
function canRead(m,path){
    let r=0
    for(const p of path){
        const slots=required(m,p.k,r)
        if (!slots) return false
        r=slots[p.slot]
    }
    return true
}
test('任意有限地址的最小自复合轴由所有非空后缀给出',()=>{
    const path=[]
    let checked=0
    function append(n) {
        for(let k=1;k<=3;k++){
            const step={k,slot:0}
            path.push(step)
            const first=threshold(path)+1
            assert.ok(first<=3)
            assert.ok(canRead(first,path))
            assert.ok(!canRead(first-1,path))
            checked++
            if(n>0) for(let i=0;i<2*k-1;i++){
                step.slot=i
                append(n-1)
            }
            path.pop()
        }
    }
    append(5)
    assert.equal(checked,199290)
})


import {axisSource,makeAxisHead,proveLazyAxis,readLazyAxis} from '../src/shiros/apps/web/shirlean/lazy-axis.mjs'
import {verifyAxisHead,verifyLazyAxis,verifyLazyAddress} from '../src/shiros/apps/web/shirlean/lazy-axis-verify.mjs'

const clone=x=>JSON.parse(JSON.stringify(x))
function accept(actual,status='proved'){
    assert.equal(actual.status,status,JSON.stringify(actual.issue))
    assert.equal(actual.ok,true)
    const copy=clone(actual.certificate)
    assert.deepEqual(copy,actual.certificate)
    return copy
}
function refuse(actual,status='invalid'){
    assert.equal(actual.status,status,JSON.stringify(actual.issue))
    assert.equal(actual.ok,false)
    assert.equal(typeof actual.issue?.code,'string')
    assert.equal(typeof actual.issue?.message,'string')
}
function forged(cert,verify,...changes) {
    for(const edit of changes){
        const p=clone(cert)
        edit(p)
        refuse(verify(p))
    }
}
const local=(m,k,r=0)=>({source:axisSource(m),m,k,r})
const all=(i=0)=>({top:i,source:i,target:i,lastSource:i,lastTarget:i})
const side=(dir,k,next=all())=>({dir,k,next})
const state=(cap,sides,same=true)=>({cap,sides,same})
const rule=(m,states,clock=[1,1])=>({source:axisSource(m),m,rule:{clock,states}})
const basic=(m=1,k=[1,1],clock)=>rule(m,[state([1,0],[side('L',k),side('R',k)])],clock)
const addr=(...a)=>a.map(s=>({dir:s<0?'R':'L',slot:s<0?-s-1:s}))

// 将生成的全部有限项解释到反模型，逐层验算实际端点和达到的返回深度。
// 数值核算只用小轴，各中间项均可精确表示。
function interpret(c,z=0) {
    const values=[], m=c.question.m
    for(const [op,a,n,b] of c.terms) {
        const t=op==='e' ? 0 : op==='z' ? z : op==='s' ? drop(values[a],n) :
            op==='I' ? lift(values[a],n) : join(m,n,values[a],values[b])
        assert.ok(Number.isSafeInteger(t))
        values.push(t)
    }
    for (const row of c.heads??[{main:z===0?0:1,r:c.question.r,sides:[c.side]}]){
        const main=values[row.main]
        assert.equal(height(main),row.r)
        for(const s of row.sides) {
            const k=s.k
            assert.equal(values[s.candidate],main)
            assert.equal(values[s.u],join(m,k,main,main))
            assert.equal(values[s.v],lift(drop(main,k),k))
            const h=s.slots.map(p=>values[p.cell])
            assert.deepEqual(h.map(height),required(m,k,row.r))
            assert.deepEqual(h.map(height),s.slots.map(p=>p.r))
            for(let j=0;j<k;j++) {
                let a=drop(values[s.u],j), b=drop(values[s.v],j)
                for (let i=k-j-1;i>0;i--){
                    a=join(m,i,lift(h[2*(i+j)],i-1),a)
                    b=join(m,i,b,lift(h[2*(i+j)-1],i-1))
                }
                assert.equal(a,b)
                assert.equal(drop(h[2*j]),a)
                if(j>0)assert.equal(drop(h[2*j-1]),a)
            }
        }
    }
}
test('单头正反两种凭据与三元列模型的实际端点',()=>{
    for(let m=0;m<=5;m++)for(let k=1;k<=7;k++)for(let r=0;r<=8;r++){
        const q=local(m,k,r)
        const status=required(m,k,r)?'proved':'insufficient'
        const c=accept(makeAxisHead(q),status)
        accept(verifyAxisHead(clone(q),c),status)
        if(status==='proved')interpret(c,r===0?0:3**(r-1))
        else assert.deepEqual(c.witness.nonzero,r===0?[]:[r-1])
    }
})

test('单头伪造、参数替换、假设混入与资源超限',()=>{
    const q=local(2,5,2), c=accept(makeAxisHead(q))
    forged(c,x=>verifyAxisHead(q,x),
        x=>x.side.slots.splice(1,1), x=>x.side.candidate=0,
        x=>x.side.slots[1].r++, x=>x.side.slots[1].cell=0,
        x=>x.side.slots.reverse(),x=>x.side.u=0,x=>x.side.v=1,
        x=>x.terms[2]=['M',2,1,2],x=>x.terms.push(['I',0,2]),
        x=>x.terms[1]=['assume','z'],x=>x.side.extra=true,x=>x.question.k++,
        x=>x.question.source+=' ',x=>x.format+='x')
    for(const option of [{maxWork:0},{maxAxis:4}]){
        refuse(makeAxisHead(q,option),'limit')
        refuse(verifyAxisHead(q,c,option),'limit')
    }
    refuse(verifyAxisHead({...q,source:q.source+' '},c))
    refuse(makeAxisHead({...q,source:q.source+'assume source(e) == e\n'}))
    refuse(makeAxisHead({...q,m:1}))
    refuse(makeAxisHead({...q,k:0}))
    refuse(makeAxisHead({...q,k:-0}))
    refuse(makeAxisHead({...q,r:0.5}))
    refuse(makeAxisHead({...q,unknown:true}))
    refuse(makeAxisHead({...q,k:257},{maxAxis:257}),'limit')
    for(const p of [local(3,2,3),local(0,2,0)]){
        const nc=accept(makeAxisHead(p),'insufficient')
        forged(nc,x=>verifyAxisHead(p,x),x=>x.model+='x',x=>x.witness.rank++,
            x=>x.witness.nonzero.push(88),x=>delete x.witness.reason,x=>x.question.m++)
        refuse(verifyAxisHead(q,nc))
    }
})


function comparePrefixes(q,path) {
    const c=accept(proveLazyAxis(q))
    accept(verifyLazyAxis(clone(q),c))
    let previous=null
    for(let length=0;length<=path.length;length++) {
        const current=path.slice(0,length)
        const proof=accept(readLazyAxis(q,c,current))
        accept(verifyLazyAddress(clone(q),clone(c),clone(current),proof))
        interpret(proof)
        if(previous){
            assert.deepEqual(proof.terms.slice(0,previous.terms.length),previous.terms)
            assert.deepEqual(proof.heads.slice(0,length),previous.heads)
            const last=previous.heads.at(-1),step=current.at(-1)
            const chosen=last.sides.find(s=>s.dir===step.dir).slots[step.slot]
            const child=proof.heads.at(-1)
            assert.equal(child.main,chosen.cell)
            assert.equal(child.r,chosen.r)
            assert.equal(child.state,chosen.next)
            assert.equal(child.n,q.rule.clock[0]*last.n+q.rule.clock[1])
        }
        previous=proof
    }
    return previous
}
test('规则的有限读取前缀逐项相同，各后继实际使用上一步的协调胞',()=>{
    const a=comparePrefixes(basic(),addr(-1,1,-3,3,0,8))
    assert.deepEqual(a.heads.map(h=>h.sides[0].k),[1,2,3,4,5,6,7])
    const b=comparePrefixes(basic(1,[1,2],[2,2]),addr(0,-4,14))
    assert.deepEqual(b.heads.map(h=>h.sides[1].k),[2,4,8,16])
    const divided=rule(1,[
        state([0,0],[side('L',3,[1,2,2,3,4]),side('R',1,[4])],false),
        ...[1,2,3].map(i=>state([1,3-i],[side('R',[1,4-i],all(i))])),
        state([0,0],[side('L',1,[4])])
    ])
    for(let slot=0;slot<5;slot++) {
        const child=slot===4?0:-1
        const p=comparePrefixes(divided,addr(slot,child,child))
        assert.equal(p.heads[1].r,[3,2,2,1,0][slot])
        assert.equal(p.heads[0].same,false)
    }
    comparePrefixes(divided,addr(-1,0,0))
    const asymmetric=rule(2,[
        state([1,0],[side('L',[1,1]),side('R',[1,2])])])
    comparePrefixes(asymmetric,addr(-1,1,-3,-5,0))
})
test('通用规则证据、有限地址证据与反证据分别拒绝伪造',()=>{
    const q=basic(), p=addr(-1,0,-3)
    const c=accept(proveLazyAxis(q))
    const a=accept(readLazyAxis(q,c,p))
    forged(c,x=>verifyLazyAxis(q,x),x=>x.question.source+=' ',
        x=>x.induction.pop(),x=>x.induction[0].pop(),x=>x.induction[0][0].guard[1]++,
        x=>x.induction[0][0].edges.shift(),x=>x.induction[0][0].edges[0].slacks[0][1]++,
        x=>x.induction[0][0].edges.at(-1).to=1,x=>x.induction[0][0].edges[0].slot='target',
        x=>x.question.rule.states[0].same=false,x=>x.assume=true)
    forged(a,x=>verifyLazyAddress(q,c,p,x),x=>x.address[0].dir='L',
        x=>x.heads[1].main=0+1e5,x=>x.heads[0].state++,x=>x.heads[0].n++,
        x=>x.heads[0].sides.shift(),x=>x.heads[1].same=false,
        x=>x.heads[1].sides[1].slots.pop(),x=>x.heads[1].sides[0].slots[0].next++,
        x=>x.heads[2].sides[1].candidate=0,x=>x.heads.at(-1).r++,
        x=>x.terms[0]=['z'],x=>delete x.terms[1],x=>x.terms.push(['I',0,1]),
        x=>x.heads.at(-1).sides[1].slots[0].cell=0,x=>x.heads.pop(),
        x=>x.question.source+=' ',x=>x.question.rule.clock.reverse().push(0))
    refuse(verifyLazyAxis({...q,source:q.source+' '},c))
    refuse(verifyLazyAxis(q,a))
    refuse(verifyLazyAddress(q,c,addr(0,0,-3),a))
    refuse(readLazyAxis(q,c,addr(1)))
    refuse(readLazyAxis(q,c,[{dir:'X',slot:0}]))
    refuse(readLazyAxis(q,c,[{dir:'R',slot:0,assume:true}]))
    refuse(readLazyAxis(q,c,[{dir:'R',slot:0.1}]))
    const m0=basic(0), no=accept(proveLazyAxis(m0),'insufficient')
    accept(verifyLazyAxis(m0,no),'insufficient')
    forged(no,x=>verifyLazyAxis(m0,x),x=>delete x.witness,x=>x.witness.rank++,
        x=>x.question.source+=' ',x=>x.witness.kind='parameter')
    refuse(readLazyAxis(m0,no,[]))
})
test('未证明给定不变量、资源超限都不能判为呈示不足',()=>{
    const exact=rule(1,[state([0,0],[side('L',1,[0])])])
    accept(proveLazyAxis(exact))
    const loose=clone(exact)
    loose.rule.states[0].cap=[0,1]
    refuse(proveLazyAxis(loose),'unknown')
    const impossible=rule(1,[state([0,0],[side('L',2,[0,0,0])])])
    refuse(proveLazyAxis(impossible),'unknown')
    const q=basic(), c=accept(proveLazyAxis(q))
    const p=addr(0,0,0,0), a=accept(readLazyAxis(q,c,p))
    refuse(proveLazyAxis(q,{maxWork:0}),'limit')
    refuse(verifyLazyAxis(q,c,{maxWork:0}),'limit')
    for(const options of [{maxWork:0},{maxDepth:3},{maxAxis:4}]){
        refuse(readLazyAxis(q,c,p,options),'limit')
        refuse(verifyLazyAddress(q,c,p,a,options),'limit')
    }
    refuse(readLazyAxis(q,c,p,{maxAxis:257}),'limit')
    refuse(readLazyAxis(q,c,p,{work:10}))
})


test('对动态五类后继逐槽验算给定不变量',()=>{
    let stateNumber=6277,proved=0,unknown=0
    const draw=k=>{
        stateNumber=(stateNumber*16807)%2147483647
        return stateNumber%k
    }
    for (let trial=0;trial<540;trial++) {
        const m=draw(5)+1,clock=[1+draw(3),1+draw(3)]
        const next={top:1,source:2,target:3,lastSource:4,lastTarget:5}
        const cap=[draw(3),draw(4)],k=[draw(3)+1,draw(6)+1]
        const states=[state(cap,[side('R',k,next)])]
        for (let i=1;i<=5;i++){
            if (draw(8)===0) states.push(state([0,0],[side('L',1,[i])]))
            else {
                const p=draw(3)+1,t=draw(5)
                states.push(state([p,t],[side('R',[p,t+1],all(i))]))
            }
        }
        const q=rule(m,states,clock),result=proveLazyAxis(q)
        if(!result.ok){refuse(result,'unknown');unknown++;continue}
        const c=accept(result)
        accept(verifyLazyAxis(q,c))
        proved++
        for(let n=0;n<=12;n++){
            const r=cap[0]*n+cap[1],axis=k[0]*n+k[1],childTime=clock[0]*n+clock[1]
            const bounds=required(m,axis,r)
            assert.ok(bounds,JSON.stringify(q))
            bounds.forEach((bound,slot)=>{
                const to=slot===0?1:slot>=bounds.length-2?(slot%2?4:5):(slot%2?2:3)
                const [p,t]=states[to].cap
                assert.ok(bound<=p*childTime+t,JSON.stringify({q,n,slot,bound}))
            })
        }
    }
    assert.ok(proved>=50&&unknown>=50)
})


import {spawnSync} from 'node:child_process'
test('仅装入核验模块的新进程凭原题和 JSON 凭据重放',()=>{
    const h=local(2,4,2),f=local(2,3,4),q=basic(),p=addr(0,1,-1)
    const c=accept(proveLazyAxis(q))
    const data=[h,accept(makeAxisHead(h)),f,accept(makeAxisHead(f),'insufficient'),
        q,c,p,accept(readLazyAxis(q,c,p))]
    const url=new URL('../src/shiros/apps/web/shirlean/lazy-axis-verify.mjs',import.meta.url).href
    const code=[
        "import {readFileSync} from 'node:fs'",
        'import {verifyAxisHead as v,verifyLazyAxis as r,verifyLazyAddress as a} from '+JSON.stringify(url),
        "const [h,hc,f,fc,q,c,p,z]=JSON.parse(readFileSync(0,'utf8'))",
        "const first=[v(h,hc),v(f,fc),r(q,c),a(q,c,p,z)]",
        "z.heads.pop()",
        "console.log(JSON.stringify([...first,a(q,c,p,z)].map(t=>t.status)))"
    ].join('\n')
    const child=spawnSync(process.execPath,['--input-type=module','-e',code],
       {input:JSON.stringify(data),encoding:'utf8',timeout:30000,windowsHide:true})
    assert.equal(child.status,0,child.stderr)
    assert.deepEqual(JSON.parse(child.stdout),['proved','insufficient','proved','proved','invalid'])
})


// 两相位置换。按八元列对应的三个位直接解释每次复合。
// 在位置 j 处相位从根相位 i 降到 i-j。
function phaseHead(has,k,r,left){
    const cut=(x,j)=>Math.floor(x/8**j),up=(x,j)=>x*8**j
    const repr=h=>h?8**(h-1):0
    const z=repr(r)
    function prod(j,n,x,y){
        const tail=cut(x,n)
        assert.equal(tail,cut(y,n))
        let ans=up(tail,n)
        for(let e=0;e<n;e++){
            const digit=(cut(x,e)?4:0)+(cut(y,e)?2:0)+(has(j+e,n-e)?0:1)
            ans+=up(digit,e)
        }
        return ans
    }
    const slots=Array(2*k-1), min=slots.fill(Infinity).slice()
    function visit(u,j){
        let a=cut(u,j), b=0
        for(let l=k-j-1;l>=1;l--) {
            a=prod(j,l,up(slots[2*(j+l)],l-1),a)
            b=prod(j,l,b,up(slots[2*(j+l)-1],l-1))
        }
        if(a!==b)return
        if(j){
            // 新增首位只影响整条余列是否为零。非零端点时连这个选择也无影响。
            const choices=a?[up(a,1)]:[0,1]
            for(const x of choices)for(const y of choices){
                slots[2*j-1]=x
                slots[2*j]=y
                visit(u,j-1)
            }
        }else{
            slots[0]=up(a,1)
            for(let t=0;t<slots.length;t++)
                min[t]=Math.min(min[t],slots[t]?slots[t].toString(8).length:0)
        }
    }
    for(let h=0;h<=k;h++){
        const y=repr(h)
        visit(left?prod(0,k,y,z):prod(0,k,z,y),k-1)
    }
    return min[0]===Infinity?null:min
}
function phaseBounds(has,k,r) {
    if(r>=k || !has(k-1,1)) return null
    function missing(j,start,end) {
        for(let l=start;l<=end;l++)if(!has(j,l))return true
        return false
    }
    let b=r
    while(missing(b,1,k-b))b++
    const bounds=Array(2*k-1).fill(0)
    if(b){
        for(let s=0;s<2*b-1;s++) bounds[s]=b+1-Math.ceil(s/2)
        bounds[2*b-1]=Number(b===r || missing(b-1,2,k-b+1))
        bounds[2*b]=Number(missing(b-1,2,k-b))
    }
    return bounds
}
test('两相位各部分自复合表在八元列模型上的逐位置最小深度',()=>{
    let count=0
    for(let mask=0;mask<256;mask++){
        const powers=[new Set(),new Set()]
        for(let i=0;i<8;i++) if(mask&2**i){
            const axis=1+i%4,phase=i>>2
            for(let j=0;j<axis;j++)powers[(phase+j)%2].add(axis-j)
        }
        for(const phase of [0,1])for(let k=1;k<=4;k++)for(let r=0;r<=k;r++) {
            const has=(j,l)=>powers[(phase+j)%2].has(l)
            const bounds=phaseBounds(has,k,r)
            for(const left of [true,false]){
                const min=phaseHead(has,k,r,left)
                assert.deepEqual(min,bounds,JSON.stringify({mask,phase,k,r,left}))
                count++
            }
        }
    }
    assert.equal(count,14336)
})


import {findLazyObstruction} from '../src/shiros/apps/web/shirlean/lazy-axis.mjs'
import {verifyLazyObstruction} from '../src/shiros/apps/web/shirlean/lazy-axis-verify.mjs'
test('用最小自复合轴公式逐条重查反证路径和末端',()=>{
    const cyclic=rule(1,[
        state([0,0],[side('L',1,[1])]),
        state([0,0],[side('L',2,[2,2,2])]),
        state([0,0],[side('L',3,[0,0,0,0,0])])
    ])
    const back=findLazyObstruction(cyclic)
    assert.equal(back.claim,'forces-spectrum')
    const c=accept(back,'refuted')
    accept(verifyLazyObstruction(cyclic,c),'refuted')
    assert.equal(c.steps.length,3)
    assert.ok(threshold([...c.steps,c.terminal])>=1)
    forged(c,x=>verifyLazyObstruction(cyclic,x),
       x=>x.question.source+=' ',x=>x.model+='x',x=>x.steps.shift(),
       x=>x.steps[0].slot=1,x=>x.steps[1].r++,x=>x.steps[1].dir='R',
       x=>x.steps[1].n++,x=>x.terminal.r=0,x=>x.terminal.k++,
       x=>delete x.terminal,x=>x.terminal.slot=0)
    for(const options of [{maxWork:0},{maxDepth:2},{maxAxis:2}]) {
        refuse(findLazyObstruction(cyclic,options),'limit')
        refuse(verifyLazyObstruction(cyclic,c,options),'limit')
    }
    const bottom=basic(0)
    const no=accept(findLazyObstruction(bottom),'refuted')
    assert.deepEqual(no.steps,[])
    accept(verifyLazyObstruction(bottom,no),'refuted')
    // 其他位置走不断增大的轴，仅让末源进入第一轴。
    const branch=rule(1,[
        state([1,0],[side('R',[1,3],{...all(0),lastSource:1})]),
        state([0,0],[side('L',1,[1])])
    ])
    const b=accept(findLazyObstruction(branch),'refuted')
    assert.equal(b.steps[0].slot,3)
    assert.equal(b.terminal.r,1)
    forged(b,x=>verifyLazyObstruction(branch,x),x=>x.steps[0].slot=4)
    // m=2 时深度 k-1 的源处界为零，对应的第一轴可始终延续。
    const good=rule(2,[
        state([1,0],[side('R',[1,2],{...all(0),lastSource:1})]),
        state([0,0],[side('L',1,[1])])
    ])
    comparePrefixes(good,addr(-2,0,0))
    refuse(findLazyObstruction(good,{maxDepth:5}),'limit')
})
test('有限状态的障碍搜索与不合并分支的有界枚举相符',()=>{
    let seed=9479
    const draw=k=>{seed=(seed*48271)%2147483647;return seed%k}
    for(let i=0;i<90;i++) {
        const states=[0,1,2].map(s=>{
            const k=draw(3)+1
            const next=Array.from({length:2*k-1},()=>draw(3))
            next[draw(next.length)]=(s+1)%3
            return state([0,0],[side(draw(2)?'R':'L',k,next)])
        })
        const q=rule(draw(4)+1,states)
        let shortest=Infinity
        const path=[]
        function expand(s) {
            const task=states[s].sides[0]
            const step={k:task.k}
            path.push(step)
            if (threshold(path)>=q.m) shortest=Math.min(shortest,path.length-1)
            else if (path.length<=4) task.next.forEach((next,slot)=>{
                step.slot=slot
                expand(next)
            })
            path.pop()
        }
        expand(0)
        const result=findLazyObstruction(q,{maxDepth:4})
        if (shortest===Infinity){
            assert.ok(!result.ok&&['unknown','limit'].includes(result.status))
        }else{
            const c=accept(result,'refuted')
            accept(verifyLazyObstruction(q,c),'refuted')
            assert.equal(c.steps.length,shortest)
            assert.ok(threshold([...c.steps,c.terminal])>=q.m)
        }
    }
})

