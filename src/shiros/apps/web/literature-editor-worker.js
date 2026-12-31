/* Parsing, full-text counting and request serialization never run on the UI thread. */
importScripts('/assets/literature-import.js','/assets/literature-editor-model.js');
let draft;
self.onmessage=async({data:{id,action,...value}})=>{
  try{
    let result;
    if(action==='init'){draft=new ShirosLiteratureEditorModel.Draft(value.sections);result=draft.index();}
    else if(action==='page')result=draft.page(value.section,value.page);
    else if(action==='set')result=draft.set(value.section,value.page,value.body,value.title);
    else if(action==='import'){
      const text=await ShirosLiteratureImport.readFile(value.file,value.encoding);
      draft=new ShirosLiteratureEditorModel.Draft(ShirosLiteratureEditorModel.parse(text.body));result={index:draft.index(),name:text.name,encoding:text.encoding};
    }
    else if(action==='paste-book'){
      if(ShirosLiteratureImport.characterCount(value.body)>ShirosLiteratureImport.maxChars)throw Object.assign(new Error(),{code:'literature.text_too_large'});
      draft=new ShirosLiteratureEditorModel.Draft(ShirosLiteratureEditorModel.parse(value.body));result=draft.index();
    }
    else if(action==='prepare')result=draft.prepare(value.metadata,value.replacing);
    else if(action==='export')result=new Blob([draft.export()],{type:'text/markdown;charset=utf-8'});
    else throw new Error('Unknown editor action');
    self.postMessage({id,result});
  }catch(error){self.postMessage({id,error:error.code||'literature.editor_failed'});}
};
