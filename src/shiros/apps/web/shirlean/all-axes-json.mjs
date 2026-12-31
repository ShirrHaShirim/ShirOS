// JSON wire profile used by the three all-axes queries and proof replay.
// Parse number lexemes before conversion, and decoded keys before insertion.
// No values from an untrusted string are used as code or prototype setters.
export const ALL_AXES_JSON_BYTES=16*1024*1024
const MAX_NODES=1_400_010,MAX_DEPTH=26
class InputError extends Error {
 constructor(status,message,offset){super(message);this.status=status;this.offset=offset}
}
export function decodeAllAxesJSON(text){
 let i=0,nodes=0
 const reject=(reason='需要合法的 JSON 资料。')=>{throw new InputError('invalid',reason,i)}
 const capacity=reason=>{throw new InputError('exhausted',reason,i)}
 function space(){
  while(i<text.length){
   const c=text.charCodeAt(i)
   if(c!==32&&c!==9&&c!==10&&c!==13)break
   i++
  }
 }
 function string(){
  const start=i
  if(text[i++]!=='"')reject('字段名或字符串缺少引号。')
  while(i<text.length){
   const c=text[i++]
   if(c==='"'){
    try{return JSON.parse(text.slice(start,i))}
    catch{reject('字符串或转义符不合法。')}
   }
   if(c==='\\')i++
  }
  reject('字符串没有结束。')
 }
 function digit(){const c=text.charCodeAt(i);return c>=48&&c<=57}
 function integer(){
  const start=i
  if(text[i]==='-')i++
  if(!digit())reject()
  if(text[i]==='0'){
   if(i!==start)reject('不接受负零。')
   i++;if(digit())reject('整数不能含前导零。')
  }else while(digit())i++
  if(text[i]==='.'||text[i]==='E'||text[i]==='e')reject('数字须为十进制整数，不能用小数或指数记法。')
  if(i-start>17)reject('整数超过可精确表示的范围。')
  const v=Number(text.slice(start,i))
  if(!Number.isSafeInteger(v))reject('整数超过可精确表示的范围。')
  return v
 }
 function value(depth){
  if(++nodes>MAX_NODES||depth>MAX_DEPTH)capacity('文件的资料节点过多或嵌套过深。')
  space()
  switch(text[i]){
   case '{':{
    const out={}
    i++;space()
    if(text[i]==='}'){i++;return out}
    while(true){
     const key=string()
     if(Object.hasOwn(out,key))reject('同一对象不能重复给出字段。')
     space();if(text[i++]!==':')reject()
     const v=value(depth+1)
     Object.defineProperty(out,key,{value:v,enumerable:true,writable:true,configurable:true})
     space()
     if(text[i]==='}'){i++;return out}
     if(text[i++]!==',')reject()
     space()
    }
   }
   case '[':{
    const out=[]
    i++;space()
    if(text[i]===']'){i++;return out}
    while(true){
     out.push(value(depth+1));space()
     if(text[i]===']'){i++;return out}
     if(text[i++]!==',')reject()
    }
   }
   case '"':return string()
   case 'n':if(!text.startsWith('null',i))reject();i+=4;return null
   case 't':if(!text.startsWith('true',i))reject();i+=4;return true
   case 'f':if(!text.startsWith('false',i))reject();i+=5;return false
   default:return integer()
  }
 }
 try{
  if(typeof text!=='string')reject('须提交 JSON 字符串。')
  if(text.length>ALL_AXES_JSON_BYTES||new TextEncoder().encode(text).length>ALL_AXES_JSON_BYTES)
   capacity('JSON 资料超过 16 MiB。')
  if(text.charCodeAt(0)===0xfeff)i++
  const item=value(0)
  space();if(i!==text.length)reject('完整资料之后有多余字符。')
  return {ok:true,value:item}
 }catch(e){
  if(e instanceof InputError)return {ok:false,status:e.status,issue:{stage:'json',message:e.message,offset:e.offset}}
  if(e instanceof RangeError)return {ok:false,status:'exhausted',issue:{stage:'json',message:'运行环境容量不足。'}}
  return {ok:false,status:'error',issue:{stage:'json',message:'资料读取失败。'}}
 }
}
