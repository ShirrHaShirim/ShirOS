/* Pure draft model, shared by the text worker and focused regression tests. */
(() => {
  'use strict';
  const pageSize=20000;
  const paragraphs=body=>{
    const result=[],buffer=[];
    for(const line of body.replace(/\r\n?/g,'\n').split('\n')){
      if(line.trim())buffer.push(line);
      else if(buffer.length){result.push(buffer.join('\n'));buffer.length=0;}
    }
    if(buffer.length)result.push(buffer.join('\n'));return result;
  };
  function parse(body){
    const sections=[];let title='正文',lines=[];
    const flush=()=>{const items=paragraphs(lines.join('\n'));if(items.length)sections.push({id:'section-'+(sections.length+1),title,paragraphs:items});lines=[];};
    for(const line of body.replace(/\r\n?/g,'\n').split('\n')){const heading=/^#{1,3}\s+(.+)$/.exec(line);if(heading){flush();title=heading[1];}else lines.push(line);}flush();return sections;
  }
  function ranges(body){
    const pages=[];let start=0;
    while(start<body.length){let end=Math.min(start+pageSize,body.length);
      if(end<body.length){const boundary=body.lastIndexOf('\n',end-1);if(boundary>start+pageSize/2)end=boundary+1;const code=body.charCodeAt(end);if(code>=0xdc00&&code<=0xdfff)end--;}
      pages.push({start,end});start=end;
    }
    return pages.length?pages:[{start:0,end:0}];
  }
  function diff(before,after){
    if(before===after)return[];
    let start=0,end=before.length,right=after.length;
    while(start<end&&start<right&&before[start]===after[start])start++;
    if(start&&/[\udc00-\udfff]/.test(before[start]||after[start]||''))start--;
    while(end>start&&right>start&&before[end-1]===after[right-1]){end--;right--;}
    if(end<before.length&&/[\udc00-\udfff]/.test(before[end])){end++;right++;}
    return[{start,end,body:after.slice(start,right)}];
  }
  class Draft {
    constructor(sections){this.load(sections);}
    load(sections){this.sections=(sections.length?sections:[{id:'section-1',title:'正文',paragraphs:[]}]).map(s=>{const body=s.paragraphs.join('\n\n');return{id:s.id,title:s.title,originalTitle:s.title,body,original:body,pages:ranges(body)};});}
    index(){return this.sections.map(s=>({id:s.id,title:s.title,pages:s.pages.length,dirty:s.body!==s.original||s.title!==s.originalTitle}));}
    page(section,page=0){const s=this.sections[section],p=s.pages[Math.max(0,Math.min(page,s.pages.length-1))];return{body:s.body.slice(p.start,p.end),title:s.title,pages:s.pages.length};}
    set(section,page,body,title){const s=this.sections[section],p=s.pages[page];s.body=s.body.slice(0,p.start)+body.replace(/\r\n?/g,'\n')+s.body.slice(p.end);s.title=title;s.pages=ranges(s.body);return this.index();}
    prepare(metadata,replacing){
      const count=this.sections.reduce((n,s)=>{for(const _char of s.body)n++;return n;},0);
      if(count>10000000)throw Object.assign(new Error(),{code:'literature.text_too_large'});
      if(this.sections.some(s=>!s.title.trim()||!s.body.trim()))throw Object.assign(new Error(),{code:'literature.invalid_text'});
      const changed=this.sections.filter(s=>s.body!==s.original||s.title!==s.originalTitle);
      const sections=(replacing?this.sections:changed).map(s=>({id:s.id,title:s.title.trim(),paragraphs:paragraphs(s.body)}));
      const chapters=changed.map(s=>({section_id:s.id,title:s.title.trim(),edits:diff(s.original,s.body)}));
      const value=replacing?{...metadata,body:this.sections.map(s=>'# '+s.title+'\n\n'+s.body).join('\n\n')}:{...metadata,chapters};
      return{action:replacing?'text-save':'text-chapters-save',payload:JSON.stringify(value),sections};
    }
    export(){return this.sections.map(s=>'# '+s.title+'\n\n'+s.body).join('\n\n');}
  }
  const api={Draft,parse,paragraphs,ranges,diff,pageSize};
  if(typeof module!=='undefined')module.exports=api;else globalThis.ShirosLiteratureEditorModel=api;
})();
