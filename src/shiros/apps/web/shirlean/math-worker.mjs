// Delay the imports until the handler is installed. The optional library
// uses top-level await, and a new worker receives a single request.
self.onmessage = async ({data}) => {
  try {
    const [{runProblem}, {check, replay}] = await Promise.all([
      import('./math-terms.mjs'), import('./index.mjs')
    ]);
    self.postMessage(runProblem(data.input, check, replay));
  } catch (error) {
    self.postMessage({ ok:false, error:String(error.message || '比较过程未完成。') });
  }
};
