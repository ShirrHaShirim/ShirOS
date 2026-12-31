/* Local text files are decoded in the browser; only Save submits the text. */
(() => {
  'use strict';
  const maxChars=10_000_000,maxBytes=40_000_000;
  const fail=code=>{throw Object.assign(new Error(code),{code});};
  function characterCount(value){let count=0;for(const character of value)count++;return count;}
  async function readFile(file,encoding='auto'){
    if(!/\.(txt|md|markdown)$/i.test(file.name))fail('literature.file_type');
    if(file.size>maxBytes)fail('literature.file_too_large');
    const bytes=new Uint8Array(await file.arrayBuffer());
    let actual=encoding,body;
    try{
      if(actual==='auto'){
        if(bytes[0]===0xff&&bytes[1]===0xfe)actual='utf-16le';
        else if(bytes[0]===0xfe&&bytes[1]===0xff)actual='utf-16be';
        else{
          try{body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);actual='utf-8';}
          catch{actual='gb18030';}
        }
      }
      body??=new TextDecoder(actual,{fatal:true}).decode(bytes);
    }catch{fail('literature.file_encoding');}
    if(body.includes('\0'))fail('literature.file_encoding');
    body=body.replace(/\r\n?/g,'\n');
    const chars=characterCount(body);
    if(chars>maxChars)fail('literature.text_too_large');
    if(!body.trim())fail('literature.empty_file');
    return{body,chars,encoding:actual,name:file.name};
  }
  (typeof window==='undefined'?globalThis:window).ShirosLiteratureImport=Object.freeze({maxChars,maxBytes,characterCount,readFile});
})();
