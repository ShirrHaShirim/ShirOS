// Book-external rendering only. Always replay an owned snapshot first.
import {budget,bound,read,fail} from './proof-lines-data.mjs'
import {replayLines} from './proof-lines-replay.mjs'
import {installed} from './proof-lines-library-text.mjs'
import {product,unary} from './notation.mjs'

const labels={
  empty:'声明规则 · 空表',extendName:'声明规则 1 · 名字扩张',name:'声明规则 1 · 名字引用',
  extendEq:'声明规则 2 · 同余扩张',assumption:'声明规则 2 · 同余引用',
  weakTerm:'声明规则 3 · 形成弱化',weakEq:'声明规则 3 · 同余弱化',
  refl:'同余规则 1 · 自反',symm:'同余规则 2 · 对称',trans:'同余规则 3 · 传递',
  cong:'同余规则 4 · 相容',globe:'1.1.9 球状方程',identity:'1.1.17 提升的取面',
  main:'1.1.14 主层边界',shallow:'1.1.15 浅层边界'
}
const opName={s:'取源',t:'取靶',I:'提升',M:'复合'}
function title(rule){
  const [tag,op]=rule.split('.')
  if(tag==='form')return (op==='I'?'1.1.17':op==='M'?'1.1.13':'1.1.6')+' '+opName[op]+'形成'
  return labels[tag]+(op?' · '+opName[op]:'')
}
function render(c){
  const output=[],text=[],f=c.source.split(/\r\n?|\n/u),g=installed.split('\n')
  let used=0,previous=0,neg=0
  const add=s=>{
    used+=s.length+1;bound(used<=16_777_216,'逐行文本超过显示容量。')
    output.push(s)
  }
  const label=i=>'⟦τ'+i+'⟧'
  const ctx=i=>'Γ'+i
  const k=i=>'K'+i
  add('ShirLean 逐行核验记录')
  add('Γ 标示声明表，τ 标示逐字项，K 标示判断。表和项从 0 编号，推导从 1 编号。')
  add('空表规则的参数列为空。其余各行结合所示声明表读取方括号中的参数。前提按书稿的次序列出。')
  add('名字按作用域读取。同一写法可以在不同的表中出现。')
  add('\n项表')
  for(const [i,[op,a,b,h]] of c.terms.entries()){
    const raw=op==='name'?a:op==='M'?product(text[b],a,text[h]):unary(op,text[a],1)
    const formula=op==='name'||raw.length<=84?raw:op==='M'?product(label(b),a,label(h)):unary(op,label(a),1)
    text.push(formula)
    add('  '+label(i)+' = '+formula)
  }
  add('\n声明表')
  for(const [i,[op,p,a,b]] of c.contexts.entries()){
    const value=op==='empty'?'ε'+(p?'（独立局部表）':'（全局表）'):
      ctx(p)+'，'+(op==='name'?text[a]:'('+text[a]+' ≡ '+text[b]+')')
    add('  '+ctx(i)+' = '+value)
  }
  add('\n原稿与推导')
  for(const [line,last,,end,rs] of c.rows){
    const library=line>65536,base=library?65536:0,start=line-base,stop=last-base
    const range=String(start)+(stop===start?'':'–'+stop)
    add('')
    add(line===0?'开表':(library?'基础库':'原稿')+'第 '+range+' 行  '+(library?g:f).slice(start-1,stop).join(' ').trim())
    for(let j=previous;j<end;++j){
      const [r,gamma,params,pre,[kind,x,y]]=c.steps[j]
      const conclusion=kind==='ok'?'ok('+ctx(gamma)+')':ctx(gamma)+' ⊢ '+text[x]+
        (kind==='term'?' ↓':' ≡ '+text[y])
      add('  '+k(j+1)+'  '+conclusion+'    '+title(r)+'  ['+params.join(', ')+']'+
        (pre.length?'  由 '+pre.map(k).join('、'):'  无前提'))
    }
    const cited=[]
    for(const v of rs){
      if(v)cited.push(k(v))
      else{
        const [,c0,l,r,m]=c.separations[neg++]
        add('  分离表 '+neg+'  在 '+ctx(c0)+' 下分开 '+text[l]+' 与 '+text[r]+'。')
        add('  表含 '+m.faces.length+' 个元素，'+m.lifts.length+' 条提升和 '+m.products.length+
          ' 条复合记录。证书另列全表。分离记录不作基本推导的前提。')
        cited.push('分离表 '+neg)
      }
    }
    if(cited.length)add('  本行依次核对 '+cited.join('、'))
    previous=end
  }
  return output.join('\n')+'\n'
}
export function showLines(source,input,options){
  try{
    const c=read(input,budget(options))
    const checked=replayLines(source,c,options)
    return checked.ok?{...checked,text:render(c)}:checked
  }catch(e){return fail(e,'display')}
}


export {title as lineRuleTitle,render as renderLineText}
