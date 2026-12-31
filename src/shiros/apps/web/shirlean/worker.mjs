// Register the handler before loading the optional library. Top-level await
// in a worker dependency can otherwise lose the first posted message.

self.onmessage = async ({ data }) => {
  try {
    const { source, certificate, mode, options } = data;
    let report;
    if(mode==='expand-goal'){
      const {materializeAxisConstruction}=await import('./single-axis-replay-v2.mjs')
      report=materializeAxisConstruction(source,certificate,options)
    }
    else if(mode==='obstruction'){
      const {searchFaceDelaySource}=await import('./face-delay-check.mjs')
      report=searchFaceDelaySource(source,options)
    }
    else if(mode==='separate'){
      const { separateFaceComparison } = await import('./face-comparison-export.mjs');
      report=separateFaceComparison(source,certificate,options)
    }
    else if (mode === 'minimum') {
      const { searchJudgmentMinimum } = await import('./judgment-minimum-check.mjs');
      report = searchJudgmentMinimum(source,options);
    }
    else if (mode === 'positive') {
      const { positiveTranslation } = await import('./judgment-positive.mjs');
      report = positiveTranslation(source,data.axis,options,'basic',certificate);
    }
    else if (mode === 'translate') {
      const { translateJudgments } = await import('./judgment-translate.mjs');
      report = translateJudgments(source,options,data.destination);
    }
    else if (mode === 'replay' && options?.lines===true && options.compact===true) {
      const { replayRunProof } = await import('./proof-lines-runs-program.mjs');
      report = replayRunProof(source,certificate,options);
    }
    else if (mode === 'replay' && options?.lines===true) {
      const { replayLineProof } = await import('./proof-lines-program.mjs');
      report = replayLineProof(source,certificate,options);
    }
    else if (mode === 'replay') {
      const { replay } = await import('./replay.mjs');
      report = replay(source,certificate,options);
    }
    else if (mode === 'check') {
      const { check } = await import('./index.mjs');
      report = check(source,options);
    } else throw new Error('Unknown mode');
    if (mode==='minimum'||mode==='positive'||mode==='replay'&&
        (report.judgment==='judgment-minimum'||report.issue?.code==='translation')) {
      const { showAnalysis } = await import('./judgment-analysis.mjs');
      report = showAnalysis(source,report,certificate,options,mode);
    }
    self.postMessage(report);
  } catch {
    self.postMessage({ok:false, rows:[], issue:{code:'internal', message:'检查器未能完成验算。请缩小呈示后重试。'}});
  }
};
