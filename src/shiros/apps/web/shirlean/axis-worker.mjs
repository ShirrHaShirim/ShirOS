// The offline edition bundles this same handler with the same checker.
self.onmessage = async ({data})=>{
  try{
    const {check,replay} = await import('./index.mjs');
    const verified=check(data.source);
    if(!verified.ok){self.postMessage({ok:false,issue:verified.issue});return}
    const result=replay(data.source,verified.certificate);
    if(!result.ok){self.postMessage({ok:false,issue:result.issue});return}
    let extension,coverage;
    if(data.extension){
      const {parse} = await import('./syntax.mjs');
      const {auditExtension} = await import('./axis-extension.mjs');
      extension=auditExtension(parse(data.source),data.extension);
      if(data.question){
        const {auditSpectrum}=await import('./axis-coverage.mjs');
        coverage=auditSpectrum(parse(data.source),data.question);
        if(extension.count!==coverage.count)throw Error('按地址核对后的添名数不符。');
      }
      if(extension.count!==data.expected||2*extension.count!==verified.stats.conditions)
        throw Error('添名与实际条件数不一致。');
    }
    self.postMessage({ok:true,extension,coverage,certificate:verified.certificate,stats:verified.stats,
      judgments:verified.certificate.answers.length});
  }catch(err){
    self.postMessage({ok:false,issue:{code:err.code||'worker',message:'未完成验算。'+String(err.message||err)}});
  }
};
